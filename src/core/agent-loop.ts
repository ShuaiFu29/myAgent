/**
 * Agent Loop 核心引擎
 *
 * 实现 ReAct 范式的主循环：用户消息 → LLM 调用 → 工具执行 → 结果反馈 → 循环。
 */

import type {
  AgentCallbacks,
  AgentLoopConfig,
  ChatRequest,
  ChatResponse,
  Message,
  MessageContent,
  StreamChunk,
  ToolCall,
  ToolExecuteResult,
} from './types.js';
import { LLMError, PermissionLevel } from './types.js';
import type { Tool } from './types.js';
import type { ToolRegistry } from '../tools/registry.js';
import type { ContextManager } from './context-manager.js';
import type { PermissionChecker } from './permission.js';
import { withRetry, RATE_LIMIT_RETRY_CONFIG } from './retry.js';
import type { RetryConfig } from './retry.js';
import type { CostTracker } from './cost-tracker.js';
import type { SkillRegistry } from './skill.js';
import type { SkillExecutor } from './skill-executor.js';
import { type AIBehaviorTracker, AIActionType, ActionPriority } from './ai-behavior-tracker.js';
import { ToolCache } from './tool-cache.js';
import { ToolTimeoutController } from './tool-timeout.js';
import { ErrorRecoveryManager } from './tool-error-recovery.js';
import { getLogger, type StructuredLogger } from './structured-logger.js';
import { type CircuitBreakerRegistry, CircuitOpenError } from './circuit-breaker.js';
import type { TokenAnalytics } from './token-analytics.js';
import type { AdaptiveTimeoutManager } from './adaptive-timeout.js';
import type { ToolFallbackManager } from './tool-fallback.js';

/** 工具结果超过此长度时自动截断（字符数） */
const TOOL_RESULT_MAX_CHARS = 20_000;
/** 截断后保留的头部内容长度（字符数） */
const TOOL_RESULT_HEAD_CHARS = 8_000;
/** 截断后保留的尾部内容长度（字符数） */
const TOOL_RESULT_TAIL_CHARS = 4_000;

/**
 * 对过长的工具结果进行截断，保留头尾并插入摘要提示。
 * 这可以防止单个工具输出消耗大量 context token。
 */
function truncateToolResult(content: string, toolName: string): string {
  if (content.length <= TOOL_RESULT_MAX_CHARS) return content;

  const head = content.slice(0, TOOL_RESULT_HEAD_CHARS);
  const tail = content.slice(-TOOL_RESULT_TAIL_CHARS);
  const omitted = content.length - TOOL_RESULT_HEAD_CHARS - TOOL_RESULT_TAIL_CHARS;

  return (
    head +
    `\n\n[... 工具 ${toolName} 输出过长，已省略中间 ${omitted} 个字符 (共 ${content.length} 字符) ...]\n\n` +
    tail
  );
}

export interface AgentLoopDeps {
  config: AgentLoopConfig;
  toolRegistry: ToolRegistry;
  contextManager: ContextManager;
  permissionChecker: PermissionChecker;
  callbacks: AgentCallbacks;
  /** 可选的重试配置 */
  retryConfig?: Partial<RetryConfig>;
  /** 可选的成本追踪器 */
  costTracker?: CostTracker;
  /** 可选的 Skill 注册表 */
  skillRegistry?: SkillRegistry;
  /** 可选的 Skill 执行引擎 */
  skillExecutor?: SkillExecutor;
  /** 可选的 AI 行为追踪器 */
  behaviorTracker?: AIBehaviorTracker;
  /** 可选的工具缓存 */
  toolCache?: ToolCache;
  /** 可选的工具超时控制器 */
  toolTimeoutController?: ToolTimeoutController;
  /** 可选的错误恢复管理器 */
  errorRecoveryManager?: ErrorRecoveryManager;
  /** 可选的断路器注册表（工具级故障隔离） */
  circuitBreaker?: CircuitBreakerRegistry;
  /** 可选的 Token 使用分析器 */
  tokenAnalytics?: TokenAnalytics;
  /** 可选的自适应超时管理器（动态调整工具超时） */
  adaptiveTimeout?: AdaptiveTimeoutManager;
  /** 可选的工具降级策略管理器（工具失败时的优雅降级） */
  toolFallback?: ToolFallbackManager;
  /** 可选的结构化日志记录器 */
  logger?: StructuredLogger;
}

