/**
 * session-commands.ts 单元测试
 * 覆盖 cmdSave / autoSaveSession / cmdListSessions
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  cmdSave,
  autoSaveSession,
  cmdListSessions,
} from '../../../../src/cli/commands/session-commands.js';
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
// cmdSave
// ──────────────────────────────────────────────────────────

describe('cmdSave', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('manager 未初始化时给出提示', async () => {
    await cmdSave(makeCtx());
    expect(logs.some((l) => l.includes('会话管理未初始化'))).toBe(true);
  });

  it('没有消息时给出提示', async () => {
    const ctx = makeCtx({
      sessionManager: { generateId: vi.fn(), save: vi.fn() } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdSave(ctx);
    expect(logs.some((l) => l.includes('没有对话内容'))).toBe(true);
  });

  it('有消息时保存并打印成功', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const setSessionId = vi.fn();
    const ctx = makeCtx({
      sessionManager: {
        generateId: vi.fn().mockReturnValue('session-abc'),
        save,
      } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
        getSystemPrompt: vi.fn().mockReturnValue(''),
      } as never,
      setSessionId,
    });
    await cmdSave(ctx);
    expect(save).toHaveBeenCalled();
    expect(setSessionId).toHaveBeenCalledWith('session-abc');
    expect(logs.some((l) => l.includes('已保存'))).toBe(true);
  });

  it('已有 sessionId 时重用', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      sessionId: 'existing-id',
      sessionManager: { save } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
        getSystemPrompt: vi.fn().mockReturnValue(''),
      } as never,
    });
    await cmdSave(ctx);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'existing-id' }),
    );
  });
});

// ──────────────────────────────────────────────────────────
// autoSaveSession
// ──────────────────────────────────────────────────────────

describe('autoSaveSession', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('manager 未初始化时静默返回', async () => {
    await autoSaveSession(makeCtx());
    expect(logs).toHaveLength(0);
  });

  it('消息为空时不保存', async () => {
    const save = vi.fn();
    const ctx = makeCtx({
      sessionManager: { save, generateId: vi.fn() } as never,
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await autoSaveSession(ctx);
    expect(save).not.toHaveBeenCalled();
  });

  it('有消息时自动保存', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      sessionManager: { save, generateId: vi.fn().mockReturnValue('auto-id') } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hello' }]),
        getSystemPrompt: vi.fn().mockReturnValue(''),
      } as never,
    });
    await autoSaveSession(ctx);
    expect(save).toHaveBeenCalled();
    expect(logs.some((l) => l.includes('自动保存'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdListSessions
// ──────────────────────────────────────────────────────────

describe('cmdListSessions', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('manager 未初始化时给出提示', async () => {
    await cmdListSessions(makeCtx());
    expect(logs.some((l) => l.includes('会话管理未初始化'))).toBe(true);
  });

  it('无会话时给出提示', async () => {
    const ctx = makeCtx({
      sessionManager: { list: vi.fn().mockResolvedValue([]) } as never,
    });
    await cmdListSessions(ctx);
    expect(logs.some((l) => l.includes('暂无'))).toBe(true);
  });

  it('有会话时展示列表', async () => {
    const ctx = makeCtx({
      sessionManager: {
        list: vi.fn().mockResolvedValue([
          {
            id: 'sess-001',
            updatedAt: new Date().toISOString(),
            title: '测试会话',
            messageCount: 8,
            model: 'moonshot',
          },
        ]),
      } as never,
    });
    await cmdListSessions(ctx);
    expect(logs.some((l) => l.includes('最近会话'))).toBe(true);
    expect(logs.some((l) => l.includes('sess-001'))).toBe(true);
  });

  it('当前 sessionId 匹配时显示 ▸ 标记', async () => {
    const ctx = makeCtx({
      sessionId: 'curr-sess',
      sessionManager: {
        list: vi.fn().mockResolvedValue([
          {
            id: 'curr-sess',
            updatedAt: new Date().toISOString(),
            title: '当前会话',
            messageCount: 3,
            model: 'gpt-4',
          },
        ]),
      } as never,
    });
    await cmdListSessions(ctx);
    expect(logs.some((l) => l.includes('▸'))).toBe(true);
  });
});
