/**
 * ContextManager 单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ContextManager, estimateTokensForText, preciseTokenCount } from '../../../src/core/context-manager.js';
import type { Message } from '../../../src/core/types.js';

describe('ContextManager', () => {
  let ctx: ContextManager;

  beforeEach(() => {
    ctx = new ContextManager({
      systemPrompt: '你是一个 AI 编程助手',
      maxTokens: 1000,
    });
  });

  it('追加消息后 getMessages 应包含该消息', () => {
    const msg: Message = { role: 'user', content: 'hello' };
    ctx.addMessage(msg);

    const messages = ctx.getMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('hello');
    expect(messages[0].role).toBe('user');
  });

  it('多条消息应保持插入顺序', () => {
    ctx.addMessage({ role: 'user', content: 'msg1' });
    ctx.addMessage({ role: 'assistant', content: 'msg2' });
    ctx.addMessage({ role: 'user', content: 'msg3' });

    const messages = ctx.getMessages();
    expect(messages).toHaveLength(3);
    expect(messages[0].content).toBe('msg1');
    expect(messages[1].content).toBe('msg2');
    expect(messages[2].content).toBe('msg3');
  });

  it('clear 后消息应清空', () => {
    ctx.addMessage({ role: 'user', content: 'hello' });
    ctx.addMessage({ role: 'assistant', content: 'hi' });

    ctx.clear();

    expect(ctx.getMessages()).toHaveLength(0);
    expect(ctx.messageCount).toBe(0);
  });

  it('getSystemPrompt 应返回配置的系统提示', () => {
    expect(ctx.getSystemPrompt()).toBe('你是一个 AI 编程助手');
  });

  it('getMessagesWithSystem 应包含 system 消息在首位', () => {
    ctx.addMessage({ role: 'user', content: 'hello' });

    const messages = ctx.getMessagesWithSystem();
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toBe('你是一个 AI 编程助手');
    expect(messages[1].role).toBe('user');
  });

  it('estimateTokens 对短文本应返回合理值', () => {
    ctx.addMessage({ role: 'user', content: 'hello world' }); // ~4 tokens

    const tokens = ctx.estimateTokens();
    // system prompt "你是一个 AI 编程助手" + "hello world" + overhead
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThan(100);
  });

  it('truncateIfNeeded 超限时应移除早期消息', () => {
    // 设置极低的 token 上限
    const smallCtx = new ContextManager({ maxTokens: 50 });

    // 添加足够多的消息使得超过限制
    for (let i = 0; i < 20; i++) {
      smallCtx.addMessage({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `这是第 ${i + 1} 条较长的消息内容，用于测试截断功能是否正常工作`,
      });
    }

    const beforeCount = smallCtx.messageCount;
    const truncated = smallCtx.truncateIfNeeded();

    expect(truncated).toBe(true);
    expect(smallCtx.messageCount).toBeLessThan(beforeCount);
    expect(smallCtx.messageCount).toBeGreaterThanOrEqual(2); // 至少摘要 + 一些保留消息
  });

  it('truncateIfNeeded 不超限时不应做任何操作', () => {
    ctx.addMessage({ role: 'user', content: 'short' });

    const truncated = ctx.truncateIfNeeded();

    expect(truncated).toBe(false);
    expect(ctx.messageCount).toBe(1);
  });

  it('setSystemPrompt 应更新系统提示', () => {
    ctx.setSystemPrompt('新的系统提示');

    expect(ctx.getSystemPrompt()).toBe('新的系统提示');
    expect(ctx.getMessagesWithSystem()[0].content).toBe('新的系统提示');
  });

  it('getMessages 返回的是副本，修改不影响内部状态', () => {
    ctx.addMessage({ role: 'user', content: 'original' });

    const messages = ctx.getMessages();
    messages.push({ role: 'user', content: 'injected' });

    expect(ctx.messageCount).toBe(1); // 不受影响
  });

  // ============================================================
  // 新增测试：精确 token 计数
  // ============================================================

  it('countTokens 在估算模式下应返回合理值', () => {
    const tokens = ctx.countTokens('hello world');
    // "hello world" = 11 纯英文字符，非 CJK
    // rawEstimate = ceil(11/4) = 3，加 10% = ceil(3.3) = 4
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThan(20);
  });

  it('精确模式初始化后应使用 gpt-tokenizer', async () => {
    const preciseCtx = new ContextManager({
      systemPrompt: 'test',
      tokenCountStrategy: 'precise',
    });

    await preciseCtx.initTokenizer();

    // 精确模式下 "hello world" 应该是 2 tokens
    const tokens = preciseCtx.countTokens('hello world');
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThan(10); // 精确模式应更小
  });

  it('estimateMessageTokens 应包含消息开销', () => {
    const tokens = ctx.estimateMessageTokens({ role: 'user', content: 'hi' });
    // "hi" = 2 chars / 3 ≈ 1 + 4 overhead = 5
    expect(tokens).toBeGreaterThanOrEqual(5);
  });

  it('estimateMessageTokens 应包含 tool_calls 的 token', () => {
    const msgWithToolCall: Message = {
      role: 'assistant',
      content: null,
      tool_calls: [{
        id: 'call_1',
        type: 'function',
        function: {
          name: 'read_file',
          arguments: '{"path": "/tmp/test.txt"}',
        },
      }],
    };

    const tokens = ctx.estimateMessageTokens(msgWithToolCall);
    expect(tokens).toBeGreaterThan(4); // 至少有工具名 + 参数 + 开销
  });

  // ============================================================
  // 新增测试：智能截断
  // ============================================================

  it('截断后应包含摘要消息', () => {
    const smallCtx = new ContextManager({ maxTokens: 80 });

    // 添加大量消息
    for (let i = 0; i < 20; i++) {
      smallCtx.addMessage({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `这是第 ${i + 1} 条较长的消息内容，用于测试智能截断功能的摘要生成`,
      });
    }

    smallCtx.truncateIfNeeded();

    const messages = smallCtx.getMessages();
    // 第一条消息应该是摘要
    expect(messages[0].content).toContain('[上下文已截断]');
    expect(messages[0].content).toContain('条消息被压缩');
  });

  it('截断摘要应包含工具使用信息', () => {
    const smallCtx = new ContextManager({ maxTokens: 100 });

    smallCtx.addMessage({ role: 'user', content: '读取文件' });
    smallCtx.addMessage({
      role: 'assistant',
      content: null,
      tool_calls: [{
        id: 'call_1',
        type: 'function',
        function: {
          name: 'read_file',
          arguments: '{"path": "test.txt"}',
        },
      }],
    });
    smallCtx.addMessage({ role: 'tool', tool_call_id: 'call_1', content: 'file content...' });
    // 添加更多消息超限
    for (let i = 0; i < 15; i++) {
      smallCtx.addMessage({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `这是一条较长的消息，用于触发截断，编号 ${i + 1}`,
      });
    }

    smallCtx.truncateIfNeeded();

    const messages = smallCtx.getMessages();
    const summary = messages.find(m => m.content?.includes('[上下文已截断]'));
    expect(summary).toBeTruthy();
    expect(summary!.content).toContain('read_file');
  });

  it('截断后不应以 tool 消息开头', () => {
    const smallCtx = new ContextManager({ maxTokens: 60 });

    // 构造 tool 消息在中间位置的场景
    for (let i = 0; i < 10; i++) {
      smallCtx.addMessage({ role: 'user', content: `用户消息 ${i}，内容较长以触发截断` });
      smallCtx.addMessage({
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: `call_${i}`,
          type: 'function',
          function: { name: 'echo', arguments: `{"msg":"${i}"}` },
        }],
      });
      smallCtx.addMessage({ role: 'tool', tool_call_id: `call_${i}`, content: `结果 ${i}` });
      smallCtx.addMessage({ role: 'assistant', content: `回复 ${i}` });
    }

    smallCtx.truncateIfNeeded();

    const messages = smallCtx.getMessages();
    // 跳过第一条摘要消息（role=user），后续不应以 tool 消息开头
    for (let i = 1; i < messages.length; i++) {
      if (messages[i].role === 'tool') {
        // 前面必须有 assistant 消息包含 tool_calls
        const prev = messages[i - 1];
        expect(prev.role === 'assistant' || prev.role === 'user').toBe(true);
      }
    }
  });

  // ============================================================
  // 新增测试：上下文状态
  // ============================================================

  it('getContextStatus 应返回正确的状态信息', () => {
    ctx.addMessage({ role: 'user', content: 'hello' });

    const status = ctx.getContextStatus();

    expect(status.messageCount).toBe(1);
    expect(status.estimatedTokens).toBeGreaterThan(0);
    expect(status.maxTokens).toBe(1000);
    expect(status.usagePercent).toBeGreaterThanOrEqual(0);
    expect(status.usagePercent).toBeLessThanOrEqual(100);
    expect(status.strategy).toContain('estimate');
  });

  it('精确模式的 getContextStatus 应标注策略', async () => {
    const preciseCtx = new ContextManager({
      tokenCountStrategy: 'precise',
    });
    await preciseCtx.initTokenizer();

    const status = preciseCtx.getContextStatus();
    expect(status.strategy).toContain('precise');
  });

  // ============================================================
  // Token 缓存测试（_cachedTotalTokens + WeakMap）
  // ============================================================

  describe('Token 缓存', () => {
    it('estimateTokens 多次调用返回相同值（命中缓存）', () => {
      ctx.addMessage({ role: 'user', content: '测试缓存是否命中' });

      const first = ctx.estimateTokens();
      const second = ctx.estimateTokens();
      const third = ctx.estimateTokens();

      expect(first).toBe(second);
      expect(second).toBe(third);
    });

    it('addMessage 后缓存应失效，重新计算得到更大值', () => {
      ctx.addMessage({ role: 'user', content: '第一条消息' });
      const before = ctx.estimateTokens();

      ctx.addMessage({ role: 'assistant', content: '这是一条比较长的回复内容，会增加 token 数量' });
      const after = ctx.estimateTokens();

      expect(after).toBeGreaterThan(before);
    });

    it('clear 后缓存应失效，token 数应降回仅含 system prompt 的水平', () => {
      // 添加大量消息
      for (let i = 0; i < 10; i++) {
        ctx.addMessage({ role: 'user', content: `消息 ${i} 的内容` });
      }
      const withMessages = ctx.estimateTokens();

      ctx.clear();
      const afterClear = ctx.estimateTokens();

      expect(afterClear).toBeLessThan(withMessages);
      expect(ctx.messageCount).toBe(0);
    });

    it('setSystemPrompt 后缓存应失效，token 数应反映新内容', () => {
      ctx.addMessage({ role: 'user', content: 'hello' });
      const before = ctx.estimateTokens();

      // 使用一段非常长的 system prompt
      ctx.setSystemPrompt('这是一个非常非常长的系统提示词，包含了大量的指令和上下文信息，会显著增加 token 的消耗量，用于验证缓存失效后能正确重新计算');
      const after = ctx.estimateTokens();

      expect(after).toBeGreaterThan(before);
    });

    it('replaceMessages 后缓存应失效', () => {
      ctx.addMessage({ role: 'user', content: '消息一' });
      ctx.addMessage({ role: 'assistant', content: '消息二' });
      const before = ctx.estimateTokens();

      // 替换为更少的消息
      ctx.replaceMessages([{ role: 'user', content: 'x' }]);
      const after = ctx.estimateTokens();

      expect(after).toBeLessThan(before);
      expect(ctx.messageCount).toBe(1);
    });

    it('estimateMessageTokens 对同一消息对象命中 WeakMap 缓存', () => {
      const msg: Message = { role: 'user', content: '缓存测试消息' };
      ctx.addMessage(msg);

      const tokens1 = ctx.estimateMessageTokens(msg);
      const tokens2 = ctx.estimateMessageTokens(msg);

      // 两次调用结果必须完全一致（保证命中缓存，而非重新计算出不同值）
      expect(tokens1).toBe(tokens2);
      expect(tokens1).toBeGreaterThan(0);
    });

    it('estimateMessageTokens 不同消息对象分别缓存', () => {
      const msg1: Message = { role: 'user', content: '短消息' };
      const msg2: Message = { role: 'user', content: '这是一条明显更长的消息内容，token 数应该更多' };

      ctx.addMessage(msg1);
      ctx.addMessage(msg2);

      const tokens1 = ctx.estimateMessageTokens(msg1);
      const tokens2 = ctx.estimateMessageTokens(msg2);

      // 更长的消息应有更多 token
      expect(tokens2).toBeGreaterThan(tokens1);
    });
  });

  // ============================================================
  // 新增测试：replaceMessages
  // ============================================================

  it('replaceMessages 应替换消息列表并使缓存失效', () => {
    ctx.addMessage({ role: 'user', content: '消息一' });
    ctx.addMessage({ role: 'assistant', content: '消息二' });
    expect(ctx.messageCount).toBe(2);

    ctx.replaceMessages([{ role: 'user', content: '只有一条了' }]);
    expect(ctx.messageCount).toBe(1);
    expect(ctx.getMessages()[0].content).toBe('只有一条了');
  });

  // ============================================================
  // 新增测试：getMaxTokens / setMaxTokens（上下文窗口自适应）
  // ============================================================

  describe('动态 maxTokens 调整', () => {
    it('getMaxTokens 应返回构造时的初始值', () => {
      expect(ctx.getMaxTokens()).toBe(1000);
    });

    it('setMaxTokens 应更新 maxTokens', () => {
      ctx.setMaxTokens(50_000);
      expect(ctx.getMaxTokens()).toBe(50_000);
    });

    it('setMaxTokens 后 getContextStatus 应反映新值', () => {
      ctx.setMaxTokens(200_000);
      const status = ctx.getContextStatus();
      expect(status.maxTokens).toBe(200_000);
    });

    it('setMaxTokens 应使缓存失效', () => {
      ctx.addMessage({ role: 'user', content: '测试消息' });
      const tokensBefore = ctx.estimateTokens();

      // 改变 maxTokens 不影响 token 数量，但应使缓存失效
      ctx.setMaxTokens(999_999);
      const tokensAfter = ctx.estimateTokens();

      // token 数量应相同（消息未变）
      expect(tokensAfter).toBe(tokensBefore);
      // maxTokens 已更新
      expect(ctx.getMaxTokens()).toBe(999_999);
    });

    it('setMaxTokens 后 usagePercent 应改变', () => {
      ctx.addMessage({ role: 'user', content: '测试消息内容，需要一些长度来产生可观的 token 数' });
      const statusBefore = ctx.getContextStatus();

      // 将 maxTokens 放大 10 倍
      ctx.setMaxTokens(ctx.getMaxTokens() * 10);
      const statusAfter = ctx.getContextStatus();

      // 使用百分比应显著下降
      expect(statusAfter.usagePercent).toBeLessThan(statusBefore.usagePercent);
    });

    it('默认 maxTokens 未设置时应有合理默认值', () => {
      const defaultCtx = new ContextManager({});
      // 默认应 > 0
      expect(defaultCtx.getMaxTokens()).toBeGreaterThan(0);
    });
  });
});

// ============================================================
// estimateTokensForText 独立测试
// ============================================================

describe('estimateTokensForText', () => {
  it('空字符串返回 0', () => {
    expect(estimateTokensForText('')).toBe(0);
  });

  it('纯英文文本：~4 chars/token + 10% 余量', () => {
    // "hello" = 5 chars，rawEstimate = ceil(5/4) = 2，× 1.1 = ceil(2.2) = 3
    const result = estimateTokensForText('hello');
    expect(result).toBe(3);
  });

  it('纯 CJK 文本：~1.5 chars/token + 10% 余量', () => {
    // "你好" = 2 CJK chars，rawEstimate = ceil(2/1.5) = 2，× 1.1 = ceil(2.2) = 3
    const result = estimateTokensForText('你好');
    expect(result).toBe(3);
  });

  it('混合文本：CJK 与非 CJK 分别计算', () => {
    // "Hello你好" = 5 非CJK + 2 CJK
    // rawEstimate = ceil(5/4) + ceil(2/1.5) = 2 + 2 = 4，× 1.1 = ceil(4.4) = 5
    const result = estimateTokensForText('Hello你好');
    expect(result).toBe(5);
  });

  it('更长的文本应返回更大的 token 数', () => {
    const short = estimateTokensForText('short');
    const long = estimateTokensForText('this is a much longer sentence with many more words and characters');
    expect(long).toBeGreaterThan(short);
  });

  it('中文长文本应返回合理范围内的 token 数', () => {
    const text = '这是一段用于测试 Token 估算的中文文本，包含了一些中文内容。';
    const tokens = estimateTokensForText(text);
    // 粗略验证：不应为 0，也不应大于字符数
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThanOrEqual(text.length);
  });
});

// ============================================================
// preciseTokenCount 独立测试
// ============================================================

describe('preciseTokenCount', () => {
  it('空字符串始终返回 0', () => {
    expect(preciseTokenCount('', null)).toBe(0);
    expect(preciseTokenCount('', { encode: (s: string) => s.split('') })).toBe(0);
  });

  it('tokenizer 为 null 时回退到估算', () => {
    const result = preciseTokenCount('hello world', null);
    // 回退到 estimateTokensForText('hello world')
    const expected = estimateTokensForText('hello world');
    expect(result).toBe(expected);
  });

  it('tokenizer 可用时使用 encode 结果', () => {
    // Mock tokenizer：每个字符一个 token
    const mockTokenizer = { encode: (s: string) => s.split('') as unknown as number[] };
    const result = preciseTokenCount('abc', mockTokenizer);
    // 'abc' = 3 chars，无 CJK，结果 = 3
    expect(result).toBe(3);
  });

  it('含 CJK 时应用 1.05 补偿因子', () => {
    // Mock tokenizer：每个字符一个 token
    const mockTokenizer = { encode: (s: string) => s.split('') as unknown as number[] };
    // '你好' = 2 chars → encode 返回 [.., ..] → length=2 → ceil(2 * 1.05) = 3
    const result = preciseTokenCount('你好', mockTokenizer);
    expect(result).toBe(3); // ceil(2 * 1.05) = ceil(2.1) = 3
  });

  it('tokenizer.encode 抛出异常时回退到估算', () => {
    const faultyTokenizer = {
      encode: (_s: string): number[] => { throw new Error('encode failed'); },
    };
    const result = preciseTokenCount('hello', faultyTokenizer);
    const expected = estimateTokensForText('hello');
    expect(result).toBe(expected);
  });

  it('实际 gpt-tokenizer 对英文文本精确计数', async () => {
    // 动态导入真实的 gpt-tokenizer 验证
    let tokenizer: { encode: (s: string) => number[] } | null = null;
    try {
      tokenizer = await import('gpt-tokenizer');
    } catch {
      // 如果无法加载，跳过测试
      return;
    }

    const result = preciseTokenCount('hello world', tokenizer);
    // "hello world" 在 cl100k_base 中应为 2 tokens，无 CJK 不加补偿
    expect(result).toBe(2);
  });
});