export class AgentLoop {
  private config: AgentLoopConfig;
  private toolRegistry: ToolRegistry;
  private contextManager: ContextManager;
  private permissionChecker: PermissionChecker;
  private callbacks: AgentCallbacks;
  private retryConfig: Partial<RetryConfig>;
  private costTracker?: CostTracker;
  private skillRegistry?: SkillRegistry;
  private skillExecutor?: SkillExecutor;
  private behaviorTracker?: AIBehaviorTracker;
  private toolCache?: ToolCache;
  private toolTimeoutController?: ToolTimeoutController;
  private errorRecoveryManager?: ErrorRecoveryManager;
  private circuitBreaker?: CircuitBreakerRegistry;
  private tokenAnalytics?: TokenAnalytics;
  private adaptiveTimeout?: AdaptiveTimeoutManager;
  private toolFallback?: ToolFallbackManager;
  private logger?: StructuredLogger;
  
  // 死循环检测
  private recentToolCalls: Array<{ toolName: string; params: string }> = [];
  private readonly LOOP_DETECTION_WINDOW = 10; // 检查最近 10 次工具调用（考虑到 LLM 可能一次返回多个 tool calls）
  private readonly LOOP_DETECTION_THRESHOLD = 3; // 如果相同工具调用出现 3 次以上，认为是死循环

  constructor(deps: AgentLoopDeps) {
    this.config = deps.config;
    this.toolRegistry = deps.toolRegistry;
    this.contextManager = deps.contextManager;
    this.permissionChecker = deps.permissionChecker;
    this.callbacks = deps.callbacks;
    this.retryConfig = deps.retryConfig ?? {};
    this.costTracker = deps.costTracker;
    this.skillRegistry = deps.skillRegistry;
    this.skillExecutor = deps.skillExecutor;
    this.behaviorTracker = deps.behaviorTracker;
    this.toolCache = deps.toolCache;
    this.toolTimeoutController = deps.toolTimeoutController;
    this.errorRecoveryManager = deps.errorRecoveryManager;
    this.circuitBreaker = deps.circuitBreaker;
    this.tokenAnalytics = deps.tokenAnalytics;
    this.adaptiveTimeout = deps.adaptiveTimeout;
    this.toolFallback = deps.toolFallback;
    this.logger = deps.logger ?? getLogger('AgentLoop');
  }

