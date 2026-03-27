/**
 * OpenAI 兼容 Provider 单元测试
 *
 * 通过 mock openai SDK 来测试请求构建、响应解析、错误处理等逻辑。
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OpenAICompatProvider } from '../../../src/llm/openai-compat.js';
import { LLMError, LLMErrorType } from '../../../src/core/types.js';
import type { ChatRequest, StreamChunk } from '../../../src/core/types.js';

// Mock openai 模块
vi.mock('openai', () => {
  const mockCreate = vi.fn();

  class MockOpenAI {
    chat = {
      completions: {
        create: mockCreate,
      },
    };

    constructor(_config: Record<string, unknown>) {
      // 存储配置供测试检查
    }
  }

  // 模拟 APIError
  class APIError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = 'APIError';
    }
  }

  MockOpenAI.APIError = APIError;

  return { default: MockOpenAI };
});

// 获取 mock 的 create 函数
async function getMockCreate() {
  const OpenAI = (await import('openai')).default;
  const instance = new OpenAI({ apiKey: 'test' });
  return instance.chat.completions.create as ReturnType<typeof vi.fn>;
}

function createProvider() {
  return new OpenAICompatProvider({
    apiKey: 'test-key',
    baseURL: 'https://api.test.com/v1',
    defaultModel: 'test-model',
  });
}

function makeBasicRequest(): ChatRequest {
  return {
    model: 'test-model',
    messages: [{ role: 'user', content: 'hello' }],
  };
}

describe('OpenAICompatProvider', () => {
  let mockCreate: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    mockCreate = await getMockCreate();
    mockCreate.mockReset();
  });

  // ==========================================================
  // 非流式测试
  // ==========================================================

  describe('chat (非流式)', () => {
    it('应正确解析纯文本响应', async () => {
      const provider = createProvider();

      mockCreate.mockResolvedValue({
        id: 'chatcmpl-001',
        choices: [
          {
            message: {
              content: 'Hello! How can I help you?',
              tool_calls: undefined,
            },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 8,
          total_tokens: 18,
        },
      });

      const result = await provider.chat(makeBasicRequest());

      expect(result.id).toBe('chatcmpl-001');
      expect(result.content).toBe('Hello! How can I help you?');
      expect(result.tool_calls).toEqual([]);
      expect(result.finish_reason).toBe('stop');
      expect(result.usage).toEqual({
        prompt_tokens: 10,
        completion_tokens: 8,
        total_tokens: 18,
      });
    });

    it('应正确解析包含 tool_calls 的响应', async () => {
      const provider = createProvider();

      mockCreate.mockResolvedValue({
        id: 'chatcmpl-002',
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_abc123',
                  type: 'function',
                  function: {
                    name: 'read_file',
                    arguments: '{"path": "src/index.ts"}',
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: {
          prompt_tokens: 20,
          completion_tokens: 15,
          total_tokens: 35,
        },
      });

      const result = await provider.chat(makeBasicRequest());

      expect(result.content).toBeNull();
      expect(result.tool_calls).toHaveLength(1);
      expect(result.tool_calls[0]).toEqual({
        id: 'call_abc123',
        type: 'function',
        function: {
          name: 'read_file',
          arguments: '{"path": "src/index.ts"}',
        },
      });
      expect(result.finish_reason).toBe('tool_calls');
    });

    it('应正确解析多个 tool_calls', async () => {
      const provider = createProvider();

      mockCreate.mockResolvedValue({
        id: 'chatcmpl-003',
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: {
                    name: 'read_file',
                    arguments: '{"path": "a.ts"}',
                  },
                },
                {
                  id: 'call_2',
                  type: 'function',
                  function: {
                    name: 'read_file',
                    arguments: '{"path": "b.ts"}',
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: {
          prompt_tokens: 30,
          completion_tokens: 25,
          total_tokens: 55,
        },
      });

      const result = await provider.chat(makeBasicRequest());

      expect(result.tool_calls).toHaveLength(2);
      expect(result.tool_calls[0].function.name).toBe('read_file');
      expect(result.tool_calls[1].function.name).toBe('read_file');
      expect(result.tool_calls[0].id).toBe('call_1');
      expect(result.tool_calls[1].id).toBe('call_2');
    });

    it('应将请求中的 tools 正确传递', async () => {
      const provider = createProvider();

      mockCreate.mockResolvedValue({
        id: 'chatcmpl-004',
        choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
      });

      const request: ChatRequest = {
        model: 'test-model',
        messages: [{ role: 'user', content: 'hello' }],
        tools: [
          {
            type: 'function',
            function: {
              name: 'read_file',
              description: 'Read a file',
              parameters: {
                type: 'object',
                properties: {
                  path: { type: 'string', description: 'File path' },
                },
                required: ['path'],
              },
            },
          },
        ],
        temperature: 0.7,
        max_tokens: 1000,
      };

      await provider.chat(request);

      expect(mockCreate).toHaveBeenCalledTimes(1);
      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.tools).toHaveLength(1);
      expect(callArgs.tools[0].function.name).toBe('read_file');
      expect(callArgs.temperature).toBe(0.7);
      expect(callArgs.max_tokens).toBe(1000);
      expect(callArgs.stream).toBe(false);
    });
  });

  // ==========================================================
  // 流式测试
  // ==========================================================

  describe('chatStream (流式)', () => {
    it('应正确产出文本流式 chunks', async () => {
      const provider = createProvider();

      // 模拟 async iterable
      const fakeStream = (async function* () {
        yield {
          choices: [{ delta: { content: 'Hello' }, finish_reason: null }],
        };
        yield {
          choices: [{ delta: { content: ' world' }, finish_reason: null }],
        };
        yield {
          choices: [{ delta: { content: '!' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        };
      })();

      mockCreate.mockResolvedValue(fakeStream);

      const chunks: StreamChunk[] = [];
      for await (const chunk of provider.chatStream(makeBasicRequest())) {
        chunks.push(chunk);
      }

      expect(chunks).toHaveLength(3);
      expect(chunks[0].textDelta).toBe('Hello');
      expect(chunks[1].textDelta).toBe(' world');
      expect(chunks[2].textDelta).toBe('!');
      expect(chunks[2].finishReason).toBe('stop');
      expect(chunks[2].usage?.total_tokens).toBe(8);
    });

    it('应正确产出 tool_call 流式 chunks', async () => {
      const provider = createProvider();

      const fakeStream = (async function* () {
        // 第一个 chunk: tool_call 开始（id + name）
        yield {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_stream_1',
                    function: { name: 'read_file', arguments: '' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        };
        // 第二个 chunk: arguments 增量
        yield {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { arguments: '{"path":' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        };
        // 第三个 chunk: arguments 完成
        yield {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { arguments: '"test.ts"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        };
      })();

      mockCreate.mockResolvedValue(fakeStream);

      const chunks: StreamChunk[] = [];
      for await (const chunk of provider.chatStream(makeBasicRequest())) {
        chunks.push(chunk);
      }

      expect(chunks).toHaveLength(3);
      // 第一个 chunk 带 id 和 name
      expect(chunks[0].toolCallDelta?.id).toBe('call_stream_1');
      expect(chunks[0].toolCallDelta?.function?.name).toBe('read_file');
      // 后续 chunk 带 arguments 增量
      expect(chunks[1].toolCallDelta?.function?.arguments).toBe('{"path":');
      expect(chunks[2].toolCallDelta?.function?.arguments).toBe('"test.ts"}');
      expect(chunks[2].finishReason).toBe('tool_calls');
    });
  });

  // ==========================================================
  // 错误处理测试
  // ==========================================================

  describe('错误处理', () => {
    it('应将 401 错误转为 AUTH_ERROR', async () => {
      const provider = createProvider();
      const OpenAI = (await import('openai')).default;
      const APIError = (OpenAI as unknown as { APIError: new (status: number, message: string) => Error & { status: number } }).APIError;

      mockCreate.mockRejectedValue(new APIError(401, 'Invalid API key'));

      try {
        await provider.chat(makeBasicRequest());
        expect.fail('应该抛出错误');
      } catch (error) {
        expect(error).toBeInstanceOf(LLMError);
        const llmError = error as LLMError;
        expect(llmError.type).toBe(LLMErrorType.AUTH_ERROR);
        expect(llmError.statusCode).toBe(401);
        expect(llmError.retryable).toBe(false);
      }
    });

    it('应将 429 错误转为 RATE_LIMIT', async () => {
      const provider = createProvider();
      const OpenAI = (await import('openai')).default;
      const APIError = (OpenAI as unknown as { APIError: new (status: number, message: string) => Error & { status: number } }).APIError;

      mockCreate.mockRejectedValue(new APIError(429, 'Rate limit exceeded'));

      try {
        await provider.chat(makeBasicRequest());
        expect.fail('应该抛出错误');
      } catch (error) {
        expect(error).toBeInstanceOf(LLMError);
        const llmError = error as LLMError;
        expect(llmError.type).toBe(LLMErrorType.RATE_LIMIT);
        expect(llmError.statusCode).toBe(429);
        expect(llmError.retryable).toBe(true);
      }
    });

    it('应将 500 错误转为 SERVER_ERROR', async () => {
      const provider = createProvider();
      const OpenAI = (await import('openai')).default;
      const APIError = (OpenAI as unknown as { APIError: new (status: number, message: string) => Error & { status: number } }).APIError;

      mockCreate.mockRejectedValue(new APIError(500, 'Internal server error'));

      try {
        await provider.chat(makeBasicRequest());
        expect.fail('应该抛出错误');
      } catch (error) {
        expect(error).toBeInstanceOf(LLMError);
        const llmError = error as LLMError;
        expect(llmError.type).toBe(LLMErrorType.SERVER_ERROR);
        expect(llmError.statusCode).toBe(500);
        expect(llmError.retryable).toBe(true);
      }
    });
  });
});
