/* eslint-disable no-console */
/**
 * 增强的错误处理系统 - 提供更好的错误恢复和用户提示
 */

export type ErrorSeverity = 'info' | 'warning' | 'error' | 'critical';
export type ErrorCategory = 'validation' | 'io' | 'network' | 'permission' | 'timeout' | 'unknown';

export interface ErrorContext {
  code?: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  recoverable: boolean;
  suggestion?: string;
  details?: Record<string, unknown>;
}

export interface ErrorReport {
  message: string;
  context: ErrorContext;
  timestamp: number;
  stack?: string;
}

export class AppError extends Error {
  context: ErrorContext;
  timestamp: number;

  constructor(message: string, context: Partial<ErrorContext> = {}) {
    super(message);
    this.name = 'AppError';
    this.timestamp = Date.now();
    this.context = {
      category: context.category || 'unknown',
      severity: context.severity || 'error',
      recoverable: context.recoverable !== false,
      code: context.code,
      suggestion: context.suggestion,
      details: context.details
    };
  }

  toReport(): ErrorReport {
    return {
      message: this.message,
      context: this.context,
      timestamp: this.timestamp,
      stack: this.stack
    };
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, {
      category: 'validation',
      severity: 'warning',
      recoverable: true,
      details
    });
    this.name = 'ValidationError';
  }
}

export class IOError extends AppError {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super(message, {
      category: 'io',
      severity: 'error',
      recoverable: true,
      code,
      details
    });
    this.name = 'IOError';
  }
}

export class NetworkError extends AppError {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super(message, {
      category: 'network',
      severity: 'error',
      recoverable: true,
      code,
      details
    });
    this.name = 'NetworkError';
  }
}

export class PermissionError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, {
      category: 'permission',
      severity: 'error',
      recoverable: false,
      details
    });
    this.name = 'PermissionError';
  }
}

export class TimeoutError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, {
      category: 'timeout',
      severity: 'warning',
      recoverable: true,
      suggestion: '请稍后重试或增加超时时间',
      details
    });
    this.name = 'TimeoutError';
  }
}

export class ErrorHandler {
  private errorHistory: ErrorReport[] = [];
  private maxHistorySize: number;
  private errorCallbacks: Array<(error: ErrorReport) => void> = [];

  constructor(maxHistorySize: number = 100) {
    this.maxHistorySize = maxHistorySize;
  }

  /**
   * 处理错误
   */
  handle(error: unknown): ErrorReport {
    let report: ErrorReport;

    if (error instanceof AppError) {
      report = error.toReport();
    } else if (error instanceof Error) {
      report = {
        message: error.message,
        context: {
          category: this.categorizeError(error),
          severity: 'error',
          recoverable: true
        },
        timestamp: Date.now(),
        stack: error.stack
      };
    } else {
      report = {
        message: String(error),
        context: {
          category: 'unknown',
          severity: 'error',
          recoverable: true
        },
        timestamp: Date.now()
      };
    }

    this.recordError(report);
    this.notifyCallbacks(report);

    return report;
  }

  /**
   * 记录错误
   */
  private recordError(report: ErrorReport): void {
    this.errorHistory.push(report);

    // 保持历史记录大小
    if (this.errorHistory.length > this.maxHistorySize) {
      this.errorHistory.shift();
    }
  }

  /**
   * 通知回调
   */
  private notifyCallbacks(report: ErrorReport): void {
    for (const callback of this.errorCallbacks) {
      try {
        callback(report);
      } catch (error) {
        console.error('Error in error callback:', error);
      }
    }
  }

  /**
   * 分类错误
   */
  private categorizeError(error: Error): ErrorCategory {
    const message = error.message.toLowerCase();
    const name = error.name.toLowerCase();

    if (message.includes('enoent') || message.includes('not found')) {
      return 'io';
    }
    if (message.includes('eacces') || message.includes('permission denied')) {
      return 'permission';
    }
    if (message.includes('timeout') || message.includes('timed out')) {
      return 'timeout';
    }
    if (message.includes('network') || message.includes('econnrefused')) {
      return 'network';
    }
    if (name.includes('validation')) {
      return 'validation';
    }

    return 'unknown';
  }

  /**
   * 获取用户友好的错误消息
   */
  getUserMessage(report: ErrorReport): string {
    const messages: string[] = [];

    messages.push(report.message);

    if (report.context.suggestion) {
      messages.push(`💡 ${report.context.suggestion}`);
    }

    if (report.context.code) {
      messages.push(`错误代码: ${report.context.code}`);
    }

    return messages.join('\n');
  }

  /**
   * 获取错误历史
   */
  getHistory(): ErrorReport[] {
    return [...this.errorHistory];
  }

  /**
   * 获取最近的错误
   */
  getLatestError(): ErrorReport | null {
    return this.errorHistory.length > 0 ? this.errorHistory[this.errorHistory.length - 1] : null;
  }

  /**
   * 清空错误历史
   */
  clearHistory(): void {
    this.errorHistory = [];
  }

  /**
   * 注册错误回调
   */
  onError(callback: (error: ErrorReport) => void): () => void {
    this.errorCallbacks.push(callback);
    
    // 返回取消注册函数
    return () => {
      const index = this.errorCallbacks.indexOf(callback);
      if (index > -1) {
        this.errorCallbacks.splice(index, 1);
      }
    };
  }

  /**
   * 获取错误统计
   */
  getStats(): {
    total: number;
    bySeverity: Record<ErrorSeverity, number>;
    byCategory: Record<ErrorCategory, number>;
  } {
    const bySeverity: Record<ErrorSeverity, number> = {
      info: 0,
      warning: 0,
      error: 0,
      critical: 0
    };

    const byCategory: Record<ErrorCategory, number> = {
      validation: 0,
      io: 0,
      network: 0,
      permission: 0,
      timeout: 0,
      unknown: 0
    };

    for (const report of this.errorHistory) {
      bySeverity[report.context.severity]++;
      byCategory[report.context.category]++;
    }

    return {
      total: this.errorHistory.length,
      bySeverity,
      byCategory
    };
  }

  /**
   * 获取可恢复的错误
   */
  getRecoverableErrors(): ErrorReport[] {
    return this.errorHistory.filter(e => e.context.recoverable);
  }

  /**
   * 获取不可恢复的错误
   */
  getCriticalErrors(): ErrorReport[] {
    return this.errorHistory.filter(e => !e.context.recoverable);
  }

  /**
   * 重试策略
   */
  async retry<T>(
    fn: () => Promise<T>,
    options: {
      maxAttempts?: number;
      delayMs?: number;
      backoffMultiplier?: number;
      onRetry?: (attempt: number, error: Error) => void;
    } = {}
  ): Promise<T> {
    const maxAttempts = options.maxAttempts || 3;
    const delayMs = options.delayMs || 1000;
    const backoffMultiplier = options.backoffMultiplier || 2;

    let lastError: Error | null = null;
    let delay = delayMs;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (attempt < maxAttempts) {
          if (options.onRetry) {
            options.onRetry(attempt, lastError);
          }

          await new Promise(resolve => setTimeout(resolve, delay));
          delay *= backoffMultiplier;
        }
      }
    }

    throw lastError || new Error('Retry failed');
  }
}

// 全局错误处理器实例
export const globalErrorHandler = new ErrorHandler();