  /**
   * 执行一轮 Agent 交互
   *
   * @param userMessage - 用户输入的消息（支持纯文本或多模态 ContentPart[]）
   * @param signal - 可选的 AbortSignal，支持 Ctrl+C 中断
   */
  async run(userMessage: string | MessageContent, signal?: AbortSignal): Promise<void> {
    // 1. 追加用户消息到上下文
    this.contextManager.addMessage({
      role: 'user',
      content: userMessage ?? '',
    });

    // 1.5 记录用户消息到 Token 分析器
    if (this.tokenAnalytics) {
      const msgStr = typeof userMessage === 'string'
        ? userMessage
        : JSON.stringify(userMessage);
      // 粗略按字符数估算 token（精确计算会在 API usage 返回时统计）
      this.tokenAnalytics.recordMessage('user', Math.ceil(msgStr.length / 4));
    }

    this.logger?.info('Agent loop started', {
      model: this.config.model,
      maxIterations: this.config.maxIterations,
      toolCount: this.toolRegistry.getToolDefinitions().length,
    });

    // 记录是否已执行过工具（用于失败时的优雅降级）
    let hasExecutedTools = false;
    let lastToolSummary = '';

    try {
      // 2. 迭代循环
      for (let iteration = 0; iteration < this.config.maxIterations; iteration++) {
        // 检查是否被中断
        if (signal?.aborted) {
          this.contextManager.addMessage({
            role: 'assistant',
            content: '[请求被用户中断]',
          });
          this.callbacks.onComplete();
          return;
        }
        // 3. 调用 LLM（统一使用限流专用退避配置）
        let response: ChatResponse;
        try {
          response = await this.callLLM(signal);
        } catch (error) {
          // 工具已执行但后续 LLM 调用失败 → 优雅降级
          if (hasExecutedTools) {
            const errMsg = error instanceof LLMError && error.type === 'rate_limit'
              ? 'API 限流'
              : (error as Error).message;
            this.callbacks.onError(
              new Error(`工具已执行完成，但 AI 总结响应失败（${errMsg}）。工具执行结果见上方输出，您可以稍后继续对话。`),
            );
            // 将一条占位 assistant 消息加入上下文，使对话可以继续
            this.contextManager.addMessage({
              role: 'assistant',
              content: `[系统提示: 工具已执行完成。${lastToolSummary}由于 ${errMsg}，无法生成总结。请用户查看上方工具输出结果。]`,
            });
            this.callbacks.onComplete();
            return;
          }
          // 没执行过工具 → 正常抛出
          throw error;
        }

        // 3.5. 记录 token 用量
        if (this.costTracker && response.usage) {
          this.costTracker.recordUsage(this.config.model, response.usage);
        }

        // 3.6. 记录到 Token 分析器（多维度统计）
        if (this.tokenAnalytics && response.usage) {
          this.tokenAnalytics.recordApiCall(
            this.config.model,
            response.usage.prompt_tokens,
            response.usage.completion_tokens,
            response.tool_calls.length > 0,
          );
        }

        // 4. 将 assistant 消息追加到上下文
        const assistantMessage = this.buildAssistantMessage(response);
        this.contextManager.addMessage(assistantMessage);

        // 5. 检查是否有工具调用
        if (response.tool_calls.length === 0) {
          // 无工具调用 → 本轮结束
          this.callbacks.onComplete();
          return;
        }

        // 5.5 检测死循环（重复的工具调用）
        const loopDetection = this.detectInfiniteLoop(response.tool_calls);
        if (loopDetection.isLoop) {
          this.callbacks.onError(
            new Error(
              `检测到可能的死循环：工具 "${loopDetection.toolName}" 被重复调用 ${loopDetection.count} 次。` +
              `这通常表示 AI 陷入了重复的操作模式。请检查您的请求或尝试用不同的方式重新提问。`
            ),
          );
          this.callbacks.onComplete();
          return;
        }

        // 6. 执行工具并收集结果
        const { messages: toolMessages, executedCount, rejectedCount } =
          await this.executeToolCalls(response.tool_calls);

        // 7. 将工具结果追加到上下文
        for (const msg of toolMessages) {
          this.contextManager.addMessage(msg);
        }

        // 8. 如果所有工具都被用户拒绝 → 直接结束，不再浪费 API 调用
        if (rejectedCount > 0 && executedCount === 0) {
          this.contextManager.addMessage({
            role: 'assistant',
            content: '好的，操作已取消。如果您需要其他帮助，请继续提问。',
          });
          this.callbacks.onComplete();
          return;
        }

        // 标记已执行过工具（用于后续 LLM 调用失败时的优雅降级）
        if (executedCount > 0) {
          hasExecutedTools = true;
          lastToolSummary = response.tool_calls
            .map((tc) => tc.function.name)
            .join(', ') + ' 已完成。';
        }

        // 8. 检查上下文是否需要截断
        this.contextManager.truncateIfNeeded();

        // 9. Token 阈值检测：超过配置百分比时通知 REPL，由上层决定是否压缩
        this._checkTokenThreshold();
      }

      // 超过最大迭代次数
      this.logger?.warn('Agent loop reached max iterations', {
        maxIterations: this.config.maxIterations,
      });
      this.callbacks.onError(
        new Error(`达到最大迭代次数 (${this.config.maxIterations})，Agent 循环被强制停止`),
      );
      this.callbacks.onComplete();
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger?.error('Agent loop failed with unhandled error', err);
      this.callbacks.onError(err);
      this.callbacks.onComplete();
    }
  }

  /**
   * 检查 token 占用是否超过阈值，超过时触发 onTokenThreshold 回调。
   * 仅当 callbacks.onTokenThreshold 已注册且 tokenThresholdPercent > 0 时才检测。
   */
  private _checkTokenThreshold(): void {
    const threshold = this.config.tokenThresholdPercent ?? 80;
    if (threshold <= 0 || !this.callbacks.onTokenThreshold) return;

    const status = this.contextManager.getContextStatus();
    if (status.usagePercent >= threshold) {
      this.callbacks.onTokenThreshold(
        status.usagePercent,
        status.estimatedTokens,
        status.maxTokens,
      );
    }
  }

