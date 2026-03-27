/**
 * provider-commands.ts 单元测试
 * 覆盖 cmdProvider / cmdModel / cmdExport / cmdImport
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  cmdProvider,
  cmdModel,
  cmdExport,
  cmdImport,
} from '../../../../src/cli/commands/provider-commands.js';
import type { CommandContext } from '../../../../src/cli/commands/context.js';

// ── Mock 配置模块 ──────────────────────────────────────────
vi.mock('../../../../src/core/config.js', () => ({
  listAvailableProviders: vi.fn(() => [
    { name: 'kimi', model: 'moonshot-v1-128k', baseURL: 'https://api.moonshot.cn/v1' },
    { name: 'deepseek', model: 'deepseek-chat', baseURL: 'https://api.deepseek.com/v1' },
  ]),
  loadPersistedConfig: vi.fn(() => ({ provider: 'kimi' })),
  savePersistedConfig: vi.fn(),
}));

function makeCtx(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    agentLoop: {} as never,
    setAgentLoop: vi.fn(),
    model: 'moonshot-v1-128k',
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
// cmdProvider
// ──────────────────────────────────────────────────────────

describe('cmdProvider', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('无参数时列出所有 Provider', async () => {
    await cmdProvider(makeCtx(), []);
    expect(logs.some((l) => l.includes('kimi'))).toBe(true);
    expect(logs.some((l) => l.includes('deepseek'))).toBe(true);
    expect(logs.some((l) => l.includes('当前'))).toBe(true);
  });

  it('未知 Provider 给出错误', async () => {
    await cmdProvider(makeCtx(), ['unknown-provider']);
    expect(logs.some((l) => l.includes('未知 Provider'))).toBe(true);
  });

  it('onProviderSwitch 未初始化时给出提示', async () => {
    await cmdProvider(makeCtx({ onProviderSwitch: undefined }), ['deepseek']);
    expect(logs.some((l) => l.includes('切换未初始化'))).toBe(true);
  });

  it('切换成功时更新 AgentLoop 和 Model', async () => {
    const setAgentLoop = vi.fn();
    const setModel = vi.fn();
    const newLoop = { run: vi.fn() };
    const onProviderSwitch = vi.fn().mockResolvedValue({ agentLoop: newLoop, model: 'deepseek-chat' });
    const ctx = makeCtx({ setAgentLoop, setModel, onProviderSwitch });
    await cmdProvider(ctx, ['deepseek']);
    expect(setAgentLoop).toHaveBeenCalledWith(newLoop);
    expect(setModel).toHaveBeenCalledWith('deepseek-chat');
    expect(logs.some((l) => l.includes('已切换到'))).toBe(true);
  });

  it('切换返回 null 时给出错误提示', async () => {
    const ctx = makeCtx({
      onProviderSwitch: vi.fn().mockResolvedValue(null),
    });
    await cmdProvider(ctx, ['deepseek']);
    expect(logs.some((l) => l.includes('切换失败'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdModel
// ──────────────────────────────────────────────────────────

describe('cmdModel', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('无参数时展示当前模型', async () => {
    await cmdModel(makeCtx({ model: 'current-model' }), []);
    expect(logs.some((l) => l.includes('current-model'))).toBe(true);
  });

  it('onModelSwitch 未初始化时给出提示', async () => {
    await cmdModel(makeCtx({ onModelSwitch: undefined }), ['gpt-4o']);
    expect(logs.some((l) => l.includes('未初始化'))).toBe(true);
  });

  it('切换成功时更新 AgentLoop 和 Model', async () => {
    const setAgentLoop = vi.fn();
    const setModel = vi.fn();
    const newLoop = { run: vi.fn() };
    const ctx = makeCtx({
      setAgentLoop,
      setModel,
      onModelSwitch: vi.fn().mockResolvedValue(newLoop),
    });
    await cmdModel(ctx, ['gpt-4o']);
    expect(setAgentLoop).toHaveBeenCalledWith(newLoop);
    expect(setModel).toHaveBeenCalledWith('gpt-4o');
    expect(logs.some((l) => l.includes('gpt-4o'))).toBe(true);
  });

  it('切换返回 null 时给出错误', async () => {
    const ctx = makeCtx({
      onModelSwitch: vi.fn().mockResolvedValue(null),
    });
    await cmdModel(ctx, ['bad-model']);
    expect(logs.some((l) => l.includes('切换失败'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdExport
// ──────────────────────────────────────────────────────────

describe('cmdExport', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('contextManager 未初始化时给出提示', async () => {
    await cmdExport(makeCtx(), []);
    expect(logs.some((l) => l.includes('上下文管理器未初始化'))).toBe(true);
  });

  it('无消息时给出提示', async () => {
    const ctx = makeCtx({
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdExport(ctx, []);
    expect(logs.some((l) => l.includes('没有对话内容'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdImport
// ──────────────────────────────────────────────────────────

describe('cmdImport', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('contextManager 未初始化时给出提示', async () => {
    await cmdImport(makeCtx(), ['file.md']);
    expect(logs.some((l) => l.includes('上下文管理器未初始化'))).toBe(true);
  });

  it('无文件名时给出用法提示', async () => {
    const ctx = makeCtx({
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdImport(ctx, []);
    expect(logs.some((l) => l.includes('用法'))).toBe(true);
  });

  it('文件不存在时给出错误', async () => {
    const ctx = makeCtx({
      contextManager: { getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdImport(ctx, ['/nonexistent/path/file.md']);
    expect(logs.some((l) => l.includes('无法读取'))).toBe(true);
  });
});
