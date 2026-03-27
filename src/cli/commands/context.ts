/**
 * CommandContext — REPL 命令处理器的共享上下文
 *
 * 所有斜杠命令处理函数通过此接口访问 REPL 的状态，
 * 避免将命令逻辑直接耦合在 REPL 类内部。
 */

import type { AgentLoop } from '../../core/agent-loop.js';
import type { ContextManager } from '../../core/context-manager.js';
import type { SessionManager } from '../../core/session.js';
import type { MCPClientManager } from '../../mcp/client.js';
import type { Compactor } from '../../core/compactor.js';
import type { EditTracker } from '../../core/edit-tracker.js';
import type { MemoryManager } from '../../core/memory.js';
import type { ConversationManager } from '../../core/conversation.js';
import type { InitWizard } from '../../core/init-wizard.js';
import type { CostTracker } from '../../core/cost-tracker.js';
import type { BackgroundTaskManager } from '../../core/background-tasks.js';
import type { CodeIndexer } from '../../core/code-indexer.js';

export interface CommandContext {
  // Agent
  agentLoop: AgentLoop;
  setAgentLoop: (loop: AgentLoop) => void;

  // 当前模型名（可变）
  model: string | undefined;
  setModel: (model: string) => void;

  // 会话标识
  sessionId: string | undefined;
  setSessionId: (id: string) => void;

  // 命名对话名称
  conversationName: string | undefined;
  setConversationName: (name: string) => void;

  // 核心管理器
  contextManager: ContextManager | undefined;
  sessionManager: SessionManager | undefined;
  mcpManager: MCPClientManager | undefined;
  compactor: Compactor | undefined;
  editTracker: EditTracker | undefined;
  memoryManager: MemoryManager | undefined;
  conversationManager: ConversationManager | undefined;
  initWizard: InitWizard | undefined;
  costTracker: CostTracker | undefined;
  backgroundTaskManager: BackgroundTaskManager | undefined;
  codeIndexer: CodeIndexer | undefined;

  // 回调
  onClear: () => void;
  onModelSwitch: ((model: string) => Promise<AgentLoop | null>) | undefined;
  onProviderSwitch: ((name: string) => Promise<{ agentLoop: AgentLoop; model: string } | null>) | undefined;
  /**
   * 重建 System Prompt 的回调。
   * 可选传入当前分支的专属记忆，使 System Prompt 反映分支状态。
   */
  onRebuildSystemPrompt: ((branchMemory?: string) => Promise<string>) | undefined;

  // 分支记忆（当前所在分支的专属记忆内容）
  currentBranchMemory: string;
  setCurrentBranchMemory: (memory: string) => void;
  /** 当前分支名（用于向 BranchManager 写入分支记忆） */
  currentBranch: string;
  /** 向当前分支追加记忆的快捷方法（由 REPL 注入） */
  appendBranchMemory: ((content: string) => Promise<void>) | undefined;
}
