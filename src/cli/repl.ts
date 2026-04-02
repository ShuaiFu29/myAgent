/**
 * REPL 交互循环
 *
 * 提供终端中的 readline 交互界面，处理用户输入并调用 Agent Loop。
 * 支持流式输出、Markdown 渲染、Spinner 等终端 UI 增强。
 *
 * 大型子功能已拆分到独立模块：
 * - AgentCallbacks 渲染 → ./terminal-callbacks.ts
 * - /help TUI         → ./help.ts
 * - /plan 辅助工具    → ./commands/plan-command.ts
 */

import * as readline from 'node:readline';
import chalk from 'chalk';
import type { AgentLoop } from '../core/agent-loop.js';
import type { ContextManager } from '../core/context-manager.js';
import { SessionManager } from '../core/session.js';
import { CostTracker } from '../core/cost-tracker.js';
import { BackgroundTaskManager } from '../core/background-tasks.js';
import { CodeIndexer } from '../core/code-indexer.js';
import type { MCPClientManager } from '../mcp/client.js';
import type { Compactor } from '../core/compactor.js';
import type { EditTracker } from '../core/edit-tracker.js';
import type { MemoryManager } from '../core/memory.js';
import type { ConversationManager } from '../core/conversation.js';
import { BranchManager } from '../core/branch-manager.js';
import type { InitWizard } from '../core/init-wizard.js';
import { createCompleter } from './completer.js';
import { ContextRefParser, type ExpandedRef } from './context-refs.js';
import type { MessageContent } from '../core/types.js';
import { InputHistory } from './input-history.js';
import { MultilineInput } from './multiline-input.js';
import { SubCommandRegistry } from '../core/sub-commands.js';
import { formatTurnFooter, formatWelcomeBanner } from './renderer.js';
// 命令处理器模块（Phase 9 拆分）
import type { CommandContext } from './commands/index.js';
import {
  cmdSave,
  autoSaveSession,
  cmdSessions,
  cmdProvider,
  cmdModel,
  cmdExport,
  cmdImport,
  cmdCompact,
  cmdMemory,
  cmdUndo,
  cmdMCP,
  cmdStatus,
  cmdCost,
  cmdTasks,
  cmdIndex,
  cmdConversation,
  cmdInit,
  cmdDoctor,
} from './commands/index.js';
import { cmdBranch } from './commands/branch-commands.js';
import { MonitorCommand } from './commands/monitor-command.js';
import { AIBehaviorTracker } from '../core/ai-behavior-tracker.js';
// 拆分模块：帮助 TUI / 计划辅助 / 终端回调
import { printHelp } from './help.js';
// handlePlan 内部使用的 plan 辅助函数（直接从源模块导入，避免与 re-export 冲突）
import { buildPlanPrompt as _buildPlanPrompt, parsePlanSteps as _parsePlanSteps } from './commands/plan-command.js';
import type { PluginManager } from '../core/plugin-system.js';
import type { ModelRouter } from '../llm/model-router.js';
import type { AutoUpdater } from '../core/auto-updater.js';
import type { CircuitBreakerRegistry } from '../core/circuit-breaker.js';
import type { TokenAnalytics } from '../core/token-analytics.js';
import type { PerformanceProfiler } from '../core/performance-profiler.js';
import type { AuditLogger } from '../core/audit-logger.js';
import type { RateLimiter } from '../core/rate-limiter.js';
// 向后兼容 re-export（外部代码可能从 repl.ts 导入这些符号）
export { createTerminalCallbacks } from './terminal-callbacks.js';
export type { PlanStep } from './commands/plan-command.js';
export { buildPlanPrompt, parsePlanSteps } from './commands/plan-command.js';

/** 斜杠命令处理结果 */
type CommandResult = 'continue' | 'exit' | 'handled' | 'async_handled';

export interface REPLOptions {
  agentLoop: AgentLoop;
  /** 清空上下文的回调 */
  onClear: () => void;
  /** 上下文管理器（用于显示状态和保存会话） */
  contextManager?: ContextManager;
  /** 会话管理器 */
  sessionManager?: SessionManager;
  /** 当前会话 ID */
  sessionId?: string;
  /** 当前使用的模型名称 */
  model?: string;
  /** 运行时切换模型回调 */
  onModelSwitch?: (model: string) => Promise<AgentLoop | null>;
  /** Provider 切换回调（返回新的 agentLoop） */
  onProviderSwitch?: (providerName: string) => Promise<{ agentLoop: AgentLoop; model: string } | null>;
  /** MCP Client Manager（用于显示 MCP 状态） */
  mcpManager?: MCPClientManager;
  /** 上下文压缩器 */
  compactor?: Compactor;
  /** 编辑追踪器 */
  editTracker?: EditTracker;
  /** 记忆管理器 */
  memoryManager?: MemoryManager;
  /** 重建 System Prompt 的回调（用于 /memory reload 后刷新，可传入分支记忆） */
  onRebuildSystemPrompt?: (branchMemory?: string) => Promise<string>;
  /** 命名对话管理器 */
  conversationManager?: ConversationManager;
  /** 当前命名对话名称 */
  conversationName?: string;
  /** 初始化向导 */
  initWizard?: InitWizard;
  /** 成本追踪器 */
  costTracker?: CostTracker;
  /** 后台任务管理器 */
  backgroundTaskManager?: BackgroundTaskManager;
  /** 代码库索引器 */
  codeIndexer?: CodeIndexer;
  /** 启动上下文（用于欢迎页展示） */
  startupContext?: {
    provider: string;
    toolCount: number;
    mcpServerCount: number;
    hasMemory: boolean;
    indexedFiles?: number;
    indexedSymbols?: number;
    pluginCount?: number;
    modelRouterEnabled?: boolean;
  };
  /** 插件管理器 */
  pluginManager?: PluginManager;
  /** 智能模型路由器 */
  modelRouter?: ModelRouter;
  /** 自动更新器 */
  autoUpdater?: AutoUpdater;
  /** 断路器注册表 */
  circuitBreaker?: CircuitBreakerRegistry;
  /** Token 使用分析器 */
  tokenAnalytics?: TokenAnalytics;
  /** 性能 Profiler */
  performanceProfiler?: PerformanceProfiler;
  /** 审计日志 */
  auditLogger?: AuditLogger;
  /** 速率限制器 */
  rateLimiter?: RateLimiter;
  /**
   * REPL 就绪回调（start() 进入主循环后触发）。
   * 返回一个 queueMessage 函数，调用方可用它安全地向 REPL 推送后台通知，
   * 避免直接 console.log 打断 readline 并触发 prompt 重绘。
   */
  onReady?: (queueMessage: (msg: string) => void) => void;
}

