/**
 * Anthropic 原生 Provider 实现
 *
 * 使用 @anthropic-ai/sdk 直接调用 Anthropic Messages API，
 * 支持原生工具调用、思考模式（claude-3-7-sonnet 扩展思考）以及多模态。
 *
 * 与 OpenAICompatProvider 实现相同的 LLMProvider 接口，
 * 对上层透明（AgentLoop 不感知底层 SDK 差异）。
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  ChatRequest,
  ChatResponse,
  LLMProvider,
  StreamChunk,
  ToolCall,
  ToolDefinition,
  Message,
} from '../core/types.js';
import { LLMError, LLMErrorType } from '../core/types.js';

// ── 配置 ───────────────────────────────────────────────────────

export interface AnthropicProviderConfig {
  apiKey: string;
  /** 默认模型，如 "claude-3-5-sonnet-20241022" */
  defaultModel?: string;
  /** API 基础 URL（企业端点或代理时使用），默认 https://api.anthropic.com */
  baseURL?: string;
  /** 请求超时（ms），默认 60000 */
  timeout?: number;
  /**
   * 是否启用扩展思考（Extended Thinking），仅支持 claude-3-7-sonnet-* 及更新型号。
   * 启用后模型会返回 thinking 内容块，消耗更多 token 但推理质量更高。
   */
  enableThinking?: boolean;
  /** 思考 token 预算，enableThinking=true 时生效，默认 4000 */
  thinkingBudget?: number;
  /**
   * 是否启用 Prompt Caching（Beta）。
   * 启用后会为 system prompt 和工具定义添加 cache_control 标记，
   * Anthropic 会自动缓存这些前缀，后续请求命中缓存时 prompt token 价格降低 90%。
   * 仅支持 claude-3-5-sonnet、claude-3-5-haiku、claude-3-opus 及更新模型。
   * 默认 true。
   */
  enablePromptCaching?: boolean;
}

// ── 内部类型映射 ───────────────────────────────────────────────

/** 将通用 ToolDefinition 转换为 Anthropic 工具定义格式 */
function toAnthropicTool(tool: ToolDefinition): Anthropic.Tool {
  return {
    name: tool.function.name,
    description: tool.function.description ?? '',
    input_schema: (tool.function.parameters as Anthropic.Tool['input_schema']) ?? {
      type: 'object',
      properties: {},
    },
  };
}

