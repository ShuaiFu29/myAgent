/**
 * MyAgent 主入口
 *
 * CLI 启动流程：解析参数 → 加载配置 → 初始化各模块 → 连接 MCP → 启动 REPL
 * 支持三种运行模式：
 * 1. 交互模式（默认）：启动 REPL
 * 2. 单次执行：-m "问题" 执行一次后退出
 * 3. 管道输入：echo "问题" | my-agent [--pipe]
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfig, getActiveProviderConfig, BUILTIN_PROVIDERS, loadPersistedConfig } from './core/config.js';
import { ContextManager } from './core/context-manager.js';
import { PermissionChecker } from './core/permission.js';
import { AgentLoop } from './core/agent-loop.js';
import type { AgentCallbacks } from './core/types.js';
import { buildSystemPrompt } from './core/system-prompt.js';
import { OpenAICompatProvider } from './llm/openai-compat.js';
import { AnthropicProvider } from './llm/anthropic.js';
import { ToolRegistry } from './tools/registry.js';
import { createReadFileTool } from './tools/read-file.js';
import { createWriteFileTool } from './tools/write-file.js';
import { createExecCommandTool } from './tools/exec-command.js';
import { createSystemShellTool } from './tools/system-shell.js';
import { createSearchFilesTool } from './tools/search-files.js';
import { createListDirTool } from './tools/list-dir.js';
import { createApplyDiffTool } from './tools/apply-diff.js';
import { createWebFetchTool } from './tools/web-fetch.js';
import { createGitStatusTool } from './tools/git-status.js';
import { createGitDiffTool } from './tools/git-diff.js';
import { createGitLogTool } from './tools/git-log.js';
import { createGitCommitTool } from './tools/git-commit.js';
import { createGlobFilesTool } from './tools/glob-files.js';
import { createMoveFileTool } from './tools/move-file.js';
import { createDeleteFileTool } from './tools/delete-file.js';
import { createDirectoryTool } from './tools/create-directory.js';
import { createGitBranchTool, createGitCheckoutTool } from './tools/git-branch.js';
import { createGitPushTool } from './tools/git-push.js';
import { createGitPullTool } from './tools/git-pull.js';
import { createGitStashTool } from './tools/git-stash.js';
import { createGitResetTool } from './tools/git-reset.js';
import { createPatchFileTool } from './tools/patch-file.js';
import { createTestRunnerTool } from './tools/test-runner.js';
import { buildGitContextForPrompt } from './core/git-context.js';
import { createFindSymbolTool } from './tools/find-symbol.js';
import { SessionManager } from './core/session.js';
import { scanProject, formatProjectContext } from './core/project-scanner.js';
import { REPL, createTerminalCallbacks } from './cli/repl.js';
import { MCPClientManager } from './mcp/client.js';
import { discoverMCPServers } from './mcp/discovery.js';
import { Compactor } from './core/compactor.js';
import { EditTracker } from './core/edit-tracker.js';
import { MemoryManager } from './core/memory.js';
import { ConversationManager } from './core/conversation.js';
import { InitWizard } from './core/init-wizard.js';
import { CostTracker } from './core/cost-tracker.js';
import { BackgroundTaskManager } from './core/background-tasks.js';
import { CodeIndexer } from './core/code-indexer.js';
import type { CodeIndex } from './core/code-indexer.js';
import { readStdinPipe, createNonInteractiveCallbacks } from './cli/non-interactive.js';
import { AIBehaviorTracker } from './core/ai-behavior-tracker.js';
import { LogManager, LogLevel } from './core/structured-logger.js';
import { PluginManager } from './core/plugin-system.js';
import { ModelRouter } from './llm/model-router.js';
import { AutoUpdater } from './core/auto-updater.js';
import { CircuitBreakerRegistry } from './core/circuit-breaker.js';
import { TokenAnalytics } from './core/token-analytics.js';
import { ErrorRecoveryManager } from './core/tool-error-recovery.js';
import { AdaptiveTimeoutManager } from './core/adaptive-timeout.js';
import { ToolFallbackManager } from './core/tool-fallback.js';
import { PerformanceProfiler } from './core/performance-profiler.js';
import { AuditLogger } from './core/audit-logger.js';
import { RateLimiter } from './core/rate-limiter.js';
import { getRecommendedMaxTokens, getModelContextConfig } from './core/model-context-limits.js';

// 初始化全局日志系统（写入 ~/.my-agent/logs/agent.log）
LogManager.getInstance().initialize({
  level: process.env.LOG_LEVEL === 'debug' ? LogLevel.DEBUG : LogLevel.INFO,
  enableConsole: process.env.LOG_CONSOLE === 'true',
});

const program = new Command();

program
  .name('my-agent')
  .description('终端 AI 编程助手 - 类 Claude Code 的实现')
  .version('0.1.0')
  .option('-p, --provider <name>', 'LLM Provider 名称', 'kimi')
  .option('--model <name>', '模型名称')
  .option('-m, --message <text>', '非交互模式：执行一次后退出')
  .option('-k, --api-key <key>', 'API Key')
  .option('-u, --base-url <url>', 'API Base URL')
  .option('--auto-approve', '自动批准中等风险操作', false)
  .option('--pipe', '管道模式：纯文本输出，适合脚本集成', false)
  .option('--max-iterations <n>', '最大工具调用迭代次数', '50')
  .option('--no-parallel-tools', '禁用并发工具执行（弱模型兼容模式）', false)
  .option('--resume [sessionId]', '恢复上次会话或指定会话 ID')
  .action(async (options) => {
    try {
      await main(options);
    } catch (error) {
      const err = error as Error;
      // 针对不同错误类型给出不同的友好提示
      if (err.name === 'ConfigValidationError') {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ 配置错误\n`));
        // eslint-disable-next-line no-console
        console.error(chalk.yellow(`  ${err.message}`));
        // eslint-disable-next-line no-console
        console.error(chalk.dim(`\n  提示：运行 my-agent 后使用 /init 重新配置，或手动编辑 ~/.my-agent/config.json\n`));
      } else if (err.message.includes('API Key')) {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ ${err.message}\n`));
      } else {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ 启动失败: ${err.message}`));
        // eslint-disable-next-line no-console
        console.error(chalk.dim(`\n  如果问题持续出现，请尝试：`));
        // eslint-disable-next-line no-console
        console.error(chalk.dim(`    1. 检查网络连接`));
        // eslint-disable-next-line no-console
        console.error(chalk.dim(`    2. 运行 my-agent 后使用 /doctor 诊断`));
        // eslint-disable-next-line no-console
        console.error(chalk.dim(`    3. 删除 ~/.my-agent/config.json 重新配置\n`));
      }
      process.exit(1);
    }
  });

program.parse();

/** 创建工具注册中心 */
function createToolRegistry(
  workingDir: string,
  editTracker: EditTracker,
  backgroundTaskManager?: BackgroundTaskManager,
  codeIndexer?: CodeIndexer,
): ToolRegistry {
  const toolRegistry = new ToolRegistry();
  toolRegistry.register(createReadFileTool(workingDir));
  toolRegistry.register(createWriteFileTool(workingDir, editTracker));
  toolRegistry.register(createExecCommandTool({ workingDir, backgroundTaskManager }));
  toolRegistry.register(createSystemShellTool({ backgroundTaskManager }));
  toolRegistry.register(createSearchFilesTool(workingDir));
  toolRegistry.register(createListDirTool(workingDir));
  toolRegistry.register(createApplyDiffTool(workingDir, editTracker));
  toolRegistry.register(createWebFetchTool());
  toolRegistry.register(createGitStatusTool(workingDir));
  toolRegistry.register(createGitDiffTool(workingDir));
  toolRegistry.register(createGitLogTool(workingDir));
  toolRegistry.register(createGitCommitTool(workingDir));
  toolRegistry.register(createGlobFilesTool(workingDir));
  toolRegistry.register(createMoveFileTool(workingDir, editTracker));
  toolRegistry.register(createDeleteFileTool(workingDir, editTracker));
  toolRegistry.register(createDirectoryTool(workingDir));
  toolRegistry.register(createGitBranchTool(workingDir));
  toolRegistry.register(createGitCheckoutTool(workingDir));
  toolRegistry.register(createGitPushTool(workingDir));
  toolRegistry.register(createGitPullTool(workingDir));
  toolRegistry.register(createGitStashTool(workingDir));
  toolRegistry.register(createGitResetTool(workingDir));
  toolRegistry.register(createPatchFileTool(workingDir, editTracker));
  toolRegistry.register(createTestRunnerTool(workingDir));
  // find_symbol 依赖代码索引器，仅在索引器存在时注册
  if (codeIndexer) {
    toolRegistry.register(createFindSymbolTool(workingDir, codeIndexer));
  }
  return toolRegistry;
}