  /**
   * 检测是否陷入死循环（重复的工具调用）
   *
   * @returns { isLoop: boolean, toolName?: string, count?: number }
   */
  private detectInfiniteLoop(toolCalls: ToolCall[]): { isLoop: boolean; toolName?: string; count?: number } {
    // 记录当前工具调用
    for (const tc of toolCalls) {
      const toolName = tc.function.name;
      const params = tc.function.arguments;
      this.recentToolCalls.push({ toolName, params });
    }

    // 只保留最近 N 次调用
    if (this.recentToolCalls.length > this.LOOP_DETECTION_WINDOW) {
      this.recentToolCalls = this.recentToolCalls.slice(-this.LOOP_DETECTION_WINDOW);
    }

    // 检查是否有工具被重复调用
    const callCounts = new Map<string, number>();
    for (const call of this.recentToolCalls) {
      const key = `${call.toolName}:${call.params}`;
      callCounts.set(key, (callCounts.get(key) ?? 0) + 1);
    }

    // 如果某个工具调用出现 3 次以上，认为是死循环
    for (const [key, count] of callCounts.entries()) {
      if (count >= this.LOOP_DETECTION_THRESHOLD) {
        const toolName = key.split(':')[0];
        return { isLoop: true, toolName, count };
      }
    }

    return { isLoop: false };
  }

  /**
   * 调用 LLM（带自动重试，支持流式/非流式）
   * 始终使用 RATE_LIMIT_RETRY_CONFIG 作为退避基准，对任何限流错误都有足够的等待时间。
   */
  private async callLLM(signal?: AbortSignal): Promise<ChatResponse> {
    const messages = this.contextManager.getMessagesWithSystem();
    const tools = this.toolRegistry.getToolDefinitions();

    const request: ChatRequest = {
      model: this.config.model,
      messages,
      tools: tools.length > 0 ? tools : undefined,
    };

    const useStreaming = this.config.useStreaming !== false;

    // 通知开始思考
    this.callbacks.onThinkingStart?.();

    // 始终使用限流专用退避配置作为基础（限流时需要足够长的等待，普通错误也适用）
    const baseRetryConfig = { ...RATE_LIMIT_RETRY_CONFIG, ...this.retryConfig };

    const retryCallbacks = this.callbacks;
    const retryConfig = {
      ...baseRetryConfig,
      onRetry: (error: LLMError, attempt: number, delayMs: number) => {
        // 直接传 LLMError 本身，让 onError 回调能识别类型并展示详细信息
        // retryable=true 表示"正在重试中"，repl 侧可据此区分重试通知和最终失败
        const retryError = new LLMError(
          `LLM 请求失败 (${error.type})，第 ${attempt} 次重试，${Math.round(delayMs / 1000)}s 后重试...`,
          error.type,
          error.statusCode,
          true, // true = 重试通知（还会继续重试）；false = 最终失败
        );
        retryCallbacks.onError(retryError);
        this.retryConfig.onRetry?.(error, attempt, delayMs);
      },
    };

    if (useStreaming) {
      return this.callLLMStream(request, retryConfig, signal);
    }

    // 非流式调用
    const response = await withRetry(
      () => this.config.provider.chat(request),
      retryConfig,
      signal,
    );

    // 思考结束
    this.callbacks.onThinkingEnd?.();

    // 触发文本回调
    if (response.content) {
      this.callbacks.onTextChunk(response.content);
    }

    return response;
  }