/** 将通用 Message[] 转换为 Anthropic 消息格式 */
function toAnthropicMessages(
  messages: Message[],
  enablePromptCaching = false,
): { systemPrompt: string; anthropicMessages: Anthropic.MessageParam[] } {
  let systemPrompt = '';
  const anthropicMessages: Anthropic.MessageParam[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      // Anthropic 的 system prompt 通过顶层 system 字段传递
      systemPrompt = typeof msg.content === 'string' ? msg.content : '';
      continue;
    }

    if (msg.role === 'user') {
      const content = toAnthropicContent(msg.content);
      anthropicMessages.push({ role: 'user', content });
      continue;
    }

    if (msg.role === 'assistant') {
      // 有工具调用时，构建 tool_use 内容块
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        const content: Anthropic.ContentBlockParam[] = [];
        if (msg.content) {
          const text = typeof msg.content === 'string' ? msg.content : '';
          if (text) content.push({ type: 'text', text } as Anthropic.ContentBlockParam);
        }
        for (const tc of msg.tool_calls) {
          let input: Record<string, unknown> = {};
          try {
            input = JSON.parse(tc.function.arguments);
          } catch {
            // 参数解析失败，使用空对象
          }
          content.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input,
          } as Anthropic.ContentBlockParam);
        }
        anthropicMessages.push({ role: 'assistant', content });
      } else {
        const text = typeof msg.content === 'string' ? msg.content : '';
        anthropicMessages.push({ role: 'assistant', content: text || ' ' });
      }
      continue;
    }

    if (msg.role === 'tool') {
      // Anthropic 的工具结果是 user 角色的 tool_result 内容块
      const toolResultBlock: Anthropic.ToolResultBlockParam = {
        type: 'tool_result',
        tool_use_id: msg.tool_call_id ?? '',
        content: typeof msg.content === 'string' ? msg.content : '',
      };
      // 合并相邻的 tool_result 到同一条 user 消息（Anthropic 要求）
      const lastMsg = anthropicMessages[anthropicMessages.length - 1];
      if (lastMsg?.role === 'user' && Array.isArray(lastMsg.content)) {
        (lastMsg.content as Anthropic.ContentBlockParam[]).push(toolResultBlock);
      } else {
        anthropicMessages.push({ role: 'user', content: [toolResultBlock] });
      }
      continue;
    }
  }

  // Prompt Caching: 为最后一条 user 消息添加 cache_control 标记。
  // 这使得 system prompt + tools + 历史对话前缀都成为可缓存前缀，
  // 每轮新增的 user 消息成为缓存断点。
  if (enablePromptCaching && anthropicMessages.length > 0) {
    // 从后往前找最后一条 user 消息
    for (let i = anthropicMessages.length - 1; i >= 0; i--) {
      const msg = anthropicMessages[i];
      if (msg.role === 'user') {
        if (typeof msg.content === 'string') {
          // 将 string 内容转为带 cache_control 的 TextBlockParam[]
          anthropicMessages[i] = {
            role: 'user',
            content: [
              {
                type: 'text' as const,
                text: msg.content,
                cache_control: { type: 'ephemeral' as const },
              },
            ],
          } as Anthropic.MessageParam;
        } else if (Array.isArray(msg.content) && msg.content.length > 0) {
          // 为最后一个内容块添加 cache_control
          const blocks = [...msg.content] as Anthropic.ContentBlockParam[];
          const lastBlock = blocks[blocks.length - 1];
          blocks[blocks.length - 1] = {
            ...lastBlock,
            cache_control: { type: 'ephemeral' as const },
          } as Anthropic.ContentBlockParam;
          anthropicMessages[i] = {
            role: 'user',
            content: blocks,
          };
        }
        break;
      }
    }
  }

  return { systemPrompt, anthropicMessages };
}

/** 将通用消息内容转换为 Anthropic 内容块 */
function toAnthropicContent(content: Message['content']): Anthropic.ContentBlockParam[] | string {
  if (!content) return '';
  if (typeof content === 'string') return content;

  // MessageContent 数组（多模态）
  if (Array.isArray(content)) {
    const blocks: Anthropic.ContentBlockParam[] = [];
    for (const part of content) {
      if (part.type === 'text') {
        blocks.push({ type: 'text', text: part.text });
      } else if (part.type === 'image_url') {
        // 尝试将 base64 data URL 转换为 Anthropic image 格式
        const url = part.image_url?.url ?? '';
        const match = url.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          blocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: match[1] as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
              data: match[2],
            },
          });
        } else {
          // 外部 URL：使用 url 类型（需要 Anthropic API 支持）
          blocks.push({
            type: 'image',
            source: {
              type: 'url',
              url,
            },
          });
        }
      }
    }
    return blocks;
  }

  return '';
}

/** 从 Anthropic 工具调用内容块提取通用 ToolCall[] */
function extractToolCalls(content: Anthropic.ContentBlock[]): ToolCall[] {
  return content
    .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
    .map((block) => ({
      id: block.id,
      type: 'function' as const,
      function: {
        name: block.name,
        arguments: JSON.stringify(block.input),
      },
    }));
}

/** 从 Anthropic 内容块提取纯文本 */
function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

// ── Provider 实现 ──────────────────────────────────────────────

export class AnthropicProvider implements LLMProvider {
  private client: Anthropic;
  private defaultModel: string;
  private enableThinking: boolean;
  private thinkingBudget: number;
  private enablePromptCaching: boolean;

  constructor(config: AnthropicProviderConfig) {
    this.client = new Anthropic({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      timeout: config.timeout ?? 60_000,
    });
    this.defaultModel = config.defaultModel ?? 'claude-3-5-sonnet-20241022';
    this.enableThinking = config.enableThinking ?? false;
    this.thinkingBudget = config.thinkingBudget ?? 4_000;
    this.enablePromptCaching = config.enablePromptCaching ?? true;
  }

