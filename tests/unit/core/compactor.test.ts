import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Compactor } from '../../../src/core/compactor.js';
import type { LLMProvider } from '../../../src/llm/provider.js';
import type { Message } from '../../../src/core/types.js';

describe('Compactor', () => {
  let mockProvider: LLMProvider;
  let compactor: Compactor;

  beforeEach(() => {
    // 创建 mock LLM Provider
    mockProvider = {
      chat: vi.fn(),
      chatStream: vi.fn(),
    };

    compactor = new Compactor({
      provider: mockProvider,
      model: 'test-model',
      keepRecentCount: 4,
    });
  });

  describe('compact', () => {
    it('消息过少时应返回 null', async () => {
      const messages: Message[] = [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好！' },
      ];

      const result = await compactor.compact(messages, 'system prompt');

      expect(result).toBeNull();
    });

    it('应正确压缩多条消息', async () => {
      const messages: Message[] = [
        { role: 'user', content: '消息 1' },
        { role: 'assistant', content: '回复 1' },
        { role: 'user', content: '消息 2' },
        { role: 'assistant', content: '回复 2' },
        { role: 'user', content: '消息 3' },
        { role: 'assistant', content: '回复 3' },
        { role: 'user', content: '消息 4' },
        { role: 'assistant', content: '回复 4' },
        { role: 'user', content: '消息 5' },
      ];

      // Mock LLM 返回摘要
      const mockStream = async function* () {
        yield { type: 'text' as const, content: '这是一个摘要' };
      };
      vi.mocked(mockProvider.chatStream).mockReturnValue(mockStream());

      const result = await compactor.compact(messages, 'system prompt');

      expect(result).not.toBeNull();
      expect(result!.removedCount).toBe(5); // 前 5 条消息被压缩
      expect(result!.keptMessages.length).toBe(4); // 保留最后 4 条
      expect(result!.summaryMessage.role).toBe('user');
      expect(result!.summaryMessage.content).toContain('对话历史摘要');
    });

    it('应保留最近 N 条消息', async () => {
      const messages: Message[] = Array.from({ length: 10 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as const,
        content: `消息 ${i + 1}`,
      }));

      const mockStream = async function* () {
        yield { type: 'text' as const, content: '摘要内容' };
      };
      vi.mocked(mockProvider.chatStream).mockReturnValue(mockStream());

      const result = await compactor.compact(messages, 'system prompt');

      expect(result).not.toBeNull();
      expect(result!.keptMessages.length).toBe(4);
      // 验证保留的是最后 4 条消息
      expect(result!.keptMessages[0].content).toBe('消息 7');
      expect(result!.keptMessages[3].content).toBe('消息 10');
    });

    it('应计算正确的 token 数', async () => {
      const messages: Message[] = Array.from({ length: 8 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as const,
        content: `消息 ${i + 1}`,
      }));

      const mockStream = async function* () {
        yield { type: 'text' as const, content: '摘要' };
      };
      vi.mocked(mockProvider.chatStream).mockReturnValue(mockStream());

      const result = await compactor.compact(messages, 'system prompt');

      expect(result).not.toBeNull();
      expect(result!.beforeTokens).toBeGreaterThan(0);
      expect(result!.afterTokens).toBeGreaterThan(0);
      // 压缩后应该更少 token
      expect(result!.afterTokens).toBeLessThan(result!.beforeTokens);
    });

    it('LLM 调用失败时应抛出错误', async () => {
      const messages: Message[] = Array.from({ length: 8 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as const,
        content: `消息 ${i + 1}`,
      }));

      // Mock LLM 抛出错误
      vi.mocked(mockProvider.chatStream).mockImplementation(() => {
        throw new Error('API 错误');
      });

      await expect(
        compactor.compact(messages, 'system prompt')
      ).rejects.toThrow('上下文压缩失败');
    });

    it('应包含 tool 消息的对话压缩', async () => {
      const messages: Message[] = [
        { role: 'user', content: '读取文件' },
        { role: 'assistant', content: '我来帮你读取文件' },
        {
          role: 'user',
          content: 'read_file 的结果：文件内容...',
        },
        { role: 'assistant', content: '文件已读取' },
        { role: 'user', content: '消息 5' },
        { role: 'assistant', content: '回复 5' },
        { role: 'user', content: '消息 6' },
        { role: 'assistant', content: '回复 6' },
        { role: 'user', content: '消息 7' },
      ];

      const mockStream = async function* () {
        yield { type: 'text' as const, content: '包含工具调用的摘要' };
      };
      vi.mocked(mockProvider.chatStream).mockReturnValue(mockStream());

      const result = await compactor.compact(messages, 'system prompt');

      expect(result).not.toBeNull();
      expect(result!.summaryMessage.content).toContain('对话历史摘要');
    });

    it('keepRecentCount 应可配置', async () => {
      const customCompactor = new Compactor({
        provider: mockProvider,
        model: 'test-model',
        keepRecentCount: 2,
      });

      const messages: Message[] = Array.from({ length: 8 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as const,
        content: `消息 ${i + 1}`,
      }));

      const mockStream = async function* () {
        yield { type: 'text' as const, content: '摘要' };
      };
      vi.mocked(mockProvider.chatStream).mockReturnValue(mockStream());

      const result = await customCompactor.compact(messages, 'system prompt');

      expect(result).not.toBeNull();
      expect(result!.keptMessages.length).toBe(2);
      expect(result!.removedCount).toBe(6);
    });

    it('摘要消息应包含标记', async () => {
      const messages: Message[] = Array.from({ length: 8 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as const,
        content: `消息 ${i + 1}`,
      }));

      const mockStream = async function* () {
        yield { type: 'text' as const, content: '摘要内容' };
      };
      vi.mocked(mockProvider.chatStream).mockReturnValue(mockStream());

      const result = await compactor.compact(messages, 'system prompt');

      expect(result).not.toBeNull();
      expect(result!.summaryMessage.content).toContain('[对话历史摘要]');
    });
  });
});
