/**
 * 并发优化管理器
 *
 * 优化工具并发执行的性能，包括：
 * - 智能并发度控制
 * - 工具依赖关系管理
 * - 资源限制和调度
 * - 性能监控和统计
 */

import type { ToolCall, ToolExecuteResult } from './types.js';

/** 工具执行统计 */
export interface ToolExecutionStats {
  toolName: string;
  executionCount: number;
  totalDurationMs: number;
  averageDurationMs: number;
  minDurationMs: number;
  maxDurationMs: number;
  successCount: number;
  failureCount: number;
  successRate: number;
}

/** 并发配置 */
export interface ConcurrencyConfig {
  /** 最大并发数 */
  maxConcurrency?: number;
  /** 最大内存使用（字节） */
  maxMemoryUsage?: number;
  /** 工具特定的并发限制 */
  toolConcurrencyLimits?: Record<string, number>;
  /** 是否启用智能调度 */
  enableSmartScheduling?: boolean;
  /** 是否启用资源监控 */
  enableResourceMonitoring?: boolean;
}

/** 工具执行任务 */
interface ExecutionTask {
  toolCall: ToolCall;
  toolName: string;
  priority: number;
  dependencies: string[]; // 依赖的工具名称
  startTime?: number;
  endTime?: number;
  durationMs?: number;
  result?: ToolExecuteResult;
  error?: Error;
}

/**
 * 并发优化管理器
 *
 * 特性：
 * - 智能并发度控制
 * - 工具依赖关系管理
 * - 资源限制和调度
 * - 性能监控和统计
 */
export class ConcurrencyOptimizer {
  private maxConcurrency: number;
  private maxMemoryUsage: number;
  private toolConcurrencyLimits: Map<string, number>;
  private enableSmartScheduling: boolean;
  private enableResourceMonitoring: boolean;

  private executionStats: Map<string, ToolExecutionStats> = new Map();
  private activeExecutions: Map<string, ExecutionTask> = new Map();
  private taskQueue: ExecutionTask[] = [];

  constructor(config?: ConcurrencyConfig) {
    this.maxConcurrency = config?.maxConcurrency ?? 5;
    this.maxMemoryUsage = config?.maxMemoryUsage ?? 512 * 1024 * 1024; // 512MB
    this.toolConcurrencyLimits = new Map(
      Object.entries(config?.toolConcurrencyLimits ?? {}),
    );
    this.enableSmartScheduling = config?.enableSmartScheduling !== false;
    this.enableResourceMonitoring = config?.enableResourceMonitoring !== false;
  }

  /**
   * 计算工具的优先级
   *
   * 优先级计算基于：
   * 1. 工具的平均执行时间（快速工具优先）
   * 2. 工具的成功率（成功率高的工具优先）
   * 3. 工具的依赖关系（无依赖的工具优先）
   */
  private calculatePriority(toolName: string, dependencies: string[]): number {
    const stats = this.executionStats.get(toolName);

    // 基础优先级：无依赖的工具优先
    let priority = 100 - dependencies.length * 10;

    if (stats) {
      // 快速工具优先（平均执行时间越短，优先级越高）
      const speedScore = Math.max(0, 100 - stats.averageDurationMs / 10);
      priority += speedScore * 0.3;

      // 成功率高的工具优先
      priority += stats.successRate * 20;
    }

    return priority;
  }

  /**
   * 检查是否可以执行工具
   */
  private canExecuteTool(toolName: string): boolean {
    // 检查工具特定的并发限制
    const limit = this.toolConcurrencyLimits.get(toolName) ?? this.maxConcurrency;
    const activeCount = Array.from(this.activeExecutions.values()).filter(
      (task) => task.toolName === toolName,
    ).length;

    if (activeCount >= limit) {
      return false;
    }

    // 检查总并发数
    if (this.activeExecutions.size >= this.maxConcurrency) {
      return false;
    }

    // 检查内存使用
    if (this.enableResourceMonitoring) {
      const memoryUsage = process.memoryUsage().heapUsed;
      if (memoryUsage > this.maxMemoryUsage) {
        return false;
      }
    }

    return true;
  }

  /**
   * 检查依赖是否已完成
   */
  private areDependenciesResolved(dependencies: string[]): boolean {
    return dependencies.every((dep) => !this.activeExecutions.has(dep));
  }

  /**
   * 执行工具调用（带并发优化）
   */
  async executeWithConcurrencyControl<T>(
    toolCall: ToolCall,
    executeFn: () => Promise<T>,
    dependencies: string[] = [],
  ): Promise<T> {
    const toolName = toolCall.function.name;
    const taskId = `${toolName}-${toolCall.id}`;

    // 创建执行任务
    const task: ExecutionTask = {
      toolCall,
      toolName,
      priority: this.calculatePriority(toolName, dependencies),
      dependencies,
    };

    // 等待依赖完成
    while (!this.areDependenciesResolved(dependencies)) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    // 等待可以执行
    while (!this.canExecuteTool(toolName)) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    // 标记为活跃
    this.activeExecutions.set(taskId, task);
    task.startTime = Date.now();

    try {
      const result = await executeFn();
      task.endTime = Date.now();
      task.durationMs = task.endTime - task.startTime;

      // 更新统计信息
      this.updateStats(toolName, task.durationMs, true);

      return result;
    } catch (error) {
      task.endTime = Date.now();
      task.durationMs = task.endTime - task.startTime;
      task.error = error instanceof Error ? error : new Error(String(error));

      // 更新统计信息
      this.updateStats(toolName, task.durationMs, false);

      throw error;
    } finally {
      // 移除活跃任务
      this.activeExecutions.delete(taskId);
    }
  }

