/**
 * LLM Mock 辅助工具
 *
 * 提供 Mock OpenAI API 响应的工厂函数，用于单元测试和集成测试。
 */

import type {
  ChatResponse,
  ToolCall,
  StreamChunk,
  LLMProvider,
  ChatRequest,
} from '../../src/core/types.js';

// ============================================================
// 非流式响应构造
// ============================================================

/** 构造一个纯文本的 ChatResponse */
export function makeTextResponse(content: string, id = 'resp-001'): ChatResponse {
  return {
    id,
    content,
    tool_calls: [],
    finish_reason: 'stop',
    usage: {
      prompt_tokens: 10,
      completion_tokens: content.length,
      total_tokens: 10 + content.length,
    },
  };
}

/** 构造一个包含 tool_calls 的 ChatResponse */
export function makeToolCallResponse(
  toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>,
  id = 'resp-002',
): ChatResponse {
  return {
    id,
    content: null,
    tool_calls: toolCalls.map((tc, i) => ({
      id: `call_${id}_${i}`,
      type: 'function' as const,
      function: {
        name: tc.name,
        arguments: JSON.stringify(tc.arguments),
      },
    })),
    finish_reason: 'tool_calls',
    usage: {
      prompt_tokens: 20,
      completion_tokens: 30,
      total_tokens: 50,
    },
  };
}

// ============================================================
// 流式响应构造
// ============================================================

/** 构造文本流式 chunks */
export function makeTextStreamChunks(content: string, chunkSize = 5): StreamChunk[] {
  const chunks: StreamChunk[] = [];
  for (let i = 0; i < content.length; i += chunkSize) {
    chunks.push({
      textDelta: content.slice(i, i + chunkSize),
    });
  }
  // 最后一个 chunk 带 finishReason
  if (chunks.length > 0) {
    chunks[chunks.length - 1].finishReason = 'stop';
    chunks[chunks.length - 1].usage = {
      prompt_tokens: 10,
      completion_tokens: content.length,
      total_tokens: 10 + content.length,
    };
  }
  return chunks;
}

/** 构造包含 tool_call 的流式 chunks */
export function makeToolCallStreamChunks(
  toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>,
): StreamChunk[] {
  const chunks: StreamChunk[] = [];
  for (let i = 0; i < toolCalls.length; i++) {
    const tc = toolCalls[i];
    const argsStr = JSON.stringify(tc.arguments);

    // 第一个 chunk: id + name
    chunks.push({
      toolCallDelta: {
        index: i,
        id: `call_stream_${i}`,
        function: {
          name: tc.name,
          arguments: '',
        },
      },
    });

    // 后续 chunks: arguments 分片
    const argChunkSize = 10;
    for (let j = 0; j < argsStr.length; j += argChunkSize) {
      chunks.push({
        toolCallDelta: {
          index: i,
          function: {
            arguments: argsStr.slice(j, j + argChunkSize),
          },
        },
      });
    }
  }

  // 最后加 finish_reason
  chunks.push({
    finishReason: 'tool_calls',
    usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 },
  });

  return chunks;
}

// ============================================================
// Mock LLM Provider
// ============================================================

/**
 * 创建一个 Mock LLM Provider
 *
 * @param responses - 按顺序返回的响应列表。每次调用 chat() 消费一个。
 */
export function createMockProvider(
  responses: ChatResponse[],
): LLMProvider & { callCount: number; lastRequest: ChatRequest | null } {
  let index = 0;
  const mock = {
    callCount: 0,
    lastRequest: null as ChatRequest | null,

    async chat(request: ChatRequest): Promise<ChatResponse> {
      mock.callCount++;
      mock.lastRequest = request;
      if (index >= responses.length) {
        throw new Error('MockProvider: no more responses');
      }
      return responses[index++];
    },

    async *chatStream(request: ChatRequest): AsyncIterable<StreamChunk> {
      mock.callCount++;
      mock.lastRequest = request;
      if (index >= responses.length) {
        throw new Error('MockProvider: no more responses');
      }
      const resp = responses[index++];
      // 将 ChatResponse 转为简单的流式 chunks
      if (resp.content) {
        const chunks = makeTextStreamChunks(resp.content);
        for (const chunk of chunks) {
          yield chunk;
        }
      }
      if (resp.tool_calls.length > 0) {
        const toolCallData = resp.tool_calls.map((tc: ToolCall) => ({
          name: tc.function.name,
          arguments: JSON.parse(tc.function.arguments),
        }));
        const chunks = makeToolCallStreamChunks(toolCallData);
        for (const chunk of chunks) {
          yield chunk;
        }
      }
    },
  };
  return mock;
}
