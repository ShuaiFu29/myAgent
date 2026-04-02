/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Anthropic Provider 单元测试
 *
 * 测试覆盖：
 * - 消息格式转换（通用 → Anthropic）
 * - 工具调用处理
 * - 流式响应处理
 * - 错误包装
 * - Extended Thinking 支持
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AnthropicProvider } from '../../../src/llm/anthropic.js';
import type { ChatRequest } from '../../../src/core/types.js';

// ── Mock Anthropic SDK ──────────────────────────────────────────

vi.mock('@anthropic-ai/sdk', () => {
  const mockCreate = vi.fn();
  const mockStream = vi.fn();

  // 自定义 APIError 类（模拟 Anthropic SDK）
  class MockAPIError extends Error {
    constructor(
      message: string,
      public status?: number,
    ) {
      super(message);
      this.name = 'APIError';
    }
  }

  return {
    default: vi.fn(() => ({
      messages: {
        create: mockCreate,
        stream: mockStream,
      },
    })),
    APIError: MockAPIError,
  };
});

// 为了在测试中使用 MockAPIError，需要从 mock 中导出
const { APIError: MockAPIError } = await import('@anthropic-ai/sdk');

describe('AnthropicProvider', () => {
  let provider: AnthropicProvider;

  beforeEach(() => {
    provider = new AnthropicProvider({
      apiKey: 'test-key',
      defaultModel: 'claude-3-5-sonnet-20241022',
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ── 基础消息转换测试 ────────────────────────────────────────

  describe('消息格式转换', () => {
    it('应该正确转换纯文本消息', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Hello' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 5 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi there' },
        ],
      };

      const response = await provider.chat(request);

      expect(response.content).toBe('Hello');
      expect(response.finish_reason).toBe('stop');
      expect(response.usage?.prompt_tokens).toBe(10);
      expect(response.usage?.completion_tokens).toBe(5);
    });

    it('应该正确处理 system 消息', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Response' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 20, output_tokens: 10 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [
          { role: 'system', content: 'You are helpful' },
          { role: 'user', content: 'Help me' },
        ],
      };

      const response = await provider.chat(request);

      expect(response.content).toBe('Response');
      // 验证 system 消息被正确传递给 API（启用 prompt caching 后为 TextBlockParam[]）
      const callArgs = mockClient.messages.create.mock.calls[0][0];
      expect(callArgs.system).toEqual([
        { type: 'text', text: 'You are helpful', cache_control: { type: 'ephemeral' } },
      ]);
    });

    it('应该正确处理多模态内容（文本 + 图片）', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Image description' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 100, output_tokens: 20 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What is this?' },
              {
                type: 'image_url',
                image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' },
              },
            ],
          },
        ],
      };

      const response = await provider.chat(request);

      expect(response.content).toBe('Image description');
      const callArgs = mockClient.messages.create.mock.calls[0][0];
      expect(Array.isArray(callArgs.messages[0].content)).toBe(true);
    });
  });

  // ── 工具调用测试 ────────────────────────────────────────────

  describe('工具调用处理', () => {
    it('应该正确提取工具调用', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [
          { type: 'text', text: 'Let me search for that' },
          {
            type: 'tool_use',
            id: 'tool-1',
            name: 'search',
            input: { query: 'test' },
          },
        ],
        stop_reason: 'tool_use',
        usage: { input_tokens: 50, output_tokens: 30 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Search for test' }],
        tools: [
          {
            type: 'function',
            function: {
              name: 'search',
              description: 'Search',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
      };

      const response = await provider.chat(request);

      expect(response.tool_calls).toHaveLength(1);
      expect(response.tool_calls[0].id).toBe('tool-1');
      expect(response.tool_calls[0].function.name).toBe('search');
      expect(response.tool_calls[0].function.arguments).toBe('{"query":"test"}');
      expect(response.finish_reason).toBe('tool_calls');
    });

    it('应该正确处理工具结果消息', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-124',
        content: [{ type: 'text', text: 'Found results' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 80, output_tokens: 15 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [
          {
            role: 'assistant',
            content: 'Searching...',
            tool_calls: [
              {
                id: 'tool-1',
                type: 'function',
                function: { name: 'search', arguments: '{"query":"test"}' },
              },
            ],
          },
          {
            role: 'tool',
            content: 'Results: ...',
            tool_call_id: 'tool-1',
          },
        ],
      };

      const response = await provider.chat(request);

      expect(response.content).toBe('Found results');
      // 验证工具结果被正确转换为 Anthropic 格式
      const callArgs = mockClient.messages.create.mock.calls[0][0];
      const lastMsg = callArgs.messages[callArgs.messages.length - 1];
      expect(lastMsg.role).toBe('user');
      expect(Array.isArray(lastMsg.content)).toBe(true);
    });
  });

  // ── 流式响应测试 ────────────────────────────────────────────

  describe('流式响应处理', () => {
    it('应该正确处理文本流', async () => {
      const mockClient = (provider as any).client;
      const mockStream = {
        [Symbol.asyncIterator]: async function* () {
          yield { type: 'message_start', message: { usage: { input_tokens: 10, output_tokens: 0 } } };
          yield { type: 'content_block_start', index: 0, content_block: { type: 'text' } };
          yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello' } };
          yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ' world' } };
          yield { type: 'content_block_stop', index: 0 };
          yield { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } };
        },
      };
      mockClient.messages.stream.mockReturnValue(mockStream);

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Say hello' }],
      };

      const chunks = [];
      for await (const chunk of provider.chatStream(request)) {
        chunks.push(chunk);
      }

      expect(chunks.length).toBeGreaterThan(0);
      const textChunks = chunks.filter((c) => c.textDelta);
      expect(textChunks.length).toBeGreaterThan(0);
      expect(textChunks.map((c) => c.textDelta).join('')).toBe('Hello world');
    });

    it('应该正确处理工具调用流', async () => {
      const mockClient = (provider as any).client;
      const mockStream = {
        [Symbol.asyncIterator]: async function* () {
          yield { type: 'message_start', message: { usage: { input_tokens: 50, output_tokens: 0 } } };
          yield { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tool-1', name: 'search' } };
          yield { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"q' } };
          yield { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: 'uery":"test"}' } };
          yield { type: 'content_block_stop', index: 0 };
          yield { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 30 } };
        },
      };
      mockClient.messages.stream.mockReturnValue(mockStream);

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Search' }],
        tools: [
          {
            type: 'function',
            function: {
              name: 'search',
              description: 'Search',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
      };

      const chunks = [];
      for await (const chunk of provider.chatStream(request)) {
        chunks.push(chunk);
      }

      const toolChunks = chunks.filter((c) => c.toolCallDelta);
      expect(toolChunks.length).toBeGreaterThan(0);
    });

    it('应该正确处理 Extended Thinking 流', async () => {
      const thinkingProvider = new AnthropicProvider({
        apiKey: 'test-key',
        defaultModel: 'claude-3-7-sonnet-20250219',
        enableThinking: true,
        thinkingBudget: 5000,
      });

      const mockClient = (thinkingProvider as any).client;
      const mockStream = {
        [Symbol.asyncIterator]: async function* () {
          yield { type: 'message_start', message: { usage: { input_tokens: 20, output_tokens: 0 } } };
          yield { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } };
          yield { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Let me think...' } };
          yield { type: 'content_block_stop', index: 0 };
          yield { type: 'content_block_start', index: 1, content_block: { type: 'text' } };
          yield { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Answer' } };
          yield { type: 'content_block_stop', index: 1 };
          yield { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 25 } };
        },
      };
      mockClient.messages.stream.mockReturnValue(mockStream);

      const request: ChatRequest = {
        model: 'claude-3-7-sonnet-20250219',
        messages: [{ role: 'user', content: 'Think about this' }],
      };

      const chunks = [];
      for await (const chunk of thinkingProvider.chatStream(request)) {
        chunks.push(chunk);
      }

      const thinkingChunks = chunks.filter((c) => c.isThinking);
      expect(thinkingChunks.length).toBeGreaterThan(0);
    });
  });

  // ── 错误处理测试 ────────────────────────────────────────────

  describe('错误处理', () => {
    it('应该正确处理认证错误（401）', async () => {
      const mockClient = (provider as any).client;
      const error = new MockAPIError('Unauthorized', 401);
      mockClient.messages.create.mockRejectedValue(error);

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Test' }],
      };

      await expect(provider.chat(request)).rejects.toThrow('认证失败');
    });

    it('应该正确处理限流错误（429）', async () => {
      const mockClient = (provider as any).client;
      const error = new MockAPIError('Rate limited', 429);
      mockClient.messages.create.mockRejectedValue(error);

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Test' }],
      };

      await expect(provider.chat(request)).rejects.toThrow('请求限流');
    });

    it('应该正确处理服务端错误（5xx）', async () => {
      const mockClient = (provider as any).client;
      const error = new MockAPIError('Server error', 500);
      mockClient.messages.create.mockRejectedValue(error);

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Test' }],
      };

      await expect(provider.chat(request)).rejects.toThrow('服务端错误');
    });

    it('应该正确处理网络错误', async () => {
      const mockClient = (provider as any).client;
      const error = new Error('ETIMEDOUT');
      mockClient.messages.create.mockRejectedValue(error);

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Test' }],
      };

      await expect(provider.chat(request)).rejects.toThrow('ETIMEDOUT');
    });
  });

  // ── 配置测试 ────────────────────────────────────────────────

  describe('配置选项', () => {
    it('应该使用默认模型', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Response' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 5 },
      });

      const request: ChatRequest = {
        model: '', // 空模型，应使用默认值
        messages: [{ role: 'user', content: 'Test' }],
      };

      await provider.chat(request);

      const callArgs = mockClient.messages.create.mock.calls[0][0];
      expect(callArgs.model).toBe('claude-3-5-sonnet-20241022');
    });

    it('应该支持自定义温度', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Response' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 5 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Test' }],
        temperature: 0.5,
      };

      await provider.chat(request);

      const callArgs = mockClient.messages.create.mock.calls[0][0];
      expect(callArgs.temperature).toBe(0.5);
    });

    it('应该支持自定义 max_tokens', async () => {
      const mockClient = (provider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Response' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 5 },
      });

      const request: ChatRequest = {
        model: 'claude-3-5-sonnet-20241022',
        messages: [{ role: 'user', content: 'Test' }],
        max_tokens: 2000,
      };

      await provider.chat(request);

      const callArgs = mockClient.messages.create.mock.calls[0][0];
      expect(callArgs.max_tokens).toBe(2000);
    });

    it('应该在启用 Extended Thinking 时强制 temperature=1', async () => {
      const thinkingProvider = new AnthropicProvider({
        apiKey: 'test-key',
        defaultModel: 'claude-3-7-sonnet-20250219',
        enableThinking: true,
      });

      const mockClient = (thinkingProvider as any).client;
      mockClient.messages.create.mockResolvedValue({
        id: 'msg-123',
        content: [{ type: 'text', text: 'Response' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 10, output_tokens: 5 },
      });

      const request: ChatRequest = {
        model: 'claude-3-7-sonnet-20250219',
        messages: [{ role: 'user', content: 'Test' }],
        temperature: 0.5, // 应被覆盖为 1
      };

      await thinkingProvider.chat(request);

      const callArgs = mockClient.messages.create.mock.calls[0][0];
      expect(callArgs.temperature).toBe(1);
      expect(callArgs.thinking).toBeDefined();
    });
  });
});