export class REPL {
  /**
   * 已知命令名集合（不带斜杠）。
   * 当用户输入的第一个词精确匹配此集合时，自动补全斜杠前缀。
   * 注意：只收录"几乎不可能是自然语言"的词，避免误拦截对 AI 的正常提问。
   */
  private static readonly KNOWN_COMMANDS = new Set([
    // 基础
    'help', 'h', 'clear', 'cls', 'status', 'exit', 'quit',
    // 对话管理
    'conv', 'conversation', 'branch', 'export', 'import', 'compact', 'undo',
    // AI 能力
    'run', 'plan', 'memory', 'mem', 'model', 'provider', 'providers', 'index', 'mcp',
    // 系统
    'init', 'save', 'sessions', 'tasks', 'cost', 'doctor',
    // 扩展
    'plugin', 'plugins', 'route', 'update',
    // 分析 & 健壮性
    'tokens', 'circuit',
    // 性能 & 审计
    'perf', 'search', 'audit',
  ]);

  /**
   * 检测是否是遗漏斜杠的命令输入。
   * 仅当第一个词精确匹配已知命令名（大小写不敏感）时返回补全结果，
   * 否则返回 null（交给 AI 处理）。
   */
  static detectBareCommand(input: string): { slashInput: string } | null {
    const parts = input.trim().split(/\s+/);
    const firstWord = parts[0].toLowerCase();
    if (!REPL.KNOWN_COMMANDS.has(firstWord)) return null;
    // 补全斜杠，保留后面的参数原样
    const slashInput = '/' + firstWord + (parts.length > 1 ? ' ' + parts.slice(1).join(' ') : '');
    return { slashInput };
  }

  private rl!: readline.Interface;
  private agentLoop: AgentLoop;
  private onClear: () => void;
  private contextManager?: ContextManager;
  private sessionManager?: SessionManager;
  private sessionId?: string;
  private model?: string;
  private onModelSwitch?: (model: string) => Promise<AgentLoop | null>;
  private onProviderSwitch?: (providerName: string) => Promise<{ agentLoop: AgentLoop; model: string } | null>;
  private mcpManager?: MCPClientManager;
  private compactor?: Compactor;
  private editTracker?: EditTracker;
  private memoryManager?: MemoryManager;
  private onRebuildSystemPrompt?: (branchMemory?: string) => Promise<string>;
  private conversationManager?: ConversationManager;
  private conversationName?: string;
  private currentBranch: string = 'main';
  private branchManager: BranchManager = new BranchManager();
  /** 当前分支的专属记忆内容（随分支切换而替换） */
  private currentBranchMemory: string = '';
  private initWizard?: InitWizard;
  private costTracker?: CostTracker;
  private backgroundTaskManager?: BackgroundTaskManager;
  private codeIndexer?: CodeIndexer;
  private startupContext?: REPLOptions['startupContext'];
  private pluginManager?: PluginManager;
  private modelRouter?: ModelRouter;
  private autoUpdater?: AutoUpdater;
  private circuitBreaker?: CircuitBreakerRegistry;
  private tokenAnalytics?: TokenAnalytics;
  private performanceProfiler?: PerformanceProfiler;
  private auditLogger?: AuditLogger;
  private rateLimiter?: RateLimiter;
  private contextRefParser: ContextRefParser;
  private completer: ReturnType<typeof createCompleter>;
  private inputHistory = new InputHistory();
  private multilineInput = new MultilineInput();
  private subCommands = SubCommandRegistry.createBuiltins();
  private behaviorTracker: AIBehaviorTracker;
  private monitorCommand: MonitorCommand;
  private isProcessing = false;
  private turnCount = 0;
  private abortController: AbortController | null = null;
  private ctrlLHandler: ((_ch: string, key: { ctrl?: boolean; name?: string }) => void) | null = null;
  /** 后台消息队列：避免后台 console.log 打断 readline prompt */
  private pendingMessages: string[] = [];
  private onReady?: REPLOptions['onReady'];
  /**
   * 自动压缩标志：为 true 时表示上一轮 Agent 触发了 token 阈值，
   * 主循环在下次显示 prompt 前会询问用户是否立即压缩。
   * { usagePercent, estimatedTokens, maxTokens } 保存触发时的上下文信息。
   */
  private _autoCompactPending: { usagePercent: number; estimatedTokens: number; maxTokens: number } | null = null;

  constructor(options: REPLOptions) {
    this.agentLoop = options.agentLoop;
    this.onClear = options.onClear;
    this.contextManager = options.contextManager;
    this.sessionManager = options.sessionManager;
    this.sessionId = options.sessionId;
    this.model = options.model;
    this.onModelSwitch = options.onModelSwitch;
    this.onProviderSwitch = options.onProviderSwitch;
    this.mcpManager = options.mcpManager;
    this.compactor = options.compactor;
    this.editTracker = options.editTracker;
    this.memoryManager = options.memoryManager;
    this.onRebuildSystemPrompt = options.onRebuildSystemPrompt;
    this.conversationManager = options.conversationManager;
    this.conversationName = options.conversationName;
    this.initWizard = options.initWizard;
    this.costTracker = options.costTracker;
    this.backgroundTaskManager = options.backgroundTaskManager;
    this.codeIndexer = options.codeIndexer;
    this.startupContext = options.startupContext;
    this.pluginManager = options.pluginManager;
    this.modelRouter = options.modelRouter;
    this.autoUpdater = options.autoUpdater;
    this.circuitBreaker = options.circuitBreaker;
    this.tokenAnalytics = options.tokenAnalytics;
    this.performanceProfiler = options.performanceProfiler;
    this.auditLogger = options.auditLogger;
    this.rateLimiter = options.rateLimiter;
    this.onReady = options.onReady;
    this.contextRefParser = new ContextRefParser({
      workingDir: process.cwd(),
      codeIndexer: options.codeIndexer ?? null,
    });

    // 后台任务完成通知 → 入队，避免直接 console.log 打断 readline prompt
    if (this.backgroundTaskManager) {
      this.backgroundTaskManager.setOnComplete((task) => {
        const status = BackgroundTaskManager.formatStatus(task.status);
        const duration = BackgroundTaskManager.formatDuration(task.startedAt, task.completedAt);
        const lines = [
          chalk.cyan(`  📬 后台任务 #${task.id} 已完成: ${status} (${duration})`),
          chalk.dim(`     命令: ${task.command}`),
          task.output && task.output.length <= 200
            ? chalk.dim(`     输出: ${task.output.trim().slice(0, 200)}`)
            : chalk.dim(`     使用 /tasks ${task.id} 查看完整输出`),
        ];
        this.pendingMessages.push(lines.join('\n'));
      });
    }
    this.completer = createCompleter({
      workingDir: process.cwd(),
      codeIndexer: options.codeIndexer ?? null,
    });
    // 初始化行为追踪器和监控命令
    this.behaviorTracker = new AIBehaviorTracker();
    this.monitorCommand = new MonitorCommand(this.behaviorTracker);
    // rl 在每次 prompt() 调用时动态 close+重建，此处无需预先初始化
  }

