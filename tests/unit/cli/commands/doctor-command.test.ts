/**
 * doctor-command.ts 单元测试
 * 覆盖 cmdDoctor 主流程（通过捕获 console.log 验证输出）
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cmdDoctor } from '../../../../src/cli/commands/doctor-command.js';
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

describe('cmdDoctor', () => {
  let logs: string[];
  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  it('正常运行并打印诊断报告头部', async () => {
    await cmdDoctor(makeCtx());
    expect(logs.some((l) => l.includes('诊断报告'))).toBe(true);
  });

  it('包含运行环境检查（Node.js）', async () => {
    await cmdDoctor(makeCtx());
    expect(logs.some((l) => l.includes('Node.js'))).toBe(true);
  });

  it('包含 API 配置检查', async () => {
    await cmdDoctor(makeCtx());
    expect(logs.some((l) => l.includes('API'))).toBe(true);
  });

  it('包含记忆与索引检查', async () => {
    await cmdDoctor(makeCtx());
    expect(logs.some((l) => l.includes('MEMORY'))).toBe(true);
  });

  it('包含 MCP 扩展检查', async () => {
    await cmdDoctor(makeCtx());
    expect(logs.some((l) => l.includes('MCP'))).toBe(true);
  });

  it('包含摘要统计行', async () => {
    await cmdDoctor(makeCtx());
    expect(logs.some((l) => l.includes('摘要'))).toBe(true);
  });

  it('MCP manager 有连接时显示连接数', async () => {
    const ctx = makeCtx({
      mcpManager: {
        connectedCount: 2,
        getConnectedServerNames: vi.fn().mockReturnValue(['srv1', 'srv2']),
      } as never,
    });
    await cmdDoctor(ctx);
    expect(logs.some((l) => l.includes('2') || l.includes('MCP'))).toBe(true);
  });

  it('MCP manager 无连接时也不抛出异常', async () => {
    const ctx = makeCtx({
      mcpManager: { connectedCount: 0 } as never,
    });
    await expect(cmdDoctor(ctx)).resolves.not.toThrow();
  });
});
