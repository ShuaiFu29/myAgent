/**
 * conversation-commands.ts 单元测试
 * 覆盖 saveConversation / cmdConversation / cmdInit
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  saveConversation,
  cmdConversation,
  cmdInit,
} from '../../../../src/cli/commands/conversation-commands.js';
import type { CommandContext } from '../../../../src/cli/commands/context.js';

function makeCtx(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    agentLoop: {} as never,
    setAgentLoop: vi.fn(),
    model: 'test-model',
    setModel: vi.fn(),
    sessionId: undefined,
    setSessionId: vi.fn(),
    conversationName: undefined,
    setConversationName: vi.fn(),
    contextManager: undefined,
    sessionManager: undefined,
    mcpManager: undefined,
    compactor: undefined,
    editTracker: undefined,
    memoryManager: undefined,
    conversationManager: undefined,
    initWizard: undefined,
    costTracker: undefined,
    backgroundTaskManager: undefined,
    codeIndexer: undefined,
    onClear: vi.fn(),
    onModelSwitch: undefined,
    onProviderSwitch: undefined,
    onRebuildSystemPrompt: undefined,
    currentBranchMemory: '',
    setCurrentBranchMemory: vi.fn(),
    currentBranch: 'main',
    appendBranchMemory: undefined,
    ...overrides,
  } as CommandContext;
}

// ──────────────────────────────────────────────────────────
// saveConversation
// ──────────────────────────────────────────────────────────

describe('saveConversation', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('manager 未初始化时静默返回', async () => {
    await saveConversation(makeCtx(), 'test');
    expect(logs).toHaveLength(0);
  });

  it('保存成功时打印成功消息并设置 conversationName', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const setConversationName = vi.fn();
    const ctx = makeCtx({
      conversationManager: { save } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
        getSystemPrompt: vi.fn().mockReturnValue(''),
      } as never,
      setConversationName,
    });
    await saveConversation(ctx, 'my-conv');
    expect(save).toHaveBeenCalled();
    expect(setConversationName).toHaveBeenCalledWith('my-conv');
    expect(logs.some((l) => l.includes('my-conv'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdConversation
// ──────────────────────────────────────────────────────────

describe('cmdConversation', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('manager 未初始化时给出提示', async () => {
    await cmdConversation(makeCtx(), []);
    expect(logs.some((l) => l.includes('对话管理未初始化'))).toBe(true);
  });

  it('list：无对话时给出提示', async () => {
    const ctx = makeCtx({
      conversationManager: { list: vi.fn().mockResolvedValue([]) } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, []);
    expect(logs.some((l) => l.includes('暂无'))).toBe(true);
  });

  it('list：有对话时展示列表', async () => {
    const ctx = makeCtx({
      conversationManager: {
        list: vi.fn().mockResolvedValue([
          { name: 'conv-a', updatedAt: new Date().toISOString(), messageCount: 5, model: 'kimi', preview: '测试' },
        ]),
      } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['list']);
    expect(logs.some((l) => l.includes('conv-a'))).toBe(true);
  });

  it('save：缺少名称时给出用法提示', async () => {
    const ctx = makeCtx({
      conversationManager: {} as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['save']);
    expect(logs.some((l) => l.includes('用法'))).toBe(true);
  });

  it('save：有名称时调用 saveConversation', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      conversationManager: { save } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([]),
        getSystemPrompt: vi.fn().mockReturnValue(''),
      } as never,
    });
    await cmdConversation(ctx, ['save', 'new-name']);
    expect(save).toHaveBeenCalled();
  });

  it('new：创建新对话', async () => {
    const clear = vi.fn();
    const setConversationName = vi.fn();
    const ctx = makeCtx({
      conversationManager: {} as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([]),
        clear,
      } as never,
      setConversationName,
    });
    await cmdConversation(ctx, ['new', 'fresh-conv']);
    expect(clear).toHaveBeenCalled();
    expect(setConversationName).toHaveBeenCalledWith('fresh-conv');
    expect(logs.some((l) => l.includes('fresh-conv'))).toBe(true);
  });

  it('switch：对话不存在时给出错误', async () => {
    const ctx = makeCtx({
      conversationManager: { load: vi.fn().mockResolvedValue(null) } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['switch', 'ghost']);
    expect(logs.some((l) => l.includes('不存在'))).toBe(true);
  });

  it('switch：存在时切换并替换消息', async () => {
    const replaceMessages = vi.fn();
    const setConversationName = vi.fn();
    const ctx = makeCtx({
      conversationManager: {
        load: vi.fn().mockResolvedValue({ messages: [], messageCount: 0 }),
      } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([]),
        replaceMessages,
      } as never,
      setConversationName,
    });
    await cmdConversation(ctx, ['switch', 'existing']);
    expect(replaceMessages).toHaveBeenCalled();
    expect(setConversationName).toHaveBeenCalledWith('existing');
  });

  it('inject：对话不存在时给出警告', async () => {
    const ctx = makeCtx({
      conversationManager: { extractContext: vi.fn().mockResolvedValue(null) } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['inject', 'empty-conv']);
    expect(logs.some((l) => l.includes('空或不存在'))).toBe(true);
  });

  it('inject：成功注入上下文', async () => {
    const addMessage = vi.fn();
    const ctx = makeCtx({
      conversationManager: { extractContext: vi.fn().mockResolvedValue('上下文内容') } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]), addMessage } as never,
    });
    await cmdConversation(ctx, ['inject', 'source-conv']);
    expect(addMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', content: '上下文内容' }));
  });

  it('delete：删除存在的对话', async () => {
    const remove = vi.fn().mockResolvedValue(true);
    const ctx = makeCtx({
      conversationManager: { remove } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['delete', 'old-conv']);
    expect(remove).toHaveBeenCalledWith('old-conv');
    expect(logs.some((l) => l.includes('已删除'))).toBe(true);
  });

  it('delete：对话不存在时给出警告', async () => {
    const ctx = makeCtx({
      conversationManager: { remove: vi.fn().mockResolvedValue(false) } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['delete', 'ghost']);
    expect(logs.some((l) => l.includes('不存在'))).toBe(true);
  });

  it('未知子命令给出错误', async () => {
    const ctx = makeCtx({
      conversationManager: {} as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdConversation(ctx, ['unknown-cmd']);
    expect(logs.some((l) => l.includes('未知子命令'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdInit
// ──────────────────────────────────────────────────────────

describe('cmdInit', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('initWizard 未初始化时给出提示', async () => {
    await cmdInit(makeCtx());
    expect(logs.some((l) => l.includes('初始化向导未配置'))).toBe(true);
  });

  it('初始化成功时打印结果', async () => {
    const ctx = makeCtx({
      initWizard: {
        run: vi.fn().mockResolvedValue({ provider: 'kimi', model: 'moonshot', memoryCreated: true }),
      } as never,
    });
    await cmdInit(ctx);
    expect(logs.some((l) => l.includes('kimi'))).toBe(true);
    expect(logs.some((l) => l.includes('MEMORY.md'))).toBe(true);
  });
});
