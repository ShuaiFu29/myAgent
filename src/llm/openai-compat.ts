/**
 * OpenAI 兼容 LLM Provider 实现
 *
 * 通过 openai SDK + baseURL 适配 Kimi(Moonshot) / DeepSeek / OpenAI 等多种后端。
 */

import OpenAI from 'openai';
import type {
  ChatRequest,
  ChatResponse,
  LLMProvider,
  StreamChunk,
  ToolCall,
  ToolDefinition,
  FinishReason,
} from '../core/types.js';
import { LLMError, LLMErrorType } from '../core/types.js';

export interface OpenAICompatConfig {
  apiKey: string;
  baseURL: string;
  /** 默认模型名称 */
  defaultModel?: string;
  /** 请求超时（ms），默认 60000 */
  timeout?: number;
}

export class OpenAICompatProvider implements LLMProvider {
  private client: OpenAI;
  private defaultModel: string;

  constructor(config: OpenAICompatConfig) {
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      timeout: config.timeout ?? 60_000,
    });
    this.defaultModel = config.defaultModel ?? 'gpt-4o';
  }

  /**
   * 非流式调用
   */
  async chat(request: ChatRequest): Promise<ChatResponse> {
    try {
      const response = await this.client.chat.completions.create(
        this.buildRequest(request, false) as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
      );

      const choice = response.choices[0];
      if (!choice) {
        throw new LLMError('Empty response from LLM', LLMErrorType.SERVER_ERROR);
      }

      return {
        id: response.id,
        content: choice.message.content,
        tool_calls: this.normalizeToolCalls(choice.message.tool_calls),
        finish_reason: this.normalizeFinishReason(choice.finish_reason),
        usage: response.usage
          ? {
              prompt_tokens: response.usage.prompt_tokens,
              completion_tokens: response.usage.completion_tokens,
              total_tokens: response.usage.total_tokens,
            }
          : undefined,
      };
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  /**
   * 流式调用
   */
  async *chatStream(request: ChatRequest): AsyncIterable<StreamChunk> {
    let stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;

    try {
      stream = await this.client.chat.completions.create(
        this.buildRequest(request, true) as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
      ) as unknown as AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
    } catch (error) {
      throw this.wrapError(error);
    }

    try {
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta;
        if (!delta) continue;

        const streamChunk: StreamChunk = {};

        // 文本增量
        if (delta.content) {
          streamChunk.textDelta = delta.content;
        }

        // 工具调用增量
        if (delta.tool_calls && delta.tool_calls.length > 0) {
          const tc = delta.tool_calls[0];
          streamChunk.toolCallDelta = {
            index: tc.index,
            id: tc.id ?? undefined,
            function: tc.function
              ? {
                  name: tc.function.name ?? undefined,
                  arguments: tc.function.arguments ?? undefined,
                }
              : undefined,
          };
        }

        // 结束原因
        const finishReason = chunk.choices[0]?.finish_reason;
        if (finishReason) {
          streamChunk.finishReason = this.normalizeFinishReason(finishReason);
        }

        // 使用量（通常在最后一个 chunk）
        if (chunk.usage) {
          streamChunk.usage = {
            prompt_tokens: chunk.usage.prompt_tokens,
            completion_tokens: chunk.usage.completion_tokens,
            total_tokens: chunk.usage.total_tokens,
          };
        }

        yield streamChunk;
      }
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  // --------------------------------------------------
  // 内部辅助方法
  // --------------------------------------------------

  /** 构建 OpenAI SDK 请求参数 */
  private buildRequest(
    request: ChatRequest,
    stream: boolean,
  ): OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming | OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
    const params: Record<string, unknown> = {
      model: request.model || this.defaultModel,
      messages: request.messages.map((msg) => {
        const m: Record<string, unknown> = {
          role: msg.role,
          content: msg.content,
        };
        if (msg.tool_calls) m.tool_calls = msg.tool_calls;
        if (msg.tool_call_id) m.tool_call_id = msg.tool_call_id;
        if (msg.name) m.name = msg.name;
        return m;
      }),
      stream,
    };

    if (request.tools && request.tools.length > 0) {
      params.tools = request.tools.map((t: ToolDefinition) => ({
        type: t.type,
        function: t.function,
      }));
    }

    if (request.temperature !== undefined) {
      params.temperature = request.temperature;
    }

    if (request.max_tokens !== undefined) {
      params.max_tokens = request.max_tokens;
    }

    if (stream) {
      // 请求流式时让 API 返回 usage
      params.stream_options = { include_usage: true };
    }

    return params as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming &
      OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;
  }

  /** 标准化 tool_calls */
  private normalizeToolCalls(
    toolCalls?: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[],
  ): ToolCall[] {
    if (!toolCalls || toolCalls.length === 0) return [];

    return toolCalls.map((tc) => ({
      id: tc.id,
      type: 'function' as const,
      function: {
        name: tc.function.name,
        arguments: tc.function.arguments,
      },
    }));
  }

  /** 标准化 finish_reason */
  private normalizeFinishReason(reason: string | null): FinishReason {
    if (!reason) return null;
    const map: Record<string, FinishReason> = {
      stop: 'stop',
      tool_calls: 'tool_calls',
      length: 'length',
      content_filter: 'content_filter',
      // 一些 Provider 用 function_call
      function_call: 'tool_calls',
    };
    return map[reason] ?? 'stop';
  }

  /** 将 SDK 错误转换为 LLMError */
  private wrapError(error: unknown): LLMError {
    if (error instanceof LLMError) return error;

    if (error instanceof OpenAI.APIError) {
      const status = error.status;
      if (status === 401 || status === 403) {
        return new LLMError(
          `认证失败: ${error.message}`,
          LLMErrorType.AUTH_ERROR,
          status,
          false,
        );
      }
      if (status === 429) {
        return new LLMError(
          `请求限流: ${error.message}`,
          LLMErrorType.RATE_LIMIT,
          status,
          true,
        );
      }
      if (status && status >= 500) {
        return new LLMError(
          `服务端错误: ${error.message}`,
          LLMErrorType.SERVER_ERROR,
          status,
          true,
        );
      }
      return new LLMError(
        `API 错误: ${error.message}`,
        LLMErrorType.UNKNOWN,
        status ?? undefined,
        false,
      );
    }

    if (error instanceof Error) {
      // 网络 / 超时错误
      if (error.message.includes('timeout') || error.message.includes('ETIMEDOUT')) {
        return new LLMError(error.message, LLMErrorType.NETWORK_ERROR, undefined, true);
      }
      if (
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('fetch failed')
      ) {
        return new LLMError(error.message, LLMErrorType.NETWORK_ERROR, undefined, true);
      }
      return new LLMError(error.message, LLMErrorType.UNKNOWN);
    }

    return new LLMError(String(error), LLMErrorType.UNKNOWN);
  }
}
