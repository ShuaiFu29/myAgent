/**
 * 工具执行错误恢复系统
 *
 * 提供智能的错误处理、重试和恢复机制。
 */

import type { ToolExecuteResult } from './types.js';

/** 错误分类 */
export enum ErrorCategory {
  /** 临时错误（可重试） */
  TEMPORARY = 'temporary',
  /** 永久错误（不可重试） */
  PERMANENT = 'permanent',
  /** 超时错误 */
  TIMEOUT = 'timeout',
  /** 权限错误 */
  PERMISSION = 'permission',
  /** 资源错误 */
  RESOURCE = 'resource',
  /** 未知错误 */
  UNKNOWN = 'unknown',
}

/** 错误信息 */
export interface ErrorInfo {
  category: ErrorCategory;
  message: string;
  originalError: Error;
  retryable: boolean;
  timestamp: number;
}

/** 重试配置 */
export interface RetryOptions {
  /** 最大重试次数 */
  maxRetries?: number;
  /** 初始延迟（毫秒） */
  initialDelayMs?: number;
  /** 最大延迟（毫秒） */
  maxDelayMs?: number;
  /** 延迟倍数（指数退避） */
  backoffMultiplier?: number;
  /** 是否添加随机抖动 */
  jitter?: boolean;
}

/**
 * 错误分类器
 *
 * 根据错误类型和消息判断错误是否可重试
 */
export class ErrorClassifier {
  /**
   * 分类错误
   */
  static classify(error: Error): ErrorCategory {
    const message = error.message.toLowerCase();

    // 超时错误
    if (message.includes('timeout') || message.includes('timed out')) {
      return ErrorCategory.TIMEOUT;
    }

    // 权限错误
    if (
      message.includes('permission') ||
      message.includes('denied') ||
      message.includes('forbidden') ||
      message.includes('unauthorized')
    ) {
      return ErrorCategory.PERMISSION;
    }

    // 资源错误
    if (
      message.includes('enoent') ||
      message.includes('not found') ||
      message.includes('no such file') ||
      message.includes('resource')
    ) {
      return ErrorCategory.RESOURCE;
    }

    // 临时错误
    if (
      message.includes('econnrefused') ||
      message.includes('econnreset') ||
      message.includes('etimedout') ||
      message.includes('network') ||
      message.includes('temporarily') ||
      message.includes('unavailable')
    ) {
      return ErrorCategory.TEMPORARY;
    }

    // 永久错误
    if (
      message.includes('syntax') ||
      message.includes('invalid') ||
      message.includes('malformed') ||
      message.includes('parse')
    ) {
      return ErrorCategory.PERMANENT;
    }

    return ErrorCategory.UNKNOWN;
  }

  /**
   * 判断错误是否可重试
   */
  static isRetryable(error: Error): boolean {
    const category = this.classify(error);
    return (
      category === ErrorCategory.TEMPORARY ||
      category === ErrorCategory.TIMEOUT ||
      category === ErrorCategory.UNKNOWN
    );
  }
}

/**
 * 重试策略
 *
 * 实现指数退避重试策略
 */
export class RetryStrategy {
  private maxRetries: number;
  private initialDelayMs: number;
  private maxDelayMs: number;
  private backoffMultiplier: number;
  private jitter: boolean;

  constructor(options?: RetryOptions) {
    this.maxRetries = options?.maxRetries ?? 3;
    this.initialDelayMs = options?.initialDelayMs ?? 1000;
    this.maxDelayMs = options?.maxDelayMs ?? 30_000;
    this.backoffMultiplier = options?.backoffMultiplier ?? 2;
    this.jitter = options?.jitter !== false;
  }

  /**
   * 计算延迟时间
   */
  calculateDelay(attempt: number): number {
    let delay = this.initialDelayMs * Math.pow(this.backoffMultiplier, attempt);
    delay = Math.min(delay, this.maxDelayMs);

    // 添加随机抖动（±10%）
    if (this.jitter) {
      const jitterAmount = delay * 0.1;
      delay += (Math.random() - 0.5) * 2 * jitterAmount;
    }

    return Math.max(0, Math.round(delay));
  }

  /**
   * 执行带重试的函数
   */
  async execute<T>(
    fn: () => Promise<T>,
    onRetry?: (error: Error, attempt: number, delayMs: number) => void,
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // 检查是否可重试
        if (!ErrorClassifier.isRetryable(lastError)) {
          throw lastError;
        }

        // 如果是最后一次尝试，抛出错误
        if (attempt === this.maxRetries) {
          throw lastError;
        }

        // 计算延迟并重试
        const delayMs = this.calculateDelay(attempt);
        onRetry?.(lastError, attempt + 1, delayMs);

        await this.sleep(delayMs);
      }
    }

    throw lastError ?? new Error('Unknown error');
  }

  /**
   * 睡眠函数
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * 错误恢复管理器
 *
 * 管理工具执行的错误和恢复
 */
export class ErrorRecoveryManager {
  private errorHistory: ErrorInfo[] = [];
  private maxHistorySize: number;
  private retryStrategy: RetryStrategy;

  constructor(options?: {
    maxHistorySize?: number;
    retryOptions?: RetryOptions;
  }) {
    this.maxHistorySize = options?.maxHistorySize ?? 100;
    this.retryStrategy = new RetryStrategy(options?.retryOptions);
  }

  /**
   * 记录错误
   */
  recordError(error: Error): ErrorInfo {
    const category = ErrorClassifier.classify(error);
    const retryable = ErrorClassifier.isRetryable(error);

    const errorInfo: ErrorInfo = {
      category,
      message: error.message,
      originalError: error,
      retryable,
      timestamp: Date.now(),
    };

    this.errorHistory.push(errorInfo);

    // 限制历史大小
    if (this.errorHistory.length > this.maxHistorySize) {
      this.errorHistory.shift();
    }

    return errorInfo;
  }

  /**
   * 执行带错误恢复的工具
   */
  async executeWithRecovery<T>(
    _toolName: string,
    fn: () => Promise<T>,
    onRetry?: (error: Error, attempt: number, delayMs: number) => void,
  ): Promise<T> {
    try {
      return await this.retryStrategy.execute(fn, onRetry);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.recordError(err);
      throw err;
    }
  }

  /**
   * 获取错误历史
   */
  getErrorHistory(): ErrorInfo[] {
    return [...this.errorHistory];
  }

  /**
   * 获取错误统计
   */
  getErrorStats(): {
    total: number;
    byCategory: Record<string, number>;
    retryableCount: number;
  } {
    const stats = {
      total: this.errorHistory.length,
      byCategory: {} as Record<string, number>,
      retryableCount: 0,
    };

    for (const error of this.errorHistory) {
      stats.byCategory[error.category] = (stats.byCategory[error.category] ?? 0) + 1;
      if (error.retryable) {
        stats.retryableCount++;
      }
    }

    return stats;
  }

  /**
   * 清空错误历史
   */
  clearHistory(): void {
    this.errorHistory = [];
  }

  /**
   * 获取最近的错误
   */
  getLastError(): ErrorInfo | null {
    return this.errorHistory[this.errorHistory.length - 1] ?? null;
  }
}

/**
 * 将错误转换为工具结果
 */
export function errorToToolResult(error: Error): ToolExecuteResult {
  const category = ErrorClassifier.classify(error);
  const retryable = ErrorClassifier.isRetryable(error);

  return {
    success: false,
    content: `工具执行失败 [${category}${retryable ? ', 可重试' : ''}]: ${error.message}`,
  };
}