/** 创建 AgentLoop 实例 */
/** 根据配置创建 LLM Provider（消除重复的 Anthropic/OpenAI 分支逻辑） */
function createProvider(cfg: {
  apiKey: string;
  baseURL: string;
  model: string;
  type?: string;
  enableThinking?: boolean;
  thinkingBudget?: number;
}) {
  return cfg.type === 'anthropic'
    ? new AnthropicProvider({
        apiKey: cfg.apiKey,
        defaultModel: cfg.model,
        baseURL: cfg.baseURL,
        enableThinking: cfg.enableThinking,
        thinkingBudget: cfg.thinkingBudget,
        enablePromptCaching: true,
      })
    : new OpenAICompatProvider({
        apiKey: cfg.apiKey,
        baseURL: cfg.baseURL,
        defaultModel: cfg.model,
      });
}

function createAgentLoopInstance(opts: {
  providerConfig: { apiKey: string; baseURL: string; model: string; type?: string; enableThinking?: boolean; thinkingBudget?: number };
  maxIterations: number;
  allowParallelTools?: boolean;
  toolRegistry: ToolRegistry;
  contextManager: ContextManager;
  permissionChecker: PermissionChecker;
  callbacks: AgentCallbacks;
  costTracker?: CostTracker;
  behaviorTracker?: AIBehaviorTracker;
  circuitBreaker?: CircuitBreakerRegistry;
  tokenAnalytics?: TokenAnalytics;
  errorRecoveryManager?: ErrorRecoveryManager;
  adaptiveTimeout?: AdaptiveTimeoutManager;
  toolFallback?: ToolFallbackManager;
}): AgentLoop {
  const provider = createProvider(opts.providerConfig);

  return new AgentLoop({
    config: {
      provider,
      model: opts.providerConfig.model,
      maxIterations: opts.maxIterations,
      useStreaming: true,
      allowParallelTools: opts.allowParallelTools,
    },
    toolRegistry: opts.toolRegistry,
    contextManager: opts.contextManager,
    permissionChecker: opts.permissionChecker,
    callbacks: opts.callbacks,
    costTracker: opts.costTracker,
    behaviorTracker: opts.behaviorTracker,
    circuitBreaker: opts.circuitBreaker,
    tokenAnalytics: opts.tokenAnalytics,
    errorRecoveryManager: opts.errorRecoveryManager,
    adaptiveTimeout: opts.adaptiveTimeout,
    toolFallback: opts.toolFallback,
  });
}