  /**
   * 非流式调用
   */
  async chat(request: ChatRequest): Promise<ChatResponse> {
    try {
      const { systemPrompt, anthropicMessages } = toAnthropicMessages(
        request.messages,
        this.enablePromptCaching,
      );

      const params = this.buildParams(request, systemPrompt, anthropicMessages);
      const response = await this.client.messages.create(
        params as Anthropic.MessageCreateParamsNonStreaming,
      );

      const toolCalls = extractToolCalls(response.content);
      const text = extractText(response.content);

      // 提取缓存统计（Prompt Caching 返回值）
      const cacheUsage = response.usage as unknown as Record<string, unknown>;
      const cacheReadTokens = (cacheUsage.cache_read_input_tokens as number) ?? 0;
      const cacheCreationTokens = (cacheUsage.cache_creation_input_tokens as number) ?? 0;

      return {
        id: response.id,
        content: text || null,
        tool_calls: toolCalls,
        finish_reason: this.normalizeStopReason(response.stop_reason),
        usage: {
          prompt_tokens: response.usage.input_tokens,
          completion_tokens: response.usage.output_tokens,
          total_tokens: response.usage.input_tokens + response.usage.output_tokens,
          cache_read_tokens: cacheReadTokens,
          cache_creation_tokens: cacheCreationTokens,
        },
      };
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  /**
   * 流式调用
   */
  async *chatStream(request: ChatRequest): AsyncIterable<StreamChunk> {
    try {
      const { systemPrompt, anthropicMessages } = toAnthropicMessages(
        request.messages,
        this.enablePromptCaching,
      );

      const params = this.buildParams(request, systemPrompt, anthropicMessages, true);

      const stream = this.client.messages.stream(
        params as Anthropic.MessageCreateParamsStreaming,
      );

      // 追踪工具调用构建状态（流式下按 index 累积参数）
      const toolCallBuilders: Map<number, { id: string; name: string; arguments: string }> = new Map();
      let isThinking = false;

      for await (const event of stream) {
        const chunk: StreamChunk = {};

        switch (event.type) {
          case 'content_block_start': {
            const block = event.content_block;
            if (block.type === 'thinking') {
              isThinking = true;
              chunk.isThinking = true;
            } else if (block.type === 'tool_use') {
              toolCallBuilders.set(event.index, {
                id: block.id,
                name: block.name,
                arguments: '',
              });
            }
            break;
          }

          case 'content_block_delta': {
            const delta = event.delta;
            if (delta.type === 'text_delta') {
              chunk.textDelta = delta.text;
              if (isThinking) {
                chunk.isThinking = true;
              }
            } else if (delta.type === 'thinking_delta') {
              // thinking 内容用 textDelta 传递但标记 isThinking=true，
              // collectStreamResponse 会跳过 isThinking 的内容
              chunk.textDelta = delta.thinking;
              chunk.isThinking = true;
            } else if (delta.type === 'input_json_delta') {
              const builder = toolCallBuilders.get(event.index);
              if (builder) {
                builder.arguments += delta.partial_json;
                chunk.toolCallDelta = {
                  index: event.index,
                  id: builder.id,
                  function: {
                    name: builder.name,
                    arguments: delta.partial_json,
                  },
                };
              }
            }
            break;
          }

          case 'content_block_stop': {
            if (isThinking) {
              isThinking = false;
            }
            break;
          }

          case 'message_delta': {
            if (event.delta.stop_reason) {
              chunk.finishReason = this.normalizeStopReason(event.delta.stop_reason);
            }
            if (event.usage) {
              chunk.usage = {
                prompt_tokens: 0,
                completion_tokens: event.usage.output_tokens,
                total_tokens: event.usage.output_tokens,
              };
            }
            break;
          }

          case 'message_start': {
            if (event.message.usage) {
              chunk.usage = {
                prompt_tokens: event.message.usage.input_tokens,
                completion_tokens: event.message.usage.output_tokens,
                total_tokens:
                  event.message.usage.input_tokens + event.message.usage.output_tokens,
              };
            }
            break;
          }
        }

        // 只 yield 有实际内容的 chunk
        if (
          chunk.textDelta ||
          chunk.toolCallDelta ||
          chunk.finishReason ||
          chunk.usage ||
          chunk.isThinking
        ) {
          yield chunk;
        }
      }
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  // --------------------------------------------------
  // 内部辅助方法
  // --------------------------------------------------

  /** 构建 Anthropic API 请求参数 */
  private buildParams(
    request: ChatRequest,
    systemPrompt: string,
    anthropicMessages: Anthropic.MessageParam[],
    stream = false,
  ): Anthropic.MessageCreateParams {
    const model = request.model || this.defaultModel;
    const maxTokens = request.max_tokens ?? 4096;

    const params: Anthropic.MessageCreateParams = {
      model,
      max_tokens: maxTokens,
      messages: anthropicMessages,
      stream,
    };

    if (systemPrompt) {
      if (this.enablePromptCaching) {
        // Prompt Caching: 将 system prompt 作为带 cache_control 的内容块。
        // Anthropic 会缓存 system 前缀，后续请求命中时 prompt token 成本降低 90%。
        // system 字段支持 TextBlockParam[] 格式，每个块可以独立设置 cache_control。
        params.system = [
          {
            type: 'text' as const,
            text: systemPrompt,
            cache_control: { type: 'ephemeral' as const },
          },
        ];
      } else {
        params.system = systemPrompt;
      }
    }

    if (request.tools && request.tools.length > 0) {
      const tools = request.tools.map(toAnthropicTool);
      if (this.enablePromptCaching && tools.length > 0) {
        // 为最后一个工具定义添加 cache_control 标记。
        // Anthropic Prompt Caching 要求 cache 断点放在工具列表末尾，
        // 这样整个 tools 数组都会被缓存。
        const lastTool = tools[tools.length - 1];
        tools[tools.length - 1] = {
          ...lastTool,
          cache_control: { type: 'ephemeral' as const },
        } as Anthropic.Tool;
      }
      params.tools = tools;
      // 允许模型自动决定是否调用工具
      params.tool_choice = { type: 'auto' };
    }

    if (request.temperature !== undefined) {
      // Anthropic temperature 范围 0-1（默认 1）
      params.temperature = Math.min(1, Math.max(0, request.temperature));
    }

    // 扩展思考（Extended Thinking）
    if (this.enableThinking) {
      params.thinking = {
        type: 'enabled',
        budget_tokens: this.thinkingBudget,
      };
      // 启用 extended thinking 时 temperature 必须为 1
      params.temperature = 1;
    }

    return params;
  }

  /** 标准化 Anthropic stop_reason 到通用 FinishReason */
  private normalizeStopReason(
    reason: string | null | undefined,
  ): 'stop' | 'tool_calls' | 'length' | 'content_filter' | null {
    if (!reason) return null;
    switch (reason) {
      case 'end_turn':
        return 'stop';
      case 'tool_use':
        return 'tool_calls';
      case 'max_tokens':
        return 'length';
      default:
        return 'stop';
    }
  }

  /** 将 SDK 错误转换为 LLMError */
  private wrapError(error: unknown): LLMError {
    if (error instanceof LLMError) return error;

    // 检查是否为 Anthropic APIError（通过 name 属性而非 instanceof，更健壮）
    const errObj = error as Record<string, unknown>;
    const isAPIError = error && typeof error === 'object' && errObj.name === 'APIError';
    if (isAPIError) {
      const status = errObj.status as number | undefined;
      const message = errObj.message as string;
      if (status === 401) {
        return new LLMError(
          `认证失败: ${message}`,
          LLMErrorType.AUTH_ERROR,
          status,
          false,
        );
      }
      if (status === 429) {
        return new LLMError(
          `请求限流: ${message}`,
          LLMErrorType.RATE_LIMIT,
          status,
          true,
        );
      }
      if (status && status >= 500) {
        return new LLMError(
          `服务端错误: ${message}`,
          LLMErrorType.SERVER_ERROR,
          status,
          true,
        );
      }
      return new LLMError(
        `API 错误: ${message}`,
        LLMErrorType.UNKNOWN,
        status ?? undefined,
        false,
      );
    }

    if (error instanceof Error) {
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