  /**
   * 批量执行工具调用（带智能调度）
   */
  async executeBatch(
    toolCalls: ToolCall[],
    executeFn: (toolCall: ToolCall) => Promise<ToolExecuteResult>,
  ): Promise<Array<{ toolCall: ToolCall; result: ToolExecuteResult; durationMs: number }>> {
    if (!this.enableSmartScheduling) {
      // 禁用智能调度，使用简单的并发执行
      return Promise.all(
        toolCalls.map(async (toolCall) => {
          const startTime = Date.now();
          const result = await executeFn(toolCall);
          const durationMs = Date.now() - startTime;
          return { toolCall, result, durationMs };
        }),
      );
    }

    // 创建任务队列
    const tasks: ExecutionTask[] = toolCalls.map((toolCall) => ({
      toolCall,
      toolName: toolCall.function.name,
      priority: this.calculatePriority(toolCall.function.name, []),
      dependencies: [],
    }));

    // 按优先级排序
    tasks.sort((a, b) => b.priority - a.priority);

    // 执行任务
    const results: Array<{
      toolCall: ToolCall;
      result: ToolExecuteResult;
      durationMs: number;
    }> = [];

    for (const task of tasks) {
      try {
        await this.executeWithConcurrencyControl(
          task.toolCall,
          () => executeFn(task.toolCall),
          task.dependencies,
        );

        const result = await executeFn(task.toolCall);
        const durationMs = task.durationMs ?? 0;

        results.push({
          toolCall: task.toolCall,
          result,
          durationMs,
        });
      } catch (error) {
        const result: ToolExecuteResult = {
          success: false,
          content: `工具执行失败: ${(error as Error).message}`,
        };

        results.push({
          toolCall: task.toolCall,
          result,
          durationMs: task.durationMs ?? 0,
        });
      }
    }

    return results;
  }

  /**
   * 更新执行统计
   */
  private updateStats(toolName: string, durationMs: number, success: boolean): void {
    let stats = this.executionStats.get(toolName);

    if (!stats) {
      stats = {
        toolName,
        executionCount: 0,
        totalDurationMs: 0,
        averageDurationMs: 0,
        minDurationMs: Infinity,
        maxDurationMs: 0,
        successCount: 0,
        failureCount: 0,
        successRate: 0,
      };
      this.executionStats.set(toolName, stats);
    }

    stats.executionCount++;
    stats.totalDurationMs += durationMs;
    stats.averageDurationMs = stats.totalDurationMs / stats.executionCount;
    stats.minDurationMs = Math.min(stats.minDurationMs, durationMs);
    stats.maxDurationMs = Math.max(stats.maxDurationMs, durationMs);

    if (success) {
      stats.successCount++;
    } else {
      stats.failureCount++;
    }

    stats.successRate = stats.successCount / stats.executionCount;
  }

  /**
   * 获取工具执行统计
   */
  getToolStats(toolName: string): ToolExecutionStats | null {
    return this.executionStats.get(toolName) ?? null;
  }

  /**
   * 获取所有工具的执行统计
   */
  getAllStats(): ToolExecutionStats[] {
    return Array.from(this.executionStats.values());
  }

  /**
   * 获取当前活跃执行数
   */
  getActiveExecutionCount(): number {
    return this.activeExecutions.size;
  }

  /**
   * 获取队列中的任务数
   */
  getQueuedTaskCount(): number {
    return this.taskQueue.length;
  }

  /**
   * 设置工具的并发限制
   */
  setToolConcurrencyLimit(toolName: string, limit: number): void {
    this.toolConcurrencyLimits.set(toolName, limit);
  }

  /**
   * 获取工具的并发限制
   */
  getToolConcurrencyLimit(toolName: string): number {
    return this.toolConcurrencyLimits.get(toolName) ?? this.maxConcurrency;
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.executionStats.clear();
  }

  /**
   * 获取性能报告
   */
  getPerformanceReport(): {
    totalExecutions: number;
    totalDurationMs: number;
    averageDurationMs: number;
    successRate: number;
    toolStats: ToolExecutionStats[];
  } {
    const allStats = this.getAllStats();
    const totalExecutions = allStats.reduce((sum, s) => sum + s.executionCount, 0);
    const totalDurationMs = allStats.reduce((sum, s) => sum + s.totalDurationMs, 0);
    const totalSuccesses = allStats.reduce((sum, s) => sum + s.successCount, 0);

    return {
      totalExecutions,
      totalDurationMs,
      averageDurationMs: totalExecutions > 0 ? totalDurationMs / totalExecutions : 0,
      successRate: totalExecutions > 0 ? totalSuccesses / totalExecutions : 0,
      toolStats: allStats.sort((a, b) => b.executionCount - a.executionCount),
    };
  }

  /**
   * 清理资源
   */
  cleanup(): void {
    this.activeExecutions.clear();
    this.taskQueue = [];
  }
}