  /** 流式调用 LLM */
  private async callLLMStream(
    request: ChatRequest,
    retryConfig: Partial<RetryConfig>,
    signal?: AbortSignal,
  ): Promise<ChatResponse> {
    let thinkingEnded = false;
    
    const response = await withRetry(async () => {
      const stream = this.config.provider.chatStream(request);
      let firstNormalChunkReceived = false;
      return collectStreamResponse(stream, (text, isThinking) => {
        if (isThinking) {
          // 思考内容：通过 onThinkingChunk 回调流式展示（不进入上下文）
          this.callbacks.onThinkingChunk?.(text);
          return;
        }
        // 普通文本 chunk：首次收到时结束 thinking 状态
        if (!firstNormalChunkReceived) {
          firstNormalChunkReceived = true;
          thinkingEnded = true;
          this.callbacks.onThinkingEnd?.();
        }
        this.callbacks.onTextChunk(text);
      });
    }, retryConfig, signal);

    // 如果没有收到任何文本 chunk（纯 tool_calls 响应），也要结束思考
    // 但只在还没有结束过的情况下调用，避免重复
    if (!thinkingEnded) {
      this.callbacks.onThinkingEnd?.();
    }

    return response;
  }

  /** 将 ChatResponse 转为 Message */
  private buildAssistantMessage(response: ChatResponse): Message {
    const message: Message = {
      role: 'assistant',
      content: response.content,
    };

    if (response.tool_calls.length > 0) {
      message.tool_calls = response.tool_calls;
    }

    return message;
  }

  /** 工具执行结果（包含元信息） */
  private async executeToolCalls(toolCalls: ToolCall[]): Promise<{
    messages: Message[];
    /** 实际执行的工具数量 */
    executedCount: number;
    /** 被用户拒绝的工具数量 */
    rejectedCount: number;
  }> {
    // 并发执行条件：
    // 1. 配置允许并发（allowParallelTools !== false）
    // 2. 同时返回了 2 个以上工具调用
    // 3. 所有工具均为 SAFE 级别（不涉及文件写入、命令执行等副作用）
    const parallelAllowed = this.config.allowParallelTools !== false;
    const allSafe = toolCalls.length > 1 && toolCalls.every((tc) => {
      const tool = this.toolRegistry.get(tc.function.name);
      return tool && tool.permissionLevel === PermissionLevel.SAFE;
    });

    if (parallelAllowed && allSafe) {
      return this.executeToolCallsParallel(toolCalls);
    }
    return this.executeToolCallsSequential(toolCalls);
  }

  /** 顺序执行工具调用 */
  private async executeToolCallsSequential(toolCalls: ToolCall[]): Promise<{
    messages: Message[];
    executedCount: number;
    rejectedCount: number;
  }> {
    const messages: Message[] = [];
    let executedCount = 0;
    let rejectedCount = 0;

    for (const toolCall of toolCalls) {
      const { message, executed, rejected } = await this.executeSingleToolCall(toolCall);
      messages.push(message);
      executedCount += executed;
      rejectedCount += rejected;
    }

    return { messages, executedCount, rejectedCount };
  }

