/**
 * context-commands.ts 单元测试
 *
 * 覆盖 cmdCompact / cmdMemory / cmdUndo / cmdMCP / cmdStatus / cmdCost / cmdTasks / cmdIndex
 * 使用 vi.spyOn(console, 'log') 捕获输出，避免真实 I/O
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  cmdCompact,
  cmdMemory,
  cmdUndo,
  cmdMCP,
  cmdStatus,
  cmdCost,
  cmdTasks,
  cmdIndex,
} from '../../../../src/cli/commands/context-commands.js';
import type { CommandContext } from '../../../../src/cli/commands/context.js';

// ── Mock 辅助 ─────────────────────────────────────────────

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
// cmdCompact
// ──────────────────────────────────────────────────────────

describe('cmdCompact', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('compactor 未初始化时给出提示', async () => {
    await cmdCompact(makeCtx());
    expect(logs.some((l) => l.includes('压缩功能未初始化'))).toBe(true);
  });

  it('压缩成功时打印节省比例', async () => {
    const mockCompactor = {
      compact: vi.fn().mockResolvedValue({
        summaryMessage: { role: 'assistant', content: 'summary' },
        keptMessages: [],
        removedCount: 10,
        beforeTokens: 1000,
        afterTokens: 200,
      }),
    };
    const mockCtx = vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]);
    const ctx = makeCtx({
      compactor: mockCompactor as never,
      contextManager: {
        getMessages: mockCtx,
        getSystemPrompt: vi.fn().mockReturnValue(''),
        replaceMessages: vi.fn(),
      } as never,
    });

    await cmdCompact(ctx);
    expect(logs.some((l) => l.includes('压缩完成'))).toBe(true);
    expect(logs.some((l) => l.includes('80%'))).toBe(true);
  });

  it('对话过短时给出提示', async () => {
    const ctx = makeCtx({
      compactor: { compact: vi.fn().mockResolvedValue(null) } as never,
      contextManager: {
        getMessages: vi.fn().mockReturnValue([]),
        getSystemPrompt: vi.fn().mockReturnValue(''),
        replaceMessages: vi.fn(),
      } as never,
    });
    await cmdCompact(ctx);
    expect(logs.some((l) => l.includes('过短'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdMemory
// ──────────────────────────────────────────────────────────

describe('cmdMemory', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('memoryManager 未初始化时给出提示', async () => {
    await cmdMemory(makeCtx(), []);
    expect(logs.some((l) => l.includes('记忆管理未初始化'))).toBe(true);
  });

  it('无子命令时展示记忆内容', async () => {
    const ctx = makeCtx({
      memoryManager: {
        loadMemory: vi.fn().mockResolvedValue('- 测试记忆'),
        checkMemorySize: vi.fn().mockResolvedValue({ sizeBytes: 100, status: 'ok', filePath: '/tmp/m.md' }),
        getProjectMemoryPath: vi.fn().mockReturnValue('/tmp/project.md'),
        getGlobalMemoryPath: vi.fn().mockReturnValue('/tmp/global.md'),
      } as never,
    });
    await cmdMemory(ctx, []);
    expect(logs.some((l) => l.includes('当前记忆'))).toBe(true);
  });

  it('/memory add 在非分支上下文中写入项目记忆', async () => {
    const appendToProjectMemory = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      memoryManager: {
        appendToProjectMemory,
        checkMemorySize: vi.fn().mockResolvedValue({ sizeBytes: 100, status: 'ok', filePath: '/tmp/m.md' }),
      } as never,
      appendBranchMemory: undefined,
    });
    await cmdMemory(ctx, ['add', '测试内容']);
    expect(appendToProjectMemory).toHaveBeenCalledWith('- 测试内容');
    expect(logs.some((l) => l.includes('项目记忆'))).toBe(true);
  });

  it('/memory add 在分支上下文中写入分支记忆', async () => {
    const appendBranchMemory = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      memoryManager: {
        appendToProjectMemory: vi.fn(),
        checkMemorySize: vi.fn().mockResolvedValue({ sizeBytes: 100, status: 'ok' }),
      } as never,
      appendBranchMemory,
      currentBranch: 'feat/test',
    });
    await cmdMemory(ctx, ['add', '分支内容']);
    expect(appendBranchMemory).toHaveBeenCalledWith('- 分支内容');
    expect(logs.some((l) => l.includes('feat/test'))).toBe(true);
  });

  it('/memory add 不带内容时给出用法提示', async () => {
    const ctx = makeCtx({
      memoryManager: { appendToProjectMemory: vi.fn() } as never,
    });
    await cmdMemory(ctx, ['add']);
    expect(logs.some((l) => l.includes('用法'))).toBe(true);
  });

  it('/memory shared add 强制写项目记忆', async () => {
    const appendToProjectMemory = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      memoryManager: {
        appendToProjectMemory,
        checkMemorySize: vi.fn().mockResolvedValue({ sizeBytes: 100, status: 'ok' }),
      } as never,
    });
    await cmdMemory(ctx, ['shared', 'add', '跨分支内容']);
    expect(appendToProjectMemory).toHaveBeenCalledWith('- 跨分支内容');
    expect(logs.some((l) => l.includes('跨分支生效'))).toBe(true);
  });

  it('/memory global add 写全局记忆', async () => {
    const appendToGlobalMemory = vi.fn().mockResolvedValue(undefined);
    const ctx = makeCtx({
      memoryManager: {
        appendToGlobalMemory,
        checkMemorySize: vi.fn().mockResolvedValue({ sizeBytes: 100, status: 'ok' }),
      } as never,
    });
    await cmdMemory(ctx, ['global', 'add', '全局内容']);
    expect(appendToGlobalMemory).toHaveBeenCalledWith('- 全局内容');
    expect(logs.some((l) => l.includes('全局记忆'))).toBe(true);
  });

  it('/memory edit 展示文件路径', async () => {
    const ctx = makeCtx({
      memoryManager: {
        getProjectMemoryPath: vi.fn().mockReturnValue('/proj/MEMORY.md'),
        getGlobalMemoryPath: vi.fn().mockReturnValue('/global/MEMORY.md'),
      } as never,
    });
    await cmdMemory(ctx, ['edit']);
    expect(logs.some((l) => l.includes('/proj/MEMORY.md'))).toBe(true);
    expect(logs.some((l) => l.includes('/global/MEMORY.md'))).toBe(true);
  });

  it('/memory reload 重建 System Prompt', async () => {
    const onRebuildSystemPrompt = vi.fn().mockResolvedValue('new-prompt');
    const setSystemPrompt = vi.fn();
    const ctx = makeCtx({
      memoryManager: {} as never,
      onRebuildSystemPrompt,
      contextManager: { setSystemPrompt, getMessages: vi.fn().mockReturnValue([]) } as never,
    });
    await cmdMemory(ctx, ['reload']);
    expect(onRebuildSystemPrompt).toHaveBeenCalled();
    expect(setSystemPrompt).toHaveBeenCalledWith('new-prompt');
    expect(logs.some((l) => l.includes('重新加载'))).toBe(true);
  });

  it('/memory 未知子命令打印错误', async () => {
    const ctx = makeCtx({
      memoryManager: {} as never,
    });
    await cmdMemory(ctx, ['unknown']);
    expect(logs.some((l) => l.includes('未知子命令'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdUndo
// ──────────────────────────────────────────────────────────

describe('cmdUndo', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('editTracker 未初始化时给出提示', async () => {
    await cmdUndo(makeCtx(), []);
    expect(logs.some((l) => l.includes('编辑追踪未初始化'))).toBe(true);
  });

  it('没有可撤销操作时给出提示', async () => {
    const ctx = makeCtx({
      editTracker: { count: 0, undoLast: vi.fn() } as never,
    });
    await cmdUndo(ctx, []);
    expect(logs.some((l) => l.includes('没有可撤销'))).toBe(true);
  });

  it('undoLast 成功时打印成功消息', async () => {
    const ctx = makeCtx({
      editTracker: {
        count: 1,
        undoLast: vi.fn().mockResolvedValue({
          filePath: '/tmp/test.ts',
          previousContent: 'old',
          operation: 'write',
        }),
      } as never,
    });
    await cmdUndo(ctx, []);
    expect(logs.some((l) => l.includes('已撤销'))).toBe(true);
  });

  it('按文件路径撤销成功', async () => {
    const ctx = makeCtx({
      editTracker: {
        count: 1,
        undoFile: vi.fn().mockResolvedValue({
          filePath: '/tmp/test.ts',
          previousContent: null,
          operation: 'delete',
        }),
      } as never,
    });
    await cmdUndo(ctx, ['test.ts']);
    expect(logs.some((l) => l.includes('已撤销'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdMCP
// ──────────────────────────────────────────────────────────

describe('cmdMCP', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('没有连接 MCP 时给出提示', () => {
    const ctx = makeCtx({
      mcpManager: { connectedCount: 0 } as never,
    });
    cmdMCP(ctx);
    expect(logs.some((l) => l.includes('没有已连接的 MCP Server'))).toBe(true);
  });

  it('有 MCP Server 时展示工具列表', () => {
    const ctx = makeCtx({
      mcpManager: {
        connectedCount: 1,
        getConnectedServerNames: vi.fn().mockReturnValue(['test-server']),
        getAllTools: vi.fn().mockReturnValue([
          { name: 'mcp__test-server__tool_a', description: '工具描述' },
        ]),
      } as never,
    });
    cmdMCP(ctx);
    expect(logs.some((l) => l.includes('test-server'))).toBe(true);
    expect(logs.some((l) => l.includes('tool_a'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdStatus
// ──────────────────────────────────────────────────────────

describe('cmdStatus', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('打印基础环境信息', () => {
    cmdStatus(makeCtx());
    expect(logs.some((l) => l.includes('当前状态'))).toBe(true);
    expect(logs.some((l) => l.includes('Node.js'))).toBe(true);
  });

  it('contextManager 存在时打印 Token 使用量', () => {
    const ctx = makeCtx({
      contextManager: {
        getContextStatus: vi.fn().mockReturnValue({
          messageCount: 5,
          estimatedTokens: 2000,
          maxTokens: 100000,
          usagePercent: 2,
          strategy: 'estimate',
        }),
      } as never,
    });
    cmdStatus(ctx);
    expect(logs.some((l) => l.includes('Token'))).toBe(true);
    expect(logs.some((l) => l.includes('2000'))).toBe(true);
  });

  it('editTracker 有操作时打印可撤销数量', () => {
    const ctx = makeCtx({
      editTracker: { count: 3 } as never,
    });
    cmdStatus(ctx);
    expect(logs.some((l) => l.includes('3'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdCost
// ──────────────────────────────────────────────────────────

describe('cmdCost', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('costTracker 未初始化时给出提示', () => {
    cmdCost(makeCtx());
    expect(logs.some((l) => l.includes('成本追踪未初始化'))).toBe(true);
  });

  it('无 API 调用时给出提示', () => {
    const ctx = makeCtx({
      costTracker: {
        getSessionStats: vi.fn().mockReturnValue({ totalCalls: 0 }),
      } as never,
    });
    cmdCost(ctx);
    expect(logs.some((l) => l.includes('暂无 API 调用记录'))).toBe(true);
  });

  it('有调用记录时打印统计', () => {
    const ctx = makeCtx({
      costTracker: {
        getSessionStats: vi.fn().mockReturnValue({
          totalCalls: 3,
          totalPromptTokens: 5000,
          totalCompletionTokens: 1000,
          totalTokens: 6000,
          estimatedCost: 0.006,
        }),
        getRecords: vi.fn().mockReturnValue([]),
      } as never,
    });
    cmdCost(ctx);
    expect(logs.some((l) => l.includes('Token 消耗'))).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────
// cmdTasks
// ──────────────────────────────────────────────────────────

describe('cmdTasks', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('backgroundTaskManager 未初始化时给出提示', () => {
    cmdTasks(makeCtx(), []);
    expect(logs.some((l) => l.includes('后台任务管理未初始化'))).toBe(true);
  });

  it('无任务时给出提示', () => {
    const ctx = makeCtx({
      backgroundTaskManager: { getAll: vi.fn().mockReturnValue([]) } as never,
    });
    cmdTasks(ctx, []);
    expect(logs.some((l) => l.includes('暂无后台任务'))).toBe(true);
  });

  it('cancel 成功', () => {
    const cancel = vi.fn().mockReturnValue(true);
    const ctx = makeCtx({
      backgroundTaskManager: { cancel } as never,
    });
    cmdTasks(ctx, ['cancel', '42']);
    expect(cancel).toHaveBeenCalledWith(42);
    expect(logs.some((l) => l.includes('已取消'))).toBe(true);
  });

  it('cancel 非数字 ID 给出错误', () => {
    const ctx = makeCtx({
      backgroundTaskManager: { cancel: vi.fn() } as never,
    });
    cmdTasks(ctx, ['cancel', 'abc']);
    expect(logs.some((l) => l.includes('无效的任务 ID'))).toBe(true);
  });

  it('clear 已完成任务', () => {
    const clearFinished = vi.fn().mockReturnValue(2);
    const ctx = makeCtx({
      backgroundTaskManager: { clearFinished } as never,
    });
    cmdTasks(ctx, ['clear']);
    expect(clearFinished).toHaveBeenCalled();
    expect(logs.some((l) => l.includes('已清除 2'))).toBe(true);
  });

  it('列出所有任务', () => {
    const ctx = makeCtx({
      backgroundTaskManager: {
        getAll: vi.fn().mockReturnValue([
          { id: 1, command: 'npm test', cwd: '/tmp', status: 'running', startedAt: new Date(), completedAt: undefined },
        ]),
      } as never,
    });
    // 只要不抛出异常即可
    expect(() => cmdTasks(ctx, [])).not.toThrow();
  });
});

// ──────────────────────────────────────────────────────────
// cmdIndex
// ──────────────────────────────────────────────────────────

describe('cmdIndex', () => {
  let logs: string[];
  beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((...args) => { logs.push(args.join(' ')); }); });
  afterEach(() => vi.restoreAllMocks());

  it('codeIndexer 未初始化时给出提示', async () => {
    await cmdIndex(makeCtx());
    expect(logs.some((l) => l.includes('代码索引器未初始化'))).toBe(true);
  });

  it('索引成功时打印统计', async () => {
    const ctx = makeCtx({
      codeIndexer: {
        buildIndex: vi.fn().mockResolvedValue({
          totalFiles: 10,
          totalSymbols: 50,
          updatedAt: new Date().toISOString(),
          files: [],
        }),
      } as never,
    });
    await cmdIndex(ctx);
    expect(logs.some((l) => l.includes('索引完成'))).toBe(true);
    expect(logs.some((l) => l.includes('10'))).toBe(true);
    expect(logs.some((l) => l.includes('50'))).toBe(true);
  });

  it('索引后如果有 onRebuildSystemPrompt 则刷新 System Prompt', async () => {
    const onRebuildSystemPrompt = vi.fn().mockResolvedValue('new-prompt');
    const setSystemPrompt = vi.fn();
    const ctx = makeCtx({
      codeIndexer: {
        buildIndex: vi.fn().mockResolvedValue({
          totalFiles: 5, totalSymbols: 20,
          updatedAt: new Date().toISOString(), files: [],
        }),
      } as never,
      onRebuildSystemPrompt,
      contextManager: { setSystemPrompt } as never,
    });
    await cmdIndex(ctx);
    expect(onRebuildSystemPrompt).toHaveBeenCalled();
    expect(setSystemPrompt).toHaveBeenCalledWith('new-prompt');
  });
});