const mainLogger = LogManager.getInstance().getLogger('Main');

async function main(cliOptions: Record<string, string | boolean | undefined>) {
  // 判断运行模式
  const messageArg = cliOptions.message as string | undefined;
  const isPipeMode = cliOptions.pipe === true;

  // 尝试读取 stdin 管道输入（非 TTY 时）
  let stdinInput: string | null = null;
  if (!messageArg && !process.stdin.isTTY) {
    stdinInput = await readStdinPipe();
  }

  const nonInteractiveMessage = messageArg || stdinInput;
  const isNonInteractive = !!nonInteractiveMessage;

  // 0. 检查是否需要初始化（非交互模式跳过向导）
  if (!isNonInteractive && InitWizard.needsInit()) {
    // eslint-disable-next-line no-console
    console.log(chalk.bold.cyan('\n  🔧 首次使用，启动初始化向导...\n'));
    const wizard = new InitWizard({ workingDir: process.cwd() });
    try {
      const result = await wizard.run();
      // eslint-disable-next-line no-console
      console.log(chalk.green(`\n  ✓ 配置完成！Provider: ${result.provider}, Model: ${result.model}\n`));
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(chalk.red(`  初始化失败: ${(error as Error).message}`));
      // eslint-disable-next-line no-console
      console.log(chalk.dim('  你也可以通过设置环境变量 LLM_API_KEY 来跳过向导\n'));
      process.exit(1);
    }
  }

  // 1. 加载配置
  const config = loadConfig({
    provider: cliOptions.provider as string | undefined,
    model: cliOptions.model as string | undefined,
    apiKey: cliOptions.apiKey as string | undefined,
    baseUrl: cliOptions.baseUrl as string | undefined,
    autoApprove: cliOptions.autoApprove as boolean | undefined,
    maxIterations: cliOptions.maxIterations
      ? parseInt(cliOptions.maxIterations as string, 10)
      : undefined,
    // commander 把 --no-parallel-tools 转为 parallelTools: false
    noParallelTools: cliOptions.parallelTools === false,
  });

  // 2. 获取当前 Provider 配置
  const providerConfig = getActiveProviderConfig(config);

  // 3. 初始化工具注册中心
  const workingDir = process.cwd();
  const editTracker = new EditTracker();
  const backgroundTaskManager = new BackgroundTaskManager();
  // codeIndexer 在此处先创建，以便 find_symbol 工具可以使用
  const codeIndexer = new CodeIndexer({ workingDir });
  const toolRegistry = createToolRegistry(workingDir, editTracker, backgroundTaskManager, codeIndexer);

  // 3.5 MCP: 发现并连接 MCP Server，将远程工具注册到 ToolRegistry
  const mcpManager = new MCPClientManager();
  const mcpServerConfigs = await discoverMCPServers(workingDir);

  // 辅助函数：非 pipe 模式才打印日志
  const log = (msg: string) => {
    if (!isPipeMode) {
      // eslint-disable-next-line no-console
      console.log(msg);
    }
  };
  if (mcpServerConfigs.length > 0) {
    log(chalk.dim(`  MCP: 发现 ${mcpServerConfigs.length} 个 Server...`));

    for (const serverConfig of mcpServerConfigs) {
      try {
        const tools = await mcpManager.connect(serverConfig);
        for (const tool of tools) {
          toolRegistry.register(tool);
        }
        log(chalk.green(`  ✓ MCP: ${serverConfig.name} (${tools.length} 个工具)`));
      } catch (error) {
        log(chalk.yellow(`  ⚠ MCP: ${serverConfig.name} 连接失败 - ${(error as Error).message}`));
      }
    }
  }

  // 3.6 加载插件
  const pluginManager = new PluginManager({ toolRegistry, workingDir });
  try {
    const loadedPlugins = await pluginManager.loadAll();
    const activePlugins = loadedPlugins.filter((p) => p.status === 'active');
    if (activePlugins.length > 0) {
      log(chalk.green(`  ✓ 插件: ${activePlugins.map((p) => p.name).join(', ')} (${activePlugins.reduce((sum, p) => sum + p.tools.length, 0)} 个工具)`));
    }
    const errorPlugins = loadedPlugins.filter((p) => p.status === 'error');
    for (const p of errorPlugins) {
      log(chalk.yellow(`  ⚠ 插件 ${p.name} 加载失败: ${p.error}`));
    }
  } catch {
    // 插件加载失败不阻塞启动
  }

  // 3.7 初始化智能模型路由器
  const modelRouter = new ModelRouter({
    enabled: false, // 默认关闭，用户可通过 /route on 启用
    preference: 'balanced',
  });

  // 3.8 初始化自动更新器（后台异步检查，不阻塞启动）
  const autoUpdater = new AutoUpdater();

  // 3.9 初始化断路器注册表（工具级别的故障隔离）
  const circuitBreaker = new CircuitBreakerRegistry({
    defaults: { failureThreshold: 5, resetTimeoutMs: 60_000 },
    overrides: {
      // 网络工具更宽容
      web_fetch: { failureThreshold: 3, resetTimeoutMs: 30_000 },
    },
  });

  // 3.10 初始化 Token 分析器
  const tokenAnalytics = new TokenAnalytics();

  // 3.11 初始化错误恢复管理器（工具执行的智能重试与错误分类）
  const errorRecoveryManager = new ErrorRecoveryManager({
    maxHistorySize: 100,
    retryOptions: {
      maxRetries: 2,
      initialDelayMs: 1000,
      maxDelayMs: 10_000,
      backoffMultiplier: 2,
      jitter: true,
    },
  });

  // 3.12 初始化自适应超时管理器（基于历史执行时间动态调整工具超时）
  const adaptiveTimeout = new AdaptiveTimeoutManager();

  // 3.13 初始化工具降级策略管理器（工具失败时的优雅降级）
  const toolFallback = new ToolFallbackManager();

  // 3.14 初始化性能 Profiler
  const performanceProfiler = new PerformanceProfiler();

  // 3.15 初始化审计日志
  const auditLogger = new AuditLogger();
  auditLogger.log('session_start', `会话启动: ${config.provider}/${providerConfig.model}`);

  // 3.16 初始化速率限制器
  const rateLimiter = new RateLimiter();

  // 4. 初始化记忆管理器
  const memoryManager = new MemoryManager({ workingDir });
  let memoryContent: string | undefined;
  try {
    const memory = await memoryManager.loadMemory();
    if (memory) {
      memoryContent = memory;
      log(chalk.dim('  MEMORY.md: 已加载'));
    }
  } catch {
    // 加载失败不阻塞启动
  }

  // 5. 扫描项目结构并构建 System Prompt
  let projectContext: string | undefined;
  try {
    const projectInfo = await scanProject(workingDir, { maxDepth: 3, maxFiles: 300 });
    projectContext = formatProjectContext(projectInfo);
    log(chalk.dim(`  项目: ${projectInfo.name} (${projectInfo.type})`));
  } catch {
    // 扫描失败不阻塞启动
  }

  // 5.5 Git 上下文感知
  const gitContext = buildGitContextForPrompt(workingDir);
  if (gitContext) {
    log(chalk.dim('  Git: 已检测仓库状态'));
  }

  // 5.6 代码库索引（已在步骤 3 初始化，交互模式下后台异步构建，不阻塞启动）
  let indexContext: string | undefined;
  let indexedFiles = 0;
  let indexedSymbols = 0;

  /**
   * 构建 System Prompt（可重用，用于 /memory reload 和分支切换）。
   * @param branchMemory 当前分支的专属记忆（可选），切换分支时传入新分支的记忆
   */
  const buildCurrentSystemPrompt = async (branchMemory?: string): Promise<string> => {
    const freshMemory = await memoryManager.loadMemory();
    // 每次重建时刷新 Git 上下文（反映最新的工作区状态）
    const freshGitContext = buildGitContextForPrompt(workingDir);
    return buildSystemPrompt({
      workingDir,
      projectContext,
      memoryContent: freshMemory ?? undefined,
      indexContext,
      branchMemory: branchMemory ?? undefined,
      gitContext: freshGitContext,
    });
  };

  const systemPrompt = buildSystemPrompt({ workingDir, projectContext, memoryContent, indexContext, gitContext });
  const initialMaxTokens = getRecommendedMaxTokens(providerConfig.model);
  const contextManager = new ContextManager({
    systemPrompt,
    maxTokens: initialMaxTokens,
  });
  log(chalk.dim(`  上下文窗口: ${getModelContextConfig(providerConfig.model).maxContextTokens.toLocaleString()} tokens (maxTokens=${initialMaxTokens.toLocaleString()})`));

  // 6. 初始化会话管理器 & 恢复会话（仅交互模式）
  const sessionManager = new SessionManager();
  let sessionId: string | undefined;

  if (!isNonInteractive && cliOptions.resume !== undefined) {
    const resumeValue = cliOptions.resume;

    if (typeof resumeValue === 'string' && resumeValue.length > 0) {
      sessionId = resumeValue;
    } else {
      sessionId = (await sessionManager.getLastSessionId()) ?? undefined;
    }

    if (sessionId) {
      const sessionData = await sessionManager.load(sessionId);
      if (sessionData) {
        for (const msg of sessionData.messages) {
          contextManager.addMessage(msg);
        }
        log(chalk.green(`  ✓ 已恢复会话: ${sessionData.title}`));
        log(chalk.dim(`    ID: ${sessionId}, ${sessionData.messageCount} 条消息`));
      } else {
        log(chalk.yellow(`  ⚠ 未找到会话: ${sessionId}`));
        sessionId = undefined;
      }
    } else {
      log(chalk.yellow('  ⚠ 没有可恢复的会话'));
    }
  }

  if (!sessionId) {
    sessionId = sessionManager.generateId();
  }

  // 7. 初始化权限检查器 & 创建回调
  const permissionChecker = new PermissionChecker(config.autoApprove);

  // 8. 创建 CostTracker + AI 行为追踪器（需要在创建 callbacks 前初始化）
  const costTracker = new CostTracker();
  const behaviorTracker = new AIBehaviorTracker();

  const callbacks = isNonInteractive
    ? createNonInteractiveCallbacks({ pipeMode: isPipeMode })
    : createTerminalCallbacks(workingDir, behaviorTracker, permissionChecker);

  permissionChecker.setConfirmCallback(callbacks.onPermissionRequest);

  // 交互模式下注入 token 阈值回调：触发时通过 repl.triggerAutoCompact() 推送提示
  // repl 实例在下方创建，这里用一个闭包延迟引用
  let replInstance: REPL | null = null;
  if (!isNonInteractive) {
    callbacks.onTokenThreshold = (usagePercent, estimatedTokens, maxTokens) => {
      replInstance?.triggerAutoCompact(usagePercent, estimatedTokens, maxTokens);
    };
  }

  // 9. 创建 Agent Loop
  const agentLoop = createAgentLoopInstance({
    providerConfig,
    maxIterations: config.maxIterations,
    allowParallelTools: config.allowParallelTools,
    toolRegistry,
    contextManager,
    permissionChecker,
    callbacks,
    costTracker,
    behaviorTracker,
    circuitBreaker,
    tokenAnalytics,
    errorRecoveryManager,
    adaptiveTimeout,
    toolFallback,
  });

  // ══════════════════════════════════════════════════════════════
  //  非交互模式：单次执行后退出
  // ══════════════════════════════════════════════════════════════
  if (isNonInteractive) {
    log(chalk.dim(`  Provider: ${config.provider} | Model: ${providerConfig.model}`));
    log(chalk.dim(`  模式: 非交互${isPipeMode ? ' (pipe)' : ''}`));

    try {
      await agentLoop.run(nonInteractiveMessage!);
      // 确保管道模式输出以换行结尾
      if (isPipeMode) {
        process.stdout.write('\n');
      }
      await mcpManager.disconnectAll();
      process.exit(0);
    } catch (error) {
      if (isPipeMode) {
        // eslint-disable-next-line no-console
        console.error((error as Error).message);
      } else {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ 执行失败: ${(error as Error).message}`));
      }
      await mcpManager.disconnectAll();
      process.exit(1);
    }
    return; // TypeScript flow control
  }

  // ══════════════════════════════════════════════════════════════
  //  交互模式：启动 REPL
  // ══════════════════════════════════════════════════════════════

  // 创建 Compactor（复用 createProvider 消除重复的 Provider 初始化代码）
  const compactorProvider = createProvider(providerConfig);
  const compactor = new Compactor({
    provider: compactorProvider,
    model: providerConfig.model,
  });

  // 启动信息（简化为一行，详细信息在 Welcome Banner 中展示）
  log(chalk.dim(`  启动中... ${config.provider}/${providerConfig.model}`));

  // Model 切换回调（同 Provider，仅切换 model 名）
  const onModelSwitch = async (modelName: string): Promise<AgentLoop | null> => {
    const newProviderConfig = {
      apiKey: providerConfig.apiKey,
      baseURL: providerConfig.baseURL,
      model: modelName,
    };
    try {
      // 自动适应新模型的上下文窗口
      const newMaxTokens = getRecommendedMaxTokens(modelName);
      contextManager.setMaxTokens(newMaxTokens);

      const newAgentLoop = createAgentLoopInstance({
        providerConfig: newProviderConfig,
        maxIterations: config.maxIterations,
        allowParallelTools: config.allowParallelTools,
        toolRegistry,
        contextManager,
        permissionChecker,
        callbacks,
        costTracker,
        behaviorTracker,
        circuitBreaker,
        tokenAnalytics,
        errorRecoveryManager,
      });
      return newAgentLoop;
    } catch {
      return null;
    }
  };

  // Provider 切换回调
  const onProviderSwitch = async (providerName: string): Promise<{ agentLoop: AgentLoop; model: string } | null> => {
    const builtin = BUILTIN_PROVIDERS[providerName];
    if (!builtin) return null;

    const persisted = loadPersistedConfig();
    const persistedProvider = persisted.providers?.[providerName];
    const apiKey = persistedProvider?.apiKey ?? process.env.LLM_API_KEY ?? '';

    if (!apiKey && providerName !== 'local') {
      return null;
    }

    const newProviderConfig = {
      apiKey: apiKey || 'ollama',
      baseURL: builtin.baseURL,
      model: builtin.model,
    };

    // 自动适应新 Provider 默认模型的上下文窗口
    const newMaxTokens = getRecommendedMaxTokens(builtin.model);
    contextManager.setMaxTokens(newMaxTokens);

    const newAgentLoop = createAgentLoopInstance({
      providerConfig: newProviderConfig,
      maxIterations: config.maxIterations,
      allowParallelTools: config.allowParallelTools,
      toolRegistry,
      contextManager,
      permissionChecker,
      callbacks,
      costTracker,
      behaviorTracker,
      circuitBreaker,
      tokenAnalytics,
      errorRecoveryManager,
    });

    return { agentLoop: newAgentLoop, model: newProviderConfig.model };
  };

  // 初始化命名对话管理器
  const conversationManager = new ConversationManager();

  // 创建初始化向导（供 /init 命令使用）
  const initWizard = new InitWizard({ workingDir, memoryManager });

  // 构建启动上下文（供 Welcome Banner 使用）
  const activePlugins = pluginManager.getLoadedPlugins().filter((p) => p.status === 'active');
  const startupContext = {
    provider: config.provider,
    toolCount: toolRegistry.size,
    mcpServerCount: mcpManager.connectedCount,
    hasMemory: !!memoryContent,
    indexedFiles: indexedFiles > 0 ? indexedFiles : undefined,
    indexedSymbols: indexedSymbols > 0 ? indexedSymbols : undefined,
    pluginCount: activePlugins.length > 0 ? activePlugins.length : undefined,
    modelRouterEnabled: modelRouter.getConfig().enabled,
  };

  // 5.6 后台异步构建代码库索引，完成后启动增量 watcher
  // queueMessage 在 REPL onReady 后被替换为真正的入队函数，
  // 避免直接 console.log 打断 readline prompt 导致双重重绘
  let queueMessage: (msg: string) => void = log; // 启动前 fallback 直接打印

  /**
   * 当文件 watcher 检测到变化、增量更新索引后调用。
   * 刷新 indexContext 并更新 System Prompt，让 AI 感知到最新代码结构。
   */
  const onIndexChange = (updatedIndex: CodeIndex) => {
    indexContext = CodeIndexer.formatIndexContext(updatedIndex);
    indexedFiles = updatedIndex.totalFiles;
    indexedSymbols = updatedIndex.totalSymbols;
    // 静默刷新 System Prompt（不打扰用户）
    buildCurrentSystemPrompt().then((newPrompt) => {
      contextManager.setSystemPrompt(newPrompt);
    }).catch((err) => {
      mainLogger.warn('onIndexChange: System Prompt 刷新失败', { error: (err as Error).message });
    });
  };

  codeIndexer.buildIndex().then((index) => {
    if (index.totalSymbols > 0) {
      indexContext = CodeIndexer.formatIndexContext(index);
      indexedFiles = index.totalFiles;
      indexedSymbols = index.totalSymbols;
      // 通过 queueMessage 入队，等 REPL 下次显示 prompt 前统一输出
      queueMessage(chalk.dim(`  ⚡ 代码索引就绪: ${indexedFiles} 个文件, ${indexedSymbols} 个符号`));
      // 异步刷新 System Prompt（索引完成后更新上下文）
      buildCurrentSystemPrompt().then((newPrompt) => {
        contextManager.setSystemPrompt(newPrompt);
      }).catch((err) => {
        mainLogger.warn('索引完成后 System Prompt 刷新失败', { error: (err as Error).message });
      });
    }
    // 首次构建完成后启动增量 watcher（仅交互模式）
    codeIndexer.startWatching(onIndexChange);
  }).catch((err) => {
    mainLogger.warn('代码索引构建失败', { error: (err as Error).message });
  });

  // 后台检查更新（非阻塞）
  autoUpdater.checkForUpdate().then((updateResult) => {
    const notice = autoUpdater.formatUpdateNotice(updateResult);
    if (notice) {
      queueMessage(chalk.cyan(notice));
    }
  }).catch((err) => {
    mainLogger.debug('自动更新检查失败', { error: (err as Error).message });
  });

  // 启动 REPL（并将实例注入 onTokenThreshold 闭包，使阈值回调可路由到 repl）
  const repl = new REPL({
    agentLoop,
    onClear: () => contextManager.clear(),
    contextManager,
    sessionManager,
    sessionId,
    model: providerConfig.model,
    onModelSwitch,
    onProviderSwitch,
    mcpManager,
    compactor,
    editTracker,
    memoryManager,
    onRebuildSystemPrompt: buildCurrentSystemPrompt,
    conversationManager,
    initWizard,
    costTracker,
    backgroundTaskManager,
    codeIndexer,
    startupContext,
    pluginManager,
    modelRouter,
    autoUpdater,
    circuitBreaker,
    tokenAnalytics,
    performanceProfiler,
    auditLogger,
    rateLimiter,
    onReady: (fn) => { queueMessage = fn; },
  });
  replInstance = repl; // 注入引用，使 onTokenThreshold 回调可以调用 repl.triggerAutoCompact()

  await repl.start();

  // REPL 结束后停止文件监听器 + 卸载插件 + 断开所有 MCP Server
  codeIndexer.stopWatching();
  await pluginManager.unloadAll();
  await mcpManager.disconnectAll();
}

// 导出公共 API
export { AIBehaviorTracker, AIActionType, ActionPriority } from './core/ai-behavior-tracker.js';
export { AIMonitorAnalyzer } from './core/ai-monitor-analyzer.js';
export { MonitorCommand } from './cli/commands/monitor-command.js';