  /**
   * 并行执行工具调用（仅用于全部 SAFE 级别的工具）
   *
   * 设计要点：
   * - 使用 `onBatchToolStart`/`onBatchToolEnd` 批量回调，避免并发输出交错
   * - 单工具的 `onToolStart`/`onToolEnd` 在并发模式下被 suppress（由批量回调统一处理）
   * - 权限确认仍串行进行（SAFE 级别工具通常不需要确认，但保持健壮性）
   */
  private async executeToolCallsParallel(toolCalls: ToolCall[]): Promise<{
    messages: Message[];
    executedCount: number;
    rejectedCount: number;
  }> {
    // 先解析所有参数并做权限检查（串行，因为可能需要用户交互）
    const prepared: Array<{
      toolCall: ToolCall;
      toolName: string;
      params: Record<string, unknown>;
      tool: Tool | undefined;
      parseError?: string;
      permissionDenied?: boolean;
    }> = [];
    for (const toolCall of toolCalls) {
      const toolName = toolCall.function.name;
      let params: Record<string, unknown>;

      try {
        params = JSON.parse(toolCall.function.arguments);
      } catch {
        prepared.push({
          toolCall,
          toolName,
          params: {},
          tool: undefined,
          parseError: `错误: 工具参数 JSON 解析失败 - ${toolCall.function.arguments}`,
        });
        continue;
      }

      const tool = this.toolRegistry.get(toolName);
      if (!tool) {
        prepared.push({
          toolCall,
          toolName,
          params,
          tool: undefined,
          parseError: `错误: 未知的工具 "${toolName}"`,
        });
        continue;
      }

      // 权限检查（串行，SAFE 级别一般自动通过）
      const permitted = await this.permissionChecker.check(toolName, tool.permissionLevel, params);
      if (!permitted) {
        prepared.push({ toolCall, toolName, params, tool, permissionDenied: true });
        continue;
      }

      prepared.push({ toolCall, toolName, params, tool });
    }

    // 通知批量开始（过滤掉已失败的调用）
    const executableNames = prepared
      .filter((p) => !p.parseError && !p.permissionDenied && p.tool)
      .map((p) => p.toolName);

    if (executableNames.length > 0) {
      if (this.callbacks.onBatchToolStart) {
        this.callbacks.onBatchToolStart(executableNames);
      } else {
        // 降级：逐个调用 onToolStart（会交错，但至少不崩溃）
        for (const p of prepared) {
          if (!p.parseError && !p.permissionDenied && p.tool) {
            await this.callbacks.onToolStart(p.toolName, p.params);
          }
        }
      }
    }

    // 并行执行所有可执行的工具
    const batchResults = await Promise.all(
      prepared.map(async (p) => {
        if (p.parseError || p.permissionDenied || !p.tool) {
          return { p, result: null as ToolExecuteResult | null, durationMs: 0 };
        }
        const start = Date.now();
        let result: ToolExecuteResult;
        try {
          result = await p.tool.execute(p.params);
        } catch (error) {
          result = { success: false, content: `工具执行异常: ${(error as Error).message}` };
        }
        return { p, result, durationMs: Date.now() - start };
      }),
    );

    // 通知批量结束
    if (executableNames.length > 0) {
      const batchEndResults = batchResults
        .filter(({ result }) => result !== null)
        .map(({ p, result, durationMs }) => ({
          name: p.toolName,
          result: result!,
          durationMs,
        }));

      if (this.callbacks.onBatchToolEnd) {
        this.callbacks.onBatchToolEnd(batchEndResults);
      } else {
        // 降级：逐个调用 onToolEnd
        for (const { p, result, durationMs } of batchResults) {
          if (result !== null) {
            this.callbacks.onToolEnd(p.toolName, result, durationMs);
          }
        }
      }
    }

    // 组装 messages
    const messages: Message[] = [];
    let executedCount = 0;
    let rejectedCount = 0;

    for (const { p, result } of batchResults) {
      if (p.parseError) {
        messages.push({
          role: 'tool',
          tool_call_id: p.toolCall.id,
          content: p.parseError,
        });
      } else if (p.permissionDenied) {
        messages.push({
          role: 'tool',
          tool_call_id: p.toolCall.id,
          content: `操作被用户拒绝: ${p.toolName}`,
        });
        rejectedCount++;
      } else if (!p.tool) {
        messages.push({
          role: 'tool',
          tool_call_id: p.toolCall.id,
          content: `错误: 未知的工具 "${p.toolName}"`,
        });
      } else {
        const toolContent = truncateToolResult(result!.content, p.toolName);
        messages.push({
          role: 'tool',
          tool_call_id: p.toolCall.id,
          content: toolContent,
        });
        executedCount++;
      }
    }

    return { messages, executedCount, rejectedCount };
  }

