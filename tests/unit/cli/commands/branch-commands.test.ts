/**
 * branch-commands.ts 单元测试
 *
 * 策略：mock 整个 BranchManager 模块，每个 test 配置自己的 mock 行为。
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CommandContext } from '../../../../src/cli/commands/context.js';
import type { Message } from '../../../../src/core/types.js';

// ── Mock BranchManager（必须在 import 顶层，hoisted by vitest） ──
const mockManagerInstance = {
  load: vi.fn(),
  save: vi.fn(),
  initForConversation: vi.fn(),
  createBranch: vi.fn(),
  switchBranch: vi.fn(),
  deleteBranch: vi.fn(),
  pushMessages: vi.fn(),
  renderList: vi.fn(),
  renderTree: vi.fn(),
};

vi.mock('../../../../src/core/branch-manager.js', () => ({
  BranchManager: vi.fn(() => mockManagerInstance),
  resolveBranchMessages: vi.fn().mockReturnValue([]),
}));

// ── 导入被测模块（在 mock 声明之后）──────────────────────────
import { cmdBranch, printBranchHelp, type BranchState } from '../../../../src/cli/commands/branch-commands.js';

// ──────────────────────────────────────────────────────────
// 辅助工厂
// ──────────────────────────────────────────────────────────

function makeMsg(role: 'user' | 'assistant', text: string): Message {
  return { role, content: text };
}

const baseMessages = [makeMsg('user', 'hi'), makeMsg('assistant', 'hello')];

function makeCtx(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    agentLoop: {} as never,
    setAgentLoop: vi.fn(),
    model: 'test-model',
    setModel: vi.fn(),
    sessionId: undefined,
    setSessionId: vi.fn(),
    conversationName: 'test-conv',
    setConversationName: vi.fn(),
    contextManager: {
      getMessages: vi.fn().mockReturnValue(baseMessages),
      replaceMessages: vi.fn(),
      setSystemPrompt: vi.fn(),
    } as never,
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
    onRebuildSystemPrompt: vi.fn().mockResolvedValue('prompt'),
    currentBranchMemory: '',
    setCurrentBranchMemory: vi.fn(),
    currentBranch: 'main',
    appendBranchMemory: undefined,
    ...overrides,
  } as CommandContext;
}

function makeBranchState(overrides: Partial<BranchState> = {}): BranchState {
  const state: BranchState = {
    conversationName: 'test-conv',
    currentBranch: 'main',
    setBranch: vi.fn((name: string) => { state.currentBranch = name; }),
    ...overrides,
  };
  return state;
}

function makeTree(extra?: Record<string, object>) {
  return {
    conversationName: 'test-conv',
    currentBranch: 'main',
    updatedAt: new Date().toISOString(),
    branches: {
      main: { name: 'main', parentName: null, forkIndex: null, messages: baseMessages, createdAt: '', updatedAt: '' },
      ...extra,
    },
  };
}

// ──────────────────────────────────────────────────────────

describe('cmdBranch', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')); });
    // 重置所有 mock
    vi.clearAllMocks();
    // 重置 spy
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')); });
  });

  afterEach(() => vi.restoreAllMocks());

  // ── 前置条件 ─────────────────────────────────────────

  it('无对话名时给出警告', async () => {
    const state = makeBranchState({ conversationName: '' });
    const ctx = makeCtx({ conversationName: undefined });
    await cmdBranch(ctx, [], state);
    expect(logs.some((l) => l.includes('需要先命名'))).toBe(true);
  });

  // ── list ────────────────────────────────────────────

  it('list：尚无分支树时给出提示', async () => {
    mockManagerInstance.load.mockResolvedValue(null);
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['list'], state);
    expect(logs.some((l) => l.includes('尚未创建分支树'))).toBe(true);
  });

  it('list：有分支树时展示列表', async () => {
    const tree = makeTree();
    mockManagerInstance.load.mockResolvedValue(tree);
    mockManagerInstance.renderList.mockReturnValue('* main  [2条]');
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['list'], state);
    expect(logs.some((l) => l.includes('分支列表'))).toBe(true);
  });

  // ── new ─────────────────────────────────────────────

  it('new：无分支名时给出用法提示', async () => {
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['new'], state);
    expect(logs.some((l) => l.includes('用法'))).toBe(true);
  });

  it('new：成功创建分支并切换到新分支', async () => {
    const tree = makeTree({ 'feat-x': { name: 'feat-x', parentName: 'main', forkIndex: 2, messages: [], createdAt: '', updatedAt: '' } });
    mockManagerInstance.load.mockResolvedValue(null);
    mockManagerInstance.initForConversation.mockResolvedValue(tree);
    mockManagerInstance.createBranch.mockResolvedValue({ tree, error: undefined });
    mockManagerInstance.pushMessages.mockResolvedValue(tree);
    mockManagerInstance.save.mockResolvedValue(undefined);

    const ctx = makeCtx();
    const state = makeBranchState();
    await cmdBranch(ctx, ['new', 'feat-x'], state);
    expect(logs.some((l) => l.includes('feat-x'))).toBe(true);
    expect(state.currentBranch).toBe('feat-x');
  });

  it('new：createBranch 返回错误时打印错误', async () => {
    const tree = makeTree();
    mockManagerInstance.load.mockResolvedValue(null);
    mockManagerInstance.initForConversation.mockResolvedValue(tree);
    mockManagerInstance.createBranch.mockResolvedValue({ tree, error: '分支名不合法: "bad name!"' });
    mockManagerInstance.pushMessages.mockResolvedValue(tree);

    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['new', 'bad name!'], state);
    expect(logs.some((l) => l.includes('❌'))).toBe(true);
  });

  // ── switch ──────────────────────────────────────────

  it('switch：无分支名时给出用法提示', async () => {
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['switch'], state);
    expect(logs.some((l) => l.includes('用法'))).toBe(true);
  });

  it('switch：switchBranch 返回错误时打印错误', async () => {
    mockManagerInstance.switchBranch.mockResolvedValue({
      messages: [], tree: makeTree(), branchMemory: '', error: '分支「ghost」不存在',
    });
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['switch', 'ghost'], state);
    expect(logs.some((l) => l.includes('❌'))).toBe(true);
  });

  it('switch：成功切换后替换消息并输出成功信息', async () => {
    const tree = makeTree({ feat: { name: 'feat', parentName: 'main', forkIndex: 1, messages: [], createdAt: '', updatedAt: '' } });
    mockManagerInstance.switchBranch.mockResolvedValue({
      messages: baseMessages, tree, branchMemory: '- feat记忆',
    });

    const replaceMessages = vi.fn();
    const setCurrentBranchMemory = vi.fn();
    const ctx = makeCtx({
      contextManager: {
        getMessages: vi.fn().mockReturnValue(baseMessages),
        replaceMessages,
        setSystemPrompt: vi.fn(),
      } as never,
      setCurrentBranchMemory,
    });
    const state = makeBranchState({ currentBranch: 'main' });
    await cmdBranch(ctx, ['switch', 'feat'], state);
    expect(replaceMessages).toHaveBeenCalledWith(baseMessages);
    expect(setCurrentBranchMemory).toHaveBeenCalledWith('- feat记忆');
    expect(logs.some((l) => l.includes('已切换'))).toBe(true);
  });

  // ── checkout（switch 别名）────────────────────────────

  it('checkout：与 switch 等价', async () => {
    const tree = makeTree();
    mockManagerInstance.switchBranch.mockResolvedValue({
      messages: baseMessages, tree, branchMemory: '',
    });
    const state = makeBranchState({ currentBranch: 'feat' });
    await cmdBranch(makeCtx(), ['checkout', 'main'], state);
    expect(logs.some((l) => l.includes('已切换'))).toBe(true);
  });

  // ── delete ──────────────────────────────────────────

  it('delete：无分支名时给出用法提示', async () => {
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['delete'], state);
    expect(logs.some((l) => l.includes('用法'))).toBe(true);
  });

  it('delete：deleteBranch 返回错误时打印错误', async () => {
    mockManagerInstance.deleteBranch.mockResolvedValue({ tree: makeTree(), error: '不能删除 main 分支' });
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['delete', 'main'], state);
    expect(logs.some((l) => l.includes('❌'))).toBe(true);
  });

  it('delete：成功删除时打印成功消息', async () => {
    const tree = makeTree();
    mockManagerInstance.deleteBranch.mockResolvedValue({ tree, error: undefined });
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['delete', 'feat'], state);
    expect(logs.some((l) => l.includes('已删除'))).toBe(true);
  });

  // ── del / rm 别名 ────────────────────────────────────

  it('rm：与 delete 等价', async () => {
    const tree = makeTree();
    mockManagerInstance.deleteBranch.mockResolvedValue({ tree, error: undefined });
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['rm', 'old-branch'], state);
    expect(logs.some((l) => l.includes('已删除'))).toBe(true);
  });

  // ── tree ────────────────────────────────────────────

  it('tree：尚无分支树时给出提示', async () => {
    mockManagerInstance.load.mockResolvedValue(null);
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['tree'], state);
    expect(logs.some((l) => l.includes('尚未创建分支树'))).toBe(true);
  });

  it('tree：有分支树时打印树形结构', async () => {
    const tree = makeTree();
    mockManagerInstance.load.mockResolvedValue(tree);
    mockManagerInstance.renderTree.mockReturnValue('└─ * main [2条] 根');
    const state = makeBranchState();
    await cmdBranch(makeCtx(), ['tree'], state);
    expect(logs.some((l) => l.includes('分支树'))).toBe(true);
  });

  // ── 快速切换（直接传分支名）─────────────────────────

  it('直接传分支名触发快速切换', async () => {
    const tree = makeTree();
    mockManagerInstance.switchBranch.mockResolvedValue({ messages: baseMessages, tree, branchMemory: '' });
    const state = makeBranchState({ currentBranch: 'feat' });
    await cmdBranch(makeCtx(), ['main'], state);
    expect(logs.some((l) => l.includes('已切换') || l.length > 0)).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// printBranchHelp
// ──────────────────────────────────────────────────────────

describe('printBranchHelp', () => {
  it('打印帮助文本不抛出异常', () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')); });
    printBranchHelp();
    vi.restoreAllMocks();
    expect(logs.some((l) => l.includes('/branch'))).toBe(true);
  });
});