  /** 构建供命令处理器使用的上下文对象 */
  private buildCommandContext(): CommandContext {
    return {
      agentLoop: this.agentLoop,
      setAgentLoop: (loop) => { this.agentLoop = loop; },
      model: this.model,
      setModel: (m) => { this.model = m; },
      sessionId: this.sessionId,
      setSessionId: (id) => { this.sessionId = id; },
      conversationName: this.conversationName,
      setConversationName: (name) => { this.conversationName = name || undefined; },
      contextManager: this.contextManager,
      sessionManager: this.sessionManager,
      mcpManager: this.mcpManager,
      compactor: this.compactor,
      editTracker: this.editTracker,
      memoryManager: this.memoryManager,
      conversationManager: this.conversationManager,
      initWizard: this.initWizard,
      costTracker: this.costTracker,
      backgroundTaskManager: this.backgroundTaskManager,
      codeIndexer: this.codeIndexer,
      onClear: this.onClear,
      onModelSwitch: this.onModelSwitch,
      onProviderSwitch: this.onProviderSwitch,
      onRebuildSystemPrompt: this.onRebuildSystemPrompt,
      // 分支记忆：注入当前值和读写方法
      currentBranchMemory: this.currentBranchMemory,
      setCurrentBranchMemory: (memory) => { this.currentBranchMemory = memory; },
      currentBranch: this.currentBranch,
      appendBranchMemory: this.conversationName
        ? async (content: string) => {
            const convName = this.conversationName!;
            const newMemory = await this.branchManager.appendBranchMemory(
              convName,
              this.currentBranch,
              content,
            );
            this.currentBranchMemory = newMemory;
            // 实时刷新 System Prompt（让 AI 立刻感知新记忆）
            if (this.onRebuildSystemPrompt && this.contextManager) {
              const newPrompt = await this.onRebuildSystemPrompt(newMemory);
              this.contextManager.setSystemPrompt(newPrompt);
            }
          }
        : undefined,
    };
  }

  /** 启动 REPL */
  async start(): Promise<void> {
    // 加载历史记录（支持上下方向键切换）
    this.inputHistory.load();

    // Ctrl+L 清屏 / Ctrl+R 历史搜索：只注册一次
    if (process.stdin.isTTY) {
      this.ctrlLHandler = (_ch: string, key: { ctrl?: boolean; name?: string }) => {
        if (key && key.ctrl && key.name === 'l') {
          process.stdout.write('\x1b[2J\x1b[H');
          this.rl?.prompt(true);
        }
        if (key && key.ctrl && key.name === 'r' && !this.isProcessing) {
          this._startHistorySearch();
        }
      };
      process.stdin.on('keypress', this.ctrlLHandler);
    }

    this.printWelcome();

    // 通知调用方 REPL 已就绪，传入安全的后台消息入队函数
    this.onReady?.((msg) => { this.pendingMessages.push(msg); });

    // 主循环
    while (true) {
      // 在显示 prompt 之前，先刷新后台积累的待显示消息
      this.flushPendingMessages();

      // 自动压缩询问：上一轮 Agent 结束后 token 达到阈值，此时询问用户
      await this._handleAutoCompactPrompt();

      // 多行模式续行提示符
      const promptStr = this.multilineInput.isActive
        ? chalk.dim(this.multilineInput.continuationPrompt)
        : this.buildPrompt();
      const input = await this.prompt(promptStr);
      if (input === null) break; // Ctrl+D or EOF

      // 多行模式处理
      if (this.multilineInput.isActive) {
        const ended = this.multilineInput.appendLine(input);
        if (ended) {
          const content = this.multilineInput.getContent().trim();
          this.multilineInput.reset();
          if (content) {
            await this.processInput(content);
          }
        }
        continue;
      }

      // 检查是否开始多行模式
      if (this.multilineInput.isMultilineStart(input.trim())) {
        this.multilineInput.start(input.trim());
        // 如果同时包含结束标记（如 """content"""），直接处理
        // 但通常不会，所以继续等待输入
        continue;
      }

      const trimmed = input.trim();
      if (!trimmed) continue;

      // 处理不带斜杠的 exit/quit 命令（用户直觉输入）
      const lower = trimmed.toLowerCase();
      if (lower === 'exit' || lower === 'quit') {
        await this.autoSaveSession();
        break;
      }

      // 处理斜杠命令
      if (trimmed.startsWith('/')) {
        const result = await this.handleCommand(trimmed);
        if (result === 'exit') {
          // 退出前自动保存会话
          await this.autoSaveSession();
          break;
        }
        if (result === 'handled' || result === 'async_handled') continue;
      }

      // 检测遗漏斜杠的命令（如输入 help 而非 /help）
      // 仅在第一个词精确匹配已知命令名时触发，避免误拦截正常自然语言
      const bareMatch = REPL.detectBareCommand(trimmed);
      if (bareMatch) {
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`  💡 自动识别为命令 ${chalk.cyan(bareMatch.slashInput)}（输入斜杠前缀可直接执行）`));
        const result = await this.handleCommand(bareMatch.slashInput);
        if (result === 'exit') {
          await this.autoSaveSession();
          break;
        }
        continue;
      }