  /** 执行单个工具调用 */
  private async executeSingleToolCall(toolCall: ToolCall): Promise<{
    message: Message;
    executed: number;
    rejected: number;
  }> {
    const toolName = toolCall.function.name;
    let params: Record<string, unknown>;

    try {
      params = JSON.parse(toolCall.function.arguments);
    } catch {
      return {
        message: {
          role: 'tool',
          tool_call_id: toolCall.id,
          content: `错误: 工具参数 JSON 解析失败 - ${toolCall.function.arguments}`,
        },
        executed: 0,
        rejected: 0,
      };
    }

    // 查找工具
    const tool = this.toolRegistry.get(toolName);
    if (!tool) {
      return {
        message: {
          role: 'tool',
          tool_call_id: toolCall.id,
          content: `错误: 未知的工具 "${toolName}"`,
        },
        executed: 0,
        rejected: 0,
      };
    }

    // 权限检查
    const permitted = await this.permissionChecker.check(
      toolName,
      tool.permissionLevel,
      params,
    );

    if (!permitted) {
      return {
        message: {
          role: 'tool',
          tool_call_id: toolCall.id,
          content: `操作被用户拒绝: ${toolName}`,
        },
        executed: 0,
        rejected: 1,
      };
    }

    // 执行工具（onToolStart 可能是异步的，如 diff 预览）
    await this.callbacks.onToolStart(toolName, params);

    let result: ToolExecuteResult;
    const startTime = Date.now();
    try {
      // 1. 尝试从缓存获取结果
      if (this.toolCache) {
        const cachedResult = this.toolCache.get(toolName, params);
        if (cachedResult) {
          this.logger?.debug(`Tool cache hit: ${toolName}`);
          result = cachedResult;
        } else {
          // 2. 执行工具（带超时和错误恢复）
          result = await this.executeToolWithEnhancements(tool, params);
          // 3. 缓存结果
          this.toolCache.set(toolName, params, result);
        }
      } else {
        // 没有缓存，直接执行
        result = await this.executeToolWithEnhancements(tool, params);
      }
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      // 尝试降级策略
      if (this.toolFallback) {
        const fallbackResult = this.toolFallback.tryFallback(err, toolName, params);
        if (fallbackResult) {
          this.logger?.info(`Tool fallback applied: ${toolName}`, { error: err.message });
          result = fallbackResult;
        } else if (err instanceof CircuitOpenError) {
          this.logger?.warn(`Circuit open for tool: ${toolName}`, { remainingMs: err.remainingMs });
          result = {
            success: false,
            content: `工具 "${toolName}" 因连续失败已被暂时禁用，将在 ${Math.ceil(err.remainingMs / 1000)} 秒后自动恢复。请尝试使用其他工具或稍后重试。`,
          };
        } else {
          this.logger?.error(`Tool execution failed: ${toolName}`, err);
          result = { success: false, content: `工具执行异常: ${err.message}` };
        }
      } else if (err instanceof CircuitOpenError) {
        // 断路器打开 → 向 LLM 返回友好提示，不作为严重错误
        this.logger?.warn(`Circuit open for tool: ${toolName}`, { remainingMs: err.remainingMs });
        result = {
          success: false,
          content: `工具 "${toolName}" 因连续失败已被暂时禁用，将在 ${Math.ceil(err.remainingMs / 1000)} 秒后自动恢复。请尝试使用其他工具或稍后重试。`,
        };
      } else {
        this.logger?.error(`Tool execution failed: ${toolName}`, err);
        result = { success: false, content: `工具执行异常: ${err.message}` };
      }
    }
    const durationMs = Date.now() - startTime;

    // 记录执行时间到自适应超时管理器
    if (this.adaptiveTimeout) {
      this.adaptiveTimeout.recordExecution(toolName, durationMs);
    }

    this.callbacks.onToolEnd(toolName, result, durationMs);

    // 记录操作到行为追踪器
    if (this.behaviorTracker) {
      const actionId = this.behaviorTracker.recordAction(
        AIActionType.TOOL_CALL,
        `调用工具: ${toolName}`,
        { toolName, params, durationMs },
        ActionPriority.MEDIUM,
      );
      this.behaviorTracker.updateActionResult(
        actionId,
        result.success,
        undefined,
        result.success ? undefined : result.content,
        durationMs,
      );
    }

    // 对超长工具结果进行截断，防止单个工具输出消耗大量 context token
    const toolContent = truncateToolResult(result.content, toolName);

    // 记录工具结果到 Token 分析器
    if (this.tokenAnalytics) {
      this.tokenAnalytics.recordMessage(
        'tool',
        Math.ceil(toolContent.length / 4),
        toolName,
        this.config.model,
      );
    }

    return {
      message: {
        role: 'tool',
        tool_call_id: toolCall.id,
        content: toolContent,
      },
      executed: 1,
      rejected: 0,
    };
  }

