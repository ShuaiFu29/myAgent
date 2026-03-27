/**
 * 工具错误恢复单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  ErrorClassifier,
  ErrorCategory,
  RetryStrategy,
  ErrorRecoveryManager,
  errorToToolResult,
} from '../../src/core/tool-error-recovery.js';

describe('ErrorClassifier', () => {
  describe('错误分类', () => {
    it('应该分类超时错误', () => {
      const error = new Error('Request timeout');
      expect(ErrorClassifier.classify(error)).toBe(ErrorCategory.TIMEOUT);
    });

    it('应该分类权限错误', () => {
      const error = new Error('Permission denied');
      expect(ErrorClassifier.classify(error)).toBe(ErrorCategory.PERMISSION);
    });

    it('应该分类资源错误', () => {
      const error = new Error('ENOENT: no such file');
      expect(ErrorClassifier.classify(error)).toBe(ErrorCategory.RESOURCE);
    });

    it('应该分类临时错误', () => {
      const error = new Error('ECONNREFUSED: connection refused');
      expect(ErrorClassifier.classify(error)).toBe(ErrorCategory.TEMPORARY);
    });

    it('应该分类永久错误', () => {
      const error = new Error('Syntax error in JSON');
      expect(ErrorClassifier.classify(error)).toBe(ErrorCategory.PERMANENT);
    });

    it('应该分类未知错误', () => {
      const error = new Error('Some random error');
      expect(ErrorClassifier.classify(error)).toBe(ErrorCategory.UNKNOWN);
    });
  });

  describe('可重试判断', () => {
    it('临时错误应该可重试', () => {
      const error = new Error('Network temporarily unavailable');
      expect(ErrorClassifier.isRetryable(error)).toBe(true);
    });

    it('超时错误应该可重试', () => {
      const error = new Error('Operation timed out');
      expect(ErrorClassifier.isRetryable(error)).toBe(true);
    });

    it('权限错误不应该可重试', () => {
      const error = new Error('Permission denied');
      expect(ErrorClassifier.isRetryable(error)).toBe(false);
    });

    it('永久错误不应该可重试', () => {
      const error = new Error('Syntax error');
      expect(ErrorClassifier.isRetryable(error)).toBe(false);
    });
  });
});

describe('RetryStrategy', () => {
  let strategy: RetryStrategy;

  beforeEach(() => {
    strategy = new RetryStrategy({
      maxRetries: 3,
      initialDelayMs: 100,
      maxDelayMs: 1000,
      backoffMultiplier: 2,
      jitter: false,
    });
  });

  describe('延迟计算', () => {
    it('应该计算指数退避延迟', () => {
      expect(strategy.calculateDelay(0)).toBe(100);
      expect(strategy.calculateDelay(1)).toBe(200);
      expect(strategy.calculateDelay(2)).toBe(400);
      expect(strategy.calculateDelay(3)).toBe(800);
    });

    it('应该限制最大延迟', () => {
      expect(strategy.calculateDelay(10)).toBe(1000);
    });
  });

  describe('重试执行', () => {
    it('应该在成功时返回结果', async () => {
      const fn = () => Promise.resolve('success');
      const result = await strategy.execute(fn);
      expect(result).toBe('success');
    });

    it('应该在不可重试错误时立即抛出', async () => {
      const fn = () => Promise.reject(new Error('Permission denied'));
      await expect(strategy.execute(fn)).rejects.toThrow('Permission denied');
    });

    it('应该重试可重试错误', async () => {
      let attempts = 0;
      const fn = () => {
        attempts++;
        if (attempts < 3) {
          return Promise.reject(new Error('Network error'));
        }
        return Promise.resolve('success');
      };

      const result = await strategy.execute(fn);
      expect(result).toBe('success');
      expect(attempts).toBe(3);
    });

    it('应该在超过最大重试次数后抛出', async () => {
      const fn = () => Promise.reject(new Error('Network error'));
      await expect(strategy.execute(fn)).rejects.toThrow('Network error');
    });

    it('应该调用重试回调', async () => {
      let retryCount = 0;
      const fn = () => {
        if (retryCount < 2) {
          return Promise.reject(new Error('Network error'));
        }
        return Promise.resolve('success');
      };

      const onRetry = (error: Error, attempt: number, delayMs: number) => {
        retryCount++;
        expect(error.message).toBe('Network error');
        expect(attempt).toBeGreaterThan(0);
        expect(delayMs).toBeGreaterThan(0);
      };

      const result = await strategy.execute(fn, onRetry);
      expect(result).toBe('success');
      expect(retryCount).toBe(2);
    });
  });
});

describe('ErrorRecoveryManager', () => {
  let manager: ErrorRecoveryManager;

  beforeEach(() => {
    manager = new ErrorRecoveryManager({
      maxHistorySize: 10,
      retryOptions: {
        maxRetries: 2,
        initialDelayMs: 50,
      },
    });
  });

  describe('错误记录', () => {
    it('应该记录错误', () => {
      const error = new Error('Test error');
      const errorInfo = manager.recordError(error);

      expect(errorInfo.message).toBe('Test error');
      expect(errorInfo.originalError).toBe(error);
    });

    it('应该限制历史大小', () => {
      for (let i = 0; i < 15; i++) {
        manager.recordError(new Error(`Error ${i}`));
      }

      const history = manager.getErrorHistory();
      expect(history.length).toBe(10);
    });
  });

  describe('错误统计', () => {
    it('应该统计错误', () => {
      manager.recordError(new Error('Timeout error'));
      manager.recordError(new Error('Permission denied'));
      manager.recordError(new Error('Network error'));

      const stats = manager.getErrorStats();
      expect(stats.total).toBe(3);
      expect(stats.retryableCount).toBe(2);
    });
  });

  describe('带恢复的执行', () => {
    it('应该在成功时返回结果', async () => {
      const fn = () => Promise.resolve('success');
      const result = await manager.executeWithRecovery('test-tool', fn);
      expect(result).toBe('success');
    });

    it('应该在失败时记录错误', async () => {
      const fn = () => Promise.reject(new Error('Test error'));
      await expect(manager.executeWithRecovery('test-tool', fn)).rejects.toThrow();

      const lastError = manager.getLastError();
      expect(lastError).not.toBeNull();
      expect(lastError?.message).toBe('Test error');
    });
  });
});

describe('errorToToolResult', () => {
  it('应该将错误转换为工具结果', () => {
    const error = new Error('Test error');
    const result = errorToToolResult(error);

    expect(result.success).toBe(false);
    expect(result.content).toContain('Test error');
  });

  it('应该包含错误分类', () => {
    const error = new Error('Timeout error');
    const result = errorToToolResult(error);

    expect(result.content).toContain('timeout');
  });

  it('应该标记可重试错误', () => {
    const error = new Error('Network error');
    const result = errorToToolResult(error);

    expect(result.content).toContain('可重试');
  });
});