      // 正常对话
      await this.processInput(trimmed);
    }

    this.rl?.close();
    // 清理 Ctrl+L keypress 监听器
    if (this.ctrlLHandler && process.stdin.isTTY) {
      process.stdin.removeListener('keypress', this.ctrlLHandler);
      this.ctrlLHandler = null;
    }
    // 保存输入历史
    this.inputHistory.save();
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n再见！'));
  }

  /**
   * 显示提示符并等待用户输入。
   *
   * 每次调用都 close 旧的 readline 实例并新建一个，确保状态干净。
   * 关键：\n 在旧 rl close 之后、新 rl 创建之前输出，此时没有活跃的
   * readline 实例，stdout.write 不会触发 readline 的 prompt 重绘机制，
   * 从而避免 prompt 被渲染两次。
   */
  private prompt(promptStr?: string): Promise<string | null> {
    return new Promise((resolve) => {
      // 关闭旧的 readline（如果存在）
      this.rl?.close();

      // 在旧 rl 关闭后、新 rl 创建前输出换行
      // 此时没有活跃 readline 实例，不会触发 terminal 模式下的 prompt 重绘
      process.stdout.write('\n');

      // 每次新建 readline，携带最新的历史记录和 completer
      this.rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: true,
        history: this.inputHistory.getReversed(),
        historySize: this.inputHistory.count + 100,
        completer: this.completer,
      });

      let resolved = false;
      const doResolve = (val: string | null) => {
        if (!resolved) { resolved = true; resolve(val); }
      };

      // Ctrl+C 处理：空闲时清空当前行，处理中时中断请求
      this.rl.on('SIGINT', () => {
        if (this.isProcessing) {
          if (this.abortController) {
            this.abortController.abort();
            this.abortController = null;
          }
          // eslint-disable-next-line no-console
          console.log(chalk.yellow('\n  ⚠ 请求已中断'));
        } else {
          // eslint-disable-next-line no-console
          console.log();
          if (!resolved) {
            resolved = true;
            this.rl.close();
            resolve(''); // 空字符串，主循环 skip 后继续等待
          }
        }
      });

      this.rl.on('close', () => {
        doResolve(null); // Ctrl+D / EOF → 退出
      });

      // Ctrl+L 清屏已在 start() 中一次性注册，此处无需重复

      const effectivePrompt = promptStr ?? chalk.green('> ');
      this.rl.question(effectivePrompt, (answer) => {
        if (!resolved) {
          resolved = true;
          if (answer.trim() && !this.multilineInput.isActive) {
            this.inputHistory.add(answer);
          }
          // 拿到输入后立即 close，避免后续 onPermissionRequest 建立新 rl 时
          // 两个实例同时监听 stdin 导致字符双重回显
          this.rl.close();
          resolve(answer);
        }
      });
    });
  }

  /** 处理斜杠命令 */
  private async handleCommand(input: string): Promise<CommandResult> {
    const parts = input.split(' ');
    const cmd = parts[0].toLowerCase();

    switch (cmd) {
      case '/exit':
      case '/quit':
        return 'exit';

      case '/clear':
        this.onClear();
        // eslint-disable-next-line no-console
        console.log(chalk.yellow('  ✓ 对话历史已清空'));
        return 'handled';

      case '/help':
        await this.printHelp(parts[1]?.trim());
        return 'async_handled';

      case '/status':
        this.printStatus();
        return 'handled';

      case '/save':
        await this.saveSession();
        return 'async_handled';

      case '/sessions':
        await this.handleSessions(parts.slice(1));
        return 'async_handled';

      case '/provider':
      case '/providers':
        await this.handleProviderCommand(parts.slice(1));
        return 'async_handled';

      case '/mcp':
        this.printMCPStatus();
        return 'handled';

      case '/compact':
        await this.handleCompact();
        return 'async_handled';

      case '/undo':
        await this.handleUndo(parts.slice(1));
        return 'async_handled';

      case '/memory':
        await this.handleMemory(parts.slice(1));
        return 'async_handled';

      case '/conv':
      case '/conversation':
        await this.handleConversation(parts.slice(1));
        return 'async_handled';

      case '/init':
        await this.handleInit();
        return 'async_handled';

      case '/run':
        await this.handleRun(parts.slice(1));
        return 'async_handled';

      case '/plan':
        await this.handlePlan(parts.slice(1).join(' '));
        return 'async_handled';

      case '/model':
        await this.handleModel(parts.slice(1));
        return 'async_handled';

      case '/export':
        await this.handleExport(parts.slice(1));
        return 'async_handled';

      case '/import':
        await this.handleImport(parts.slice(1));
        return 'async_handled';

      case '/tasks':
        this.handleTasks(parts.slice(1));
        return 'handled';

      case '/index':
        await this.handleIndex();
        return 'async_handled';

      case '/cost':
        this.printCost();
        return 'handled';

      case '/doctor':
        await cmdDoctor(this.buildCommandContext());
        return 'async_handled';

      case '/branch':
        await cmdBranch(
          this.buildCommandContext(),
          parts.slice(1),
          {
            conversationName: this.conversationName ?? '',
            currentBranch: this.currentBranch,
            setBranch: (name) => { this.currentBranch = name; },
          },
        );
        return 'async_handled';

      case '/monitor':
        await this.monitorCommand.handle(parts.slice(1));
        return 'async_handled';

      case '/plugin':
      case '/plugins':
        this.handlePluginCommand(parts.slice(1));
        return 'handled';

      case '/route':
        this.handleRouteCommand(parts.slice(1));
        return 'handled';

      case '/update':
        await this.handleUpdate();
        return 'async_handled';

      case '/tokens':
        this.handleTokensCommand();
        return 'handled';

      case '/circuit':
        this.handleCircuitCommand(parts.slice(1));
        return 'handled';

      case '/perf':
        this.handlePerfCommand();
        return 'handled';

      case '/search':
        await this.handleSearchCommand(parts.slice(1).join(' '));
        return 'async_handled';

      case '/audit':
        this.handleAuditCommand(parts.slice(1));
        return 'handled';

      default:
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  未知命令: ${cmd}。输入 /help 查看可用命令。`));
        return 'handled';
    }
  }

  /** 处理正常用户输入 */
  private async processInput(input: string): Promise<void> {
    if (this.isProcessing) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  正在处理上一个请求，请稍候...'));
      return;
    }

    this.isProcessing = true;
    this.abortController = new AbortController();

    // 自动压缩：Token 使用率超过 80% 时在本轮开始前自动 compact
    await this.autoCompactIfNeeded();

    // 展开 @file:/@dir:/@image: 引用
    let expandedInput = input;
    let expandedRefs: ExpandedRef[] = [];
    if (this.contextRefParser.hasRefs(input)) {
      try {
        const { text, refs } = await this.contextRefParser.expand(input);
        expandedInput = text;
        expandedRefs = refs;
        const successCount = refs.filter((r) => r.success).length;
        const imageCount = refs.filter((r) => r.type === 'image' && r.success).length;
        if (refs.length > 0) {
          const suffix = imageCount > 0 ? ` (含 ${imageCount} 张图片)` : '';
          // eslint-disable-next-line no-console
          console.log(chalk.dim(`  ✓ 展开了 ${successCount}/${refs.length} 个引用${suffix}`));
        }
      } catch {
        // 展开失败不阻塞，用原始输入
      }
    }

    // 如果有图片引用，构建多模态 ContentPart[]
    let messageContent: MessageContent = expandedInput;
    const contentParts = ContextRefParser.buildContentParts(expandedInput, expandedRefs);
    if (contentParts) {
      messageContent = contentParts;
    }

    // 记录本轮开始前的调用次数（用于计算本轮消耗）
    const callsBefore = this.costTracker?.getSessionStats().totalCalls ?? 0;

    try {
      // eslint-disable-next-line no-console
      console.log(); // 空行分隔
      await this.agentLoop.run(messageContent, this.abortController?.signal);

      // 显示本轮 token 消耗（如果有新记录）
      this.printTurnUsage(callsBefore);

      // AI 回复完成后，将新消息同步到当前分支存储（静默，不影响体验）
      const convName = this.conversationName;
      if (convName && this.contextManager) {
        const messages = this.contextManager.getMessages();
        this.branchManager.pushMessages(convName, this.currentBranch, messages).catch(() => {
          // 分支同步失败不影响对话继续
        });
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(chalk.red(`\n  ❌ 错误: ${(error as Error).message}`));
    } finally {
      this.isProcessing = false;
      this.abortController = null;
    }
  }

  /**
   * 自动压缩：如果上下文 Token 使用率超过 80%，在本轮对话开始前自动调用 compact。
   * 成功压缩后打印一行提示，失败静默忽略。
   */
  private async autoCompactIfNeeded(): Promise<void> {
    if (!this.compactor || !this.contextManager) return;

    const status = this.contextManager.getContextStatus();
    if (status.usagePercent < 80) return;

    const messages = this.contextManager.getMessages();
    if (messages.length < 4) return; // 消息太少，不值得压缩

    const systemPrompt = this.contextManager.getSystemPrompt();

    try {
      const result = await this.compactor.compact(messages, systemPrompt);
      if (result) {
        this.contextManager.replaceMessages([result.summaryMessage, ...result.keptMessages]);
        const saved = result.beforeTokens - result.afterTokens;
        const percent = Math.round((saved / result.beforeTokens) * 100);
        // eslint-disable-next-line no-console
        console.log(
          chalk.dim(`  ⚡ 上下文已自动压缩 (${status.usagePercent}% → ~${Math.round(status.usagePercent * (result.afterTokens / result.beforeTokens))}%，节省 ${percent}%)`),
        );
      }
    } catch {
      // 自动压缩失败不影响正常对话
    }
  }

  /** 显示本轮 API 调用的 token 消耗 */
  private printTurnUsage(callsBefore: number): void {
    if (!this.costTracker) return;

    const stats = this.costTracker.getSessionStats();
    const turnCalls = stats.totalCalls - callsBefore;
    if (turnCalls <= 0) return;

    // 计算本轮消耗
    const records = this.costTracker.getRecords();
    const turnRecords = records.slice(-turnCalls);
    let turnTokens = 0;
    let turnCost = 0;
    for (const r of turnRecords) {
      turnTokens += r.totalTokens;
      turnCost += r.estimatedCost;
    }

    const tokenStr = CostTracker.formatTokens(turnTokens);
    const costStr = CostTracker.formatCost(turnCost);
    // eslint-disable-next-line no-console
    console.log(formatTurnFooter(tokenStr, costStr, turnCalls));
  }

  /** 构建增强提示符 */
  /** 刷新待显示的后台消息（在每次显示 prompt 之前调用） */
  private flushPendingMessages(): void {
    if (this.pendingMessages.length === 0) return;
    const msgs = this.pendingMessages.splice(0);
    for (const msg of msgs) {
      // eslint-disable-next-line no-console
      console.log(msg);
    }
  }

  /**
   * 由外部（index.ts 的 onTokenThreshold 回调）调用，
   * 记录阈值触发信息并向 pendingMessages 推送提示通知。
   */
  triggerAutoCompact(usagePercent: number, estimatedTokens: number, maxTokens: number): void {
    // 若已有一个待处理的提示，不重复追加（避免连续触发时刷屏）
    if (this._autoCompactPending) return;
    this._autoCompactPending = { usagePercent, estimatedTokens, maxTokens };
    const usedK = Math.round(estimatedTokens / 1000);
    const maxK = Math.round(maxTokens / 1000);
    this.pendingMessages.push(
      chalk.yellow(`\n  ⚠ 上下文已用 ${usagePercent}%（约 ${usedK}K / ${maxK}K tokens）`) +
      chalk.dim('，下一条消息前可选择压缩以节省空间。'),
    );
  }

  /**
   * 主循环每轮 prompt 之前调用：若有待处理的自动压缩提示，
   * 询问用户是否立即执行 /compact；用户选择后清除标志。
   */
  private async _handleAutoCompactPrompt(): Promise<void> {
    if (!this._autoCompactPending) return;
    this._autoCompactPending = null; // 无论用户选择什么，立即清除标志

    if (!this.compactor || !this.contextManager) {
      return; // 压缩器未初始化，跳过
    }

    // 向用户询问是否压缩（使用独立的 readline 问答，不影响主 rl）
    const answer = await new Promise<string>((resolve) => {
      const tempRl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      tempRl.question(chalk.yellow('  是否立即压缩对话历史？(y/N) '), (ans) => {
        tempRl.close();
        resolve(ans.trim().toLowerCase());
      });
    });

    if (answer !== 'y' && answer !== 'yes') {
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  跳过压缩，可随时输入 /compact 手动压缩。'));
      return;
    }

    // 执行压缩（复用 cmdCompact 逻辑）
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  正在压缩对话历史...'));
    try {
      const messages = this.contextManager.getMessages();
      const systemPrompt = this.contextManager.getSystemPrompt();
      const result = await this.compactor.compact(messages, systemPrompt);
      if (!result) {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow('  对话历史过短，无需压缩'));
        return;
      }
      this.contextManager.replaceMessages([result.summaryMessage, ...result.keptMessages]);
      const saved = result.beforeTokens - result.afterTokens;
      const percent = Math.round((saved / result.beforeTokens) * 100);
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 压缩完成：${result.removedCount} 条 → 1 条摘要，节省约 ${percent}% Token`));
    } catch (error) {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  ❌ 压缩失败: ${(error as Error).message}`));
    }
  }

  private buildPrompt(): string {
    this.turnCount++;
    const modelShort = this.model ? this.model.replace(/^(gpt-|claude-|moonshot-|deepseek-)/, '').slice(0, 16) : '';
    const modelLabel = modelShort ? chalk.dim(` ${modelShort}`) : '';
    // 注意：不在 prompt 字符串内部包含 \n，避免 readline terminal 模式下
    // 因换行符触发 _refreshLine 导致 prompt 被渲染两次
    return `${chalk.bold.green(` ❯ `)}${chalk.dim(`[${this.turnCount}]`)}${modelLabel} `;
  }

  /** 打印欢迎信息 */
  private printWelcome(): void {
    if (this.startupContext) {
      // eslint-disable-next-line no-console
      console.log(formatWelcomeBanner({
        provider: this.startupContext.provider,
        model: this.model ?? 'unknown',
        workingDir: process.cwd(),
        toolCount: this.startupContext.toolCount,
        mcpServerCount: this.startupContext.mcpServerCount,
        hasMemory: this.startupContext.hasMemory,
        indexedFiles: this.startupContext.indexedFiles,
        indexedSymbols: this.startupContext.indexedSymbols,
      }));
    } else {
      // 降级：简单欢迎
      const box = [
        '',
        chalk.bold.cyan('  ╭──────────────────────────────────────────────╮'),
        chalk.bold.cyan('  │') +
          chalk.bold('   ✦ MyAgent') + chalk.dim(' — AI Coding Assistant') +
          ' '.repeat(3) +
          chalk.bold.cyan('│'),
        chalk.bold.cyan('  ╰──────────────────────────────────────────────╯'),
        '',
        chalk.dim('  输入问题开始对话，/help 查看命令'),
        '',
      ];
      for (const line of box) {
        // eslint-disable-next-line no-console
        console.log(line);
      }
    }
  }

  /**
   * 交互式帮助 TUI（委托到 ./help.ts）
   *
   * 用 ←→（或 ↑↓）方向键在三个分类之间切换，实时重绘内容区域，
   * 按 q / Enter / Escape 退出。非 TTY 环境降级为一次性打印所有内容。
   *
   * /help 1/2/3  可直接跳到指定分类（不进入交互模式）。
   */
  private async printHelp(directCategory?: string): Promise<void> {
    await printHelp(directCategory);
  }

  /** 打印当前状态 (委托到 commands/context-commands) */
  private printStatus(): void { cmdStatus(this.buildCommandContext()); }

  /** 打印 MCP Server 和工具详情 (委托到 commands/context-commands) */
  private printMCPStatus(): void { cmdMCP(this.buildCommandContext()); }

  /** 保存当前会话 (委托到 commands/session-commands) */
  private async saveSession(): Promise<void> { await cmdSave(this.buildCommandContext()); }

  /** 自动保存会话（退出时，委托到 commands/session-commands） */
  private async autoSaveSession(): Promise<void> { await autoSaveSession(this.buildCommandContext()); }

  /** 处理 /sessions 子命令 (委托到 commands/session-commands) */
  private async handleSessions(args: string[]): Promise<void> { await cmdSessions(this.buildCommandContext(), args); }

  /** 处理 /provider 命令 (委托到 commands/provider-commands) */
  private async handleProviderCommand(args: string[]): Promise<void> { await cmdProvider(this.buildCommandContext(), args); }

  /** 处理 /compact 命令 (委托到 commands/context-commands) */
  private async handleCompact(): Promise<void> { await cmdCompact(this.buildCommandContext()); }

  /** 处理 /undo 命令 (委托到 commands/context-commands) */
  private async handleUndo(args: string[]): Promise<void> { await cmdUndo(this.buildCommandContext(), args); }

  /** 处理 /memory 命令 (委托到 commands/context-commands) */
  private async handleMemory(args: string[]): Promise<void> { await cmdMemory(this.buildCommandContext(), args); }

  /** 处理 /conv 命令 (委托到 commands/conversation-commands) */
  private async handleConversation(args: string[]): Promise<void> { await cmdConversation(this.buildCommandContext(), args); }

  /** 处理 /init 命令 (委托到 commands/conversation-commands) */
  private async handleInit(): Promise<void> { await cmdInit(this.buildCommandContext()); }

  /** 处理 /run 命令 */
  private async handleRun(args: string[]): Promise<void> {
    const subCmdName = args[0]?.trim().toLowerCase();

    if (!subCmdName) {
      // 列出可用子命令
      const all = this.subCommands.getAll();
      // eslint-disable-next-line no-console
      console.log(`\n${chalk.bold.cyan('  可用子命令:')}`);
      for (const cmd of all) {
        // eslint-disable-next-line no-console
        console.log(`  ${chalk.cyan(cmd.usage.padEnd(30))} ${chalk.dim(cmd.description)}`);
      }
      // eslint-disable-next-line no-console
      console.log();
      return;
    }

    const cmd = this.subCommands.get(subCmdName);
    if (!cmd) {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  未知子命令: ${subCmdName}`));
      const names = this.subCommands.getAll().map((c) => c.name).join(', ');
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`  可用: ${names}`));
      return;
    }

    // 构建 prompt 并作为用户输入处理
    const cmdArgs = args.slice(1).join(' ');
    const prompt = cmd.buildPrompt(cmdArgs);
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  ▸ ${cmd.description}: ${cmdArgs || '(默认)'}`));
    await this.processInput(prompt);
  }

  /** 处理 /plan 命令 — AI 生成分步计划并逐步执行 */
  private async handlePlan(taskDescription: string): Promise<void> {
    if (!taskDescription.trim()) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /plan <任务描述>'));
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  示例: /plan 重构 src/utils 模块，拆分为独立的辅助函数文件'));
      return;
    }

    // 1. 调用 LLM 生成计划
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  📋 正在生成任务计划...\n'));

    this.isProcessing = true;
    this.abortController = new AbortController();

    const planPrompt = _buildPlanPrompt(taskDescription);

    try {
      await this.agentLoop.run(planPrompt, this.abortController.signal);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(chalk.red(`\n  ❌ 计划生成失败: ${(error as Error).message}`));
      this.isProcessing = false;
      this.abortController = null;
      return;
    } finally {
      this.isProcessing = false;
      this.abortController = null;
    }

    // 2. 从上下文最后一条 assistant 消息中提取计划
    if (!this.contextManager) return;
    const messages = this.contextManager.getMessages();
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!lastAssistant) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  ⚠ 无法获取计划结果'));
      return;
    }

    const { getTextContent } = await import('../core/types.js');
    const responseText = getTextContent(lastAssistant.content);
    const steps = _parsePlanSteps(responseText);

    if (steps.length === 0) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  ⚠ 未能从 AI 响应中解析出结构化计划'));
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  提示: AI 已给出回答（见上方），但未按照预期格式生成步骤列表'));
      return;
    }

    // 3. 展示计划摘要
    // eslint-disable-next-line no-console
    console.log(`\n${chalk.bold.cyan('  📋 任务计划:')}`);
    for (const step of steps) {
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.cyan(`${step.step}.`)} ${chalk.bold(step.title)}`);
      if (step.description) {
        // eslint-disable-next-line no-console
        console.log(`     ${chalk.dim(step.description)}`);
      }
    }
    // eslint-disable-next-line no-console
    console.log();

    // 4. 等待用户确认
    const confirmed = await this.askConfirmation(
      `  共 ${steps.length} 个步骤，是否开始执行? (yes/no): `,
    );
    if (!confirmed) {
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  ✗ 已取消执行'));
      return;
    }

    // 5. 逐步执行
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  ▸ 开始执行计划...\n'));

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const progress = `[${i + 1}/${steps.length}]`;

      // eslint-disable-next-line no-console
      console.log(chalk.bold.cyan(`\n  ── ${progress} ${step.title} ──`));

      this.isProcessing = true;
      this.abortController = new AbortController();
      const signal = this.abortController.signal;

      try {
        const stepPrompt =
          `你正在执行一个多步骤计划的第 ${step.step} 步（共 ${steps.length} 步）。\n\n` +
          `当前步骤: ${step.title}\n` +
          (step.description ? `说明: ${step.description}\n` : '') +
          `指令: ${step.instruction}\n\n` +
          `请专注完成这一步的任务。完成后简要说明结果。`;

        await this.agentLoop.run(stepPrompt, signal);

        // eslint-disable-next-line no-console
        console.log(chalk.green(`\n  ✓ ${progress} 完成`));
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ ${progress} 执行失败: ${(error as Error).message}`));

        // 步骤失败后询问是否继续
        if (i < steps.length - 1) {
          const shouldContinue = await this.askConfirmation(
            '  是否继续执行剩余步骤? (yes/no): ',
          );
          if (!shouldContinue) {
            // eslint-disable-next-line no-console
            console.log(chalk.dim(`  ✗ 已停止，剩余 ${steps.length - i - 1} 步未执行`));
            break;
          }
        }
      } finally {
        this.isProcessing = false;
        this.abortController = null;
      }

      // 检查用户是否在步骤执行期间中断（signal 在 finally 之前已被捕获）
      if (signal.aborted) {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(`\n  ⚠ 计划执行被中断，已完成 ${i + 1}/${steps.length} 步`));
        break;
      }
    }

    // eslint-disable-next-line no-console
    console.log(chalk.bold.cyan('\n  ── 计划执行完毕 ──\n'));
  }

  /**
   * 简单的确认提示。
   * 调用时主 rl 已经 close（question 回调里关闭的），需独立建 rl。
   */
  private askConfirmation(prompt: string): Promise<boolean> {
    return new Promise((resolve) => {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      rl.question(chalk.yellow(prompt), (answer) => {
        rl.close();
        const a = answer.trim().toLowerCase();
        resolve(a === 'yes' || a === 'y');
      });
    });
  }

  /** 打印累计成本统计 (委托到 commands/context-commands) */
  private printCost(): void { cmdCost(this.buildCommandContext()); }

  /** 处理 /model 命令 (委托到 commands/provider-commands) */
  private async handleModel(args: string[]): Promise<void> { await cmdModel(this.buildCommandContext(), args); }

  /** 处理 /export 命令 (委托到 commands/provider-commands) */
  private async handleExport(args: string[]): Promise<void> { await cmdExport(this.buildCommandContext(), args); }

  /** 处理 /import 命令 (委托到 commands/provider-commands) */
  private async handleImport(args: string[]): Promise<void> { await cmdImport(this.buildCommandContext(), args); }

  /** 处理 /tasks 命令 (委托到 commands/context-commands) */
  private handleTasks(args: string[]): void { cmdTasks(this.buildCommandContext(), args); }

  /** 处理 /index 命令 (委托到 commands/context-commands) */
  private async handleIndex(): Promise<void> { await cmdIndex(this.buildCommandContext()); }

  // ── 插件系统命令 ─────────────────────────────────────────────────

  /** 处理 /plugin 命令 */
  private handlePluginCommand(args: string[]): void {
    if (!this.pluginManager) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  插件系统未初始化'));
      return;
    }

    const subCmd = args[0]?.toLowerCase();

    if (subCmd === 'init') {
      this.pluginManager.initPluginsDir().then((dir) => {
        // eslint-disable-next-line no-console
        console.log(chalk.green(`  ✓ 插件目录已初始化: ${dir}`));
        // eslint-disable-next-line no-console
        console.log(chalk.dim('  已创建示例插件 example-plugin/，可参照编写自定义插件'));
      }).catch((err: Error) => {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ✗ 初始化失败: ${err.message}`));
      });
      return;
    }

    // 默认：列出已加载插件
    const plugins = this.pluginManager.getLoadedPlugins();
    if (plugins.length === 0) {
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  没有已加载的插件'));
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`  插件目录: ${this.pluginManager.getPluginsDir()}`));
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  运行 /plugin init 创建示例插件'));
      return;
    }

    // eslint-disable-next-line no-console
    console.log(chalk.bold('\n  📦 已加载插件:\n'));
    for (const plugin of plugins) {
      const statusIcon = plugin.status === 'active' ? '✓' : '✗';
      const statusColor = plugin.status === 'active' ? chalk.green : chalk.red;
      // eslint-disable-next-line no-console
      console.log(statusColor(`  ${statusIcon} ${plugin.name} v${plugin.version}`));
      if (plugin.description) {
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`    ${plugin.description}`));
      }
      if (plugin.tools.length > 0) {
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`    工具: ${plugin.tools.join(', ')}`));
      }
      if (plugin.error) {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`    错误: ${plugin.error}`));
      }
    }
    // eslint-disable-next-line no-console
    console.log();
  }

  // ── 智能路由命令 ─────────────────────────────────────────────────

  /** 处理 /route 命令 */
  private handleRouteCommand(args: string[]): void {
    if (!this.modelRouter) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  模型路由器未初始化'));
      return;
    }

    const subCmd = args[0]?.toLowerCase();

    if (subCmd === 'on') {
      this.modelRouter.setEnabled(true);
      // eslint-disable-next-line no-console
      console.log(chalk.green('  ✓ 智能路由已启用'));
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  系统会根据任务类型自动选择最优模型'));
      return;
    }

    if (subCmd === 'off') {
      this.modelRouter.setEnabled(false);
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  ✓ 智能路由已关闭'));
      return;
    }

    if (subCmd === 'test') {
      const testMessage = args.slice(1).join(' ') || '帮我写一个排序算法';
      const analysis = this.modelRouter.analyzeTask(testMessage);
      const decision = this.modelRouter.route(testMessage, this.model);
      // eslint-disable-next-line no-console
      console.log(chalk.bold('\n  🧭 路由分析结果:\n'));
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`  输入: "${testMessage}"`));
      // eslint-disable-next-line no-console
      console.log(`  任务类型: ${chalk.cyan(analysis.type)} (置信度: ${(analysis.confidence * 100).toFixed(0)}%)`);
      // eslint-disable-next-line no-console
      console.log(`  复杂度: ${chalk.cyan(analysis.complexity)}`);
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.dim(analysis.reason)}`);
      // eslint-disable-next-line no-console
      console.log(`  推荐: ${chalk.green(decision.provider + '/' + decision.model)}`);
      if (decision.enableThinking) {
        // eslint-disable-next-line no-console
        console.log(`  思考模式: ${chalk.cyan('启用')}`);
      }
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.dim(decision.reason)}`);
      // eslint-disable-next-line no-console
      console.log();
      return;
    }

    // 默认：显示当前路由状态
    const config = this.modelRouter.getConfig();
    // eslint-disable-next-line no-console
    console.log(chalk.bold('\n  🧭 智能模型路由:\n'));
    // eslint-disable-next-line no-console
    console.log(`  状态: ${config.enabled ? chalk.green('已启用') : chalk.yellow('已关闭')}`);
    // eslint-disable-next-line no-console
    console.log(`  偏好: ${chalk.cyan(config.preference ?? 'balanced')}`);
    // eslint-disable-next-line no-console
    console.log();
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  子命令:'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /route on          启用智能路由'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /route off         关闭智能路由'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /route test <msg>  测试路由分析'));
    // eslint-disable-next-line no-console
    console.log();
  }

  // ── 自动更新命令 ─────────────────────────────────────────────────

  /** 处理 /update 命令 */
  private async handleUpdate(): Promise<void> {
    if (!this.autoUpdater) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  自动更新器未初始化'));
      return;
    }

    // eslint-disable-next-line no-console
    console.log(chalk.dim('  正在检查更新...'));

    const checkResult = await this.autoUpdater.checkForUpdate(true);

    if (!checkResult.hasUpdate) {
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 已是最新版本 (v${checkResult.currentVersion})`));
      if (checkResult.skippedReason) {
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`  ${checkResult.skippedReason}`));
      }
      return;
    }

    // eslint-disable-next-line no-console
    console.log(chalk.cyan(`  发现新版本: v${checkResult.latestVersion} (当前: v${checkResult.currentVersion})`));
    if (checkResult.releaseNotes) {
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`  📝 ${checkResult.releaseNotes.slice(0, 200)}`));
    }
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  正在更新...'));

    const updateResult = await this.autoUpdater.performUpdate();

    if (updateResult.success) {
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ ${updateResult.message}`));
    } else {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  ✗ ${updateResult.message}`));
    }
  }

  // ── Token 分析命令 ─────────────────────────────────────────────────

  /** 处理 /tokens 命令 — 显示 Token 使用分析报告 */
  private handleTokensCommand(): void {
    if (!this.tokenAnalytics) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  Token 分析器未初始化'));
      return;
    }

    const report = this.tokenAnalytics.formatReport();
    // eslint-disable-next-line no-console
    console.log(report);
  }

  // ── 断路器命令 ─────────────────────────────────────────────────────

  /** 处理 /circuit 命令 — 显示断路器状态，支持 reset */
  private handleCircuitCommand(args: string[]): void {
    if (!this.circuitBreaker) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  断路器未初始化'));
      return;
    }

    const subCmd = args[0]?.toLowerCase();

    if (subCmd === 'reset') {
      const toolName = args[1];
      if (toolName) {
        this.circuitBreaker.reset(toolName);
        // eslint-disable-next-line no-console
        console.log(chalk.green(`  ✓ 已重置工具 "${toolName}" 的断路器`));
      } else {
        this.circuitBreaker.resetAll();
        // eslint-disable-next-line no-console
        console.log(chalk.green('  ✓ 已重置所有断路器'));
      }
      return;
    }

    // 默认：显示断路器状态报告
    const report = this.circuitBreaker.formatReport();
    // eslint-disable-next-line no-console
    console.log(report);

    // eslint-disable-next-line no-console
    console.log(chalk.dim('  子命令:'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /circuit reset [tool]  重置指定或所有断路器'));
    // eslint-disable-next-line no-console
    console.log();
  }

  // ── 性能 Profiler 命令 ─────────────────────────────────────────────

  /** 处理 /perf 命令 — 显示性能分析报告 */
  private handlePerfCommand(): void {
    if (!this.performanceProfiler) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  性能 Profiler 未初始化'));
      return;
    }
    const report = this.performanceProfiler.formatReport();
    // eslint-disable-next-line no-console
    console.log(report);
  }

  // ── 对话全文搜索命令 ─────────────────────────────────────────────────

  /** 处理 /search 命令 — 全文搜索所有保存的对话 */
  private async handleSearchCommand(query: string): Promise<void> {
    if (!this.conversationManager) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  对话管理器未初始化'));
      return;
    }

    if (!query.trim()) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /search <关键词>'));
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  示例: /search 重构 utils'));
      return;
    }

    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  搜索中: "${query}"...`));

    const results = await this.conversationManager.search(query);

    if (results.length === 0) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow(`  未找到包含 "${query}" 的对话`));
      return;
    }

    // eslint-disable-next-line no-console
    console.log(chalk.bold(`\n  🔍 搜索结果: ${results.length} 个对话匹配\n`));

    for (const result of results.slice(0, 10)) {
      // eslint-disable-next-line no-console
      console.log(chalk.cyan(`  📝 ${result.conversationName}`) + chalk.dim(` (${result.totalMatches} 处匹配, ${result.updatedAt})`));
      // 显示前 3 条匹配
      for (const match of result.matches.slice(0, 3)) {
        const roleLabel = match.role === 'user' ? '用户' : match.role === 'assistant' ? '助手' : '工具';
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`    [${roleLabel}#${match.messageIndex}] ${match.snippet.slice(0, 120)}`));
      }
      if (result.matches.length > 3) {
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`    ... 还有 ${result.matches.length - 3} 处匹配`));
      }
    }
    // eslint-disable-next-line no-console
    console.log();
  }

  // ── 审计日志命令 ─────────────────────────────────────────────────────

  /** 处理 /audit 命令 — 显示审计日志 */
  private handleAuditCommand(args: string[]): void {
    if (!this.auditLogger) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  审计日志未初始化'));
      return;
    }

    const subCmd = args[0]?.toLowerCase();

    if (subCmd === 'clear') {
      this.auditLogger.clear();
      // eslint-disable-next-line no-console
      console.log(chalk.green('  ✓ 审计日志已清空'));
      return;
    }

    if (subCmd === 'rate') {
      if (!this.rateLimiter) {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow('  速率限制器未初始化'));
        return;
      }
      const report = this.rateLimiter.formatReport();
      // eslint-disable-next-line no-console
      console.log(report);
      return;
    }

    // 默认：显示审计报告
    const count = parseInt(subCmd ?? '20', 10) || 20;
    const report = this.auditLogger.formatReport(count);
    // eslint-disable-next-line no-console
    console.log(report);
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  子命令:'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /audit [N]      显示最近 N 条事件（默认 20）'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /audit clear    清空审计日志'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    /audit rate     显示速率限制状态'));
    // eslint-disable-next-line no-console
    console.log();
  }

  // ── Ctrl+R 历史搜索 ─────────────────────────────────────────────────

  /**
   * 启动交互式历史搜索。
   * 用户按 Ctrl+R 后进入搜索模式，输入关键词实时筛选历史记录，
   * Enter 选择，Escape / Ctrl+C 取消。
   */
  private _startHistorySearch(): void {
    // 暂停当前 readline
    this.rl?.pause();

    const searchRl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    let searchQuery = '';
    let currentResults: string[] = [];
    let selectedIndex = 0;

    const renderSearch = () => {
      // 清除当前行
      process.stdout.write('\r\x1b[K');
      const prompt = chalk.cyan('(reverse-i-search)') + chalk.dim(`\`${searchQuery}\': `);
      const match = currentResults[selectedIndex] ?? '';
      process.stdout.write(prompt + match);
    };

    const updateSearch = () => {
      currentResults = this.inputHistory.search(searchQuery, 50);
      selectedIndex = 0;
      renderSearch();
    };

    // 初始渲染
    renderSearch();

    const cleanup = (selectedValue?: string) => {
      process.stdin.removeListener('keypress', onKeypress);
      searchRl.close();
      // 清除搜索行
      process.stdout.write('\r\x1b[K');
      if (selectedValue) {
        // 写入选中的历史到当前 readline line
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`  📜 ${selectedValue}`));
        // 将选中值注入到 readline 的 line buffer（重新 prompt）
        this.rl?.resume();
        // 通过写入 stdin 来模拟用户输入选中的历史记录
        // 因为我们无法直接设置 readline 的 line，改为直接处理
        this.processInput(selectedValue).catch(() => {
          // 忽略
        });
      } else {
        this.rl?.resume();
        this.rl?.prompt(true);
      }
    };

    const onKeypress = (_ch: string | undefined, key: { name?: string; ctrl?: boolean; sequence?: string }) => {
      if (!key) return;

      if (key.name === 'return' || key.name === 'enter') {
        // 选择当前结果
        const val = currentResults[selectedIndex];
        cleanup(val);
        return;
      }

      if (key.name === 'escape' || (key.ctrl && key.name === 'c') || (key.ctrl && key.name === 'g')) {
        // 取消搜索
        cleanup();
        return;
      }

      if (key.ctrl && key.name === 'r') {
        // 搜索下一个匹配（更旧的记录）
        if (currentResults.length > 1) {
          selectedIndex = (selectedIndex + 1) % currentResults.length;
          renderSearch();
        }
        return;
      }

      if (key.name === 'backspace') {
        if (searchQuery.length > 0) {
          searchQuery = searchQuery.slice(0, -1);
          updateSearch();
        }
        return;
      }

      // 可打印字符
      if (key.sequence && key.sequence.length === 1 && !key.ctrl) {
        searchQuery += key.sequence;
        updateSearch();
      }
    };

    process.stdin.on('keypress', onKeypress);
  }
}