  /**
   * 执行工具（带断路器、超时和错误恢复）
   *
   * 执行链路：
   *   CircuitBreaker → ErrorRecovery（含重试） → Timeout → tool.execute()
   */
  private async executeToolWithEnhancements(
    tool: Tool,
    params: Record<string, unknown>,
  ): Promise<ToolExecuteResult> {
    const executeWithTimeout = async () => {
      if (this.toolTimeoutController) {
        // 如果有自适应超时，用它覆盖固定超时值
        if (this.adaptiveTimeout) {
          const adaptiveMs = this.adaptiveTimeout.getAdaptiveTimeout(tool.name);
          return this.toolTimeoutController.executeWithTimeout(
            tool.name,
            () => tool.execute(params),
            adaptiveMs,
          );
        }
        return this.toolTimeoutController.executeWithTimeout(
          tool.name,
          () => tool.execute(params),
        );
      }
      return tool.execute(params);
    };

    const executeWithRecovery = async () => {
      if (this.errorRecoveryManager) {
        return this.errorRecoveryManager.executeWithRecovery(
          tool.name,
          executeWithTimeout,
          (error, attempt, delayMs) => {
            this.logger?.warn(
              `Tool retry: ${tool.name} (attempt ${attempt}, delay ${delayMs}ms)`,
              { error: error.message },
            );
          },
        );
      }
      return executeWithTimeout();
    };

    // 最外层：断路器（快速拒绝已知故障工具，避免级联失败）
    if (this.circuitBreaker) {
      return this.circuitBreaker.execute(tool.name, executeWithRecovery);
    }

    return executeWithRecovery();
  }

 /**
  * 执行一个 Skill（如果 Skill 系统已初始化）
  *
  * @param skillId - Skill ID
  * @param parameters - Skill 参数
  * @returns Skill 执行结果
  */
 async executeSkill(skillId: string, parameters: Record<string, unknown>): Promise<{
   success: boolean;
   output: unknown;
   error?: string;
 }> {
   if (!this.skillExecutor || !this.skillRegistry) {
     return {
       success: false,
       output: null,
       error: 'Skill 系统未初始化'
     };
   }

   try {
     const result = await this.skillExecutor.execute(skillId, parameters);
     return {
       success: result.success,
       output: result.output,
       error: result.error
     };
   } catch (error) {
     return {
       success: false,
       output: null,
       error: (error as Error).message
     };
   }
 }

 /**
  * 获取所有可用的 Skill
  */
 getAvailableSkills() {
   if (!this.skillRegistry) {
     return [];
   }
   return this.skillRegistry.listSkills();
 }

 /**
  * 获取 Skill 详情
  */
 getSkillInfo(skillId: string) {
   if (!this.skillRegistry) {
     return null;
   }
   const skill = this.skillRegistry.getSkill(skillId);
   return skill ? skill.metadata : null;
 }
}

/**
 * 从流式响应中收集完整的 ChatResponse
 *
 * @param onTextChunk 文本/思考内容的回调，第二个参数 isThinking 指示是否为思考过程内容
 */
export async function collectStreamResponse(
  stream: AsyncIterable<StreamChunk>,
  onTextChunk?: (text: string, isThinking: boolean) => void,
): Promise<ChatResponse> {
  let content = '';
  const toolCallMap = new Map<
    number,
    { id: string; name: string; arguments: string }
  >();
  let finishReason: ChatResponse['finish_reason'] = null;
  let usage = undefined as ChatResponse['usage'];

  for await (const chunk of stream) {
    if (chunk.textDelta) {
      // thinking 内容不累加到 content（不进入上下文），仅通过回调展示给用户
      if (!chunk.isThinking) {
        content += chunk.textDelta;
      }
      onTextChunk?.(chunk.textDelta, !!chunk.isThinking);
    }

    if (chunk.toolCallDelta) {
      const delta = chunk.toolCallDelta;
      const index = delta.index;

      if (!toolCallMap.has(index)) {
        toolCallMap.set(index, { id: '', name: '', arguments: '' });
      }

      const tc = toolCallMap.get(index)!;
      if (delta.id) tc.id = delta.id;
      if (delta.function?.name) tc.name = delta.function.name;
      if (delta.function?.arguments) tc.arguments += delta.function.arguments;
    }

    if (chunk.finishReason) finishReason = chunk.finishReason;
    if (chunk.usage) usage = chunk.usage;
  }

  const toolCalls: ToolCall[] = Array.from(toolCallMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([_, tc]) => ({
      id: tc.id,
      type: 'function' as const,
      function: {
        name: tc.name,
        arguments: tc.arguments,
      },
    }));

  return {
    id: 'stream-response',
    content: content || null,
    tool_calls: toolCalls,
    finish_reason: finishReason,
    usage,
  };
}
