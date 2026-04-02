/**
 * 工具执行超时控制
 *
 * 为工具执行添加超时限制，防止工具卡死或长时间运行。
 */

import type { ToolExecuteResult } from './types.js';

/** 超时配置 */
export interface TimeoutConfig {
  /** 默认超时时间（毫秒） */
  defaultTimeout?: number;
  /** 工具特定的超时时间 */
  toolTimeouts?: Record<string, number>;
}

/**
 * 超时错误
 */
export class TimeoutError extends Error {
  constructor(
    public toolName: string,
    public timeoutMs: number,
  ) {
    super(`工具 "${toolName}" 执行超时 (${timeoutMs}ms)`);
    this.name = 'TimeoutError';
  }
}

/**
 * 工具执行超时控制器
 *
 * 特性：
 * - 为工具执行添加超时限制
 * - 支持工具级别的自定义超时
 * - 自动清理超时的 Promise
 * - 详细的超时日志
 */
export class ToolTimeoutController {
  private defaultTimeout: number;
  private toolTimeouts: Map<string, number>;
  private activeTimeouts: Map<string, NodeJS.Timeout> = new Map();

  constructor(config?: TimeoutConfig) {
    this.defaultTimeout = config?.defaultTimeout ?? 30_000; // 默认 30 秒
    this.toolTimeouts = new Map(Object.entries(config?.toolTimeouts ?? {}));
  }

  /**
   * 获取工具的超时时间
   */
  getTimeout(toolName: string): number {
    return this.toolTimeouts.get(toolName) ?? this.defaultTimeout;
  }

  /**
   * 设置工具的超时时间
   */
  setTimeout(toolName: string, timeoutMs: number): void {
    this.toolTimeouts.set(toolName, timeoutMs);
  }

  /**
   * 为工具执行添加超时
   *
   * @param toolName 工具名称
   * @param executeFn 工具执行函数
   * @param overrideTimeoutMs 可选的超时覆盖值（由自适应超时管理器提供）
   * @returns 执行结果或超时错误
   */
  async executeWithTimeout<T>(
    toolName: string,
    executeFn: () => Promise<T>,
    overrideTimeoutMs?: number,
  ): Promise<T> {
    const timeoutMs = overrideTimeoutMs ?? this.getTimeout(toolName);
    const timeoutId = `${toolName}-${Date.now()}-${Math.random()}`;

    return Promise.race([
      executeFn(),
      new Promise<T>((_, reject) => {
        const timer = setTimeout(() => {
          this.activeTimeouts.delete(timeoutId);
          reject(new TimeoutError(toolName, timeoutMs));
        }, timeoutMs);

        this.activeTimeouts.set(timeoutId, timer);
      }),
    ]).finally(() => {
      // 清理超时计时器
      const timer = this.activeTimeouts.get(timeoutId);
      if (timer) {
        clearTimeout(timer);
        this.activeTimeouts.delete(timeoutId);
      }
    });
  }

  /**
   * 清理所有活跃的超时计时器
   */
  cleanup(): void {
    for (const timer of this.activeTimeouts.values()) {
      clearTimeout(timer);
    }
    this.activeTimeouts.clear();
  }

  /**
   * 获取活跃的超时数量
   */
  getActiveTimeoutCount(): number {
    return this.activeTimeouts.size;
  }
}

/**
 * 为工具执行添加超时的辅助函数
 *
 * @param toolName 工具名称
 * @param executeFn 工具执行函数
 * @param timeoutMs 超时时间（毫秒）
 * @returns 执行结果或超时错误
 */
export async function executeWithTimeout<T>(
  toolName: string,
  executeFn: () => Promise<T>,
  timeoutMs: number = 30_000,
): Promise<T> {
  return Promise.race([
    executeFn(),
    new Promise<T>((_, reject) =>
      setTimeout(() => {
        reject(new TimeoutError(toolName, timeoutMs));
      }, timeoutMs),
    ),
  ]);
}

/**
 * 为工具结果添加超时的包装函数
 *
 * 用于在工具执行时添加超时控制
 */
export async function executeToolWithTimeout(
  toolName: string,
  executeFn: () => Promise<ToolExecuteResult>,
  timeoutMs: number = 30_000,
): Promise<ToolExecuteResult> {
  try {
    return await executeWithTimeout(toolName, executeFn, timeoutMs);
  } catch (error) {
    if (error instanceof TimeoutError) {
      return {
        success: false,
        content: `工具执行超时: ${error.message}`,
      };
    }
    throw error;
  }
}
