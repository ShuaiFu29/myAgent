import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  AppError,
  ValidationError,
  IOError,
  NetworkError,
  PermissionError,
  TimeoutError,
  ErrorHandler,
} from '../../../src/core/error-handler';

describe('Error Classes', () => {
  describe('AppError', () => {
    it('should create an AppError with default context', () => {
      const error = new AppError('Test error');
      expect(error.message).toBe('Test error');
      expect(error.context.category).toBe('unknown');
      expect(error.context.severity).toBe('error');
      expect(error.context.recoverable).toBe(true);
    });

    it('should create an AppError with custom context', () => {
      const error = new AppError('Test error', {
        category: 'io',
        severity: 'critical',
        recoverable: false,
        code: 'ENOENT'
      });
      expect(error.context.category).toBe('io');
      expect(error.context.severity).toBe('critical');
      expect(error.context.recoverable).toBe(false);
      expect(error.context.code).toBe('ENOENT');
    });

    it('should convert to report', () => {
      const error = new AppError('Test error', { category: 'io' });
      const report = error.toReport();
      expect(report.message).toBe('Test error');
      expect(report.context.category).toBe('io');
      expect(report.timestamp).toBeDefined();
    });
  });

  describe('ValidationError', () => {
    it('should create a ValidationError', () => {
      const error = new ValidationError('Invalid input', { field: 'email' });
      expect(error.context.category).toBe('validation');
      expect(error.context.severity).toBe('warning');
      expect(error.context.recoverable).toBe(true);
      expect(error.context.details?.field).toBe('email');
    });
  });

  describe('IOError', () => {
    it('should create an IOError', () => {
      const error = new IOError('File not found', 'ENOENT');
      expect(error.context.category).toBe('io');
      expect(error.context.code).toBe('ENOENT');
    });
  });

  describe('NetworkError', () => {
    it('should create a NetworkError', () => {
      const error = new NetworkError('Connection refused', 'ECONNREFUSED');
      expect(error.context.category).toBe('network');
      expect(error.context.code).toBe('ECONNREFUSED');
    });
  });

  describe('PermissionError', () => {
    it('should create a PermissionError', () => {
      const error = new PermissionError('Access denied');
      expect(error.context.category).toBe('permission');
      expect(error.context.recoverable).toBe(false);
    });
  });

  describe('TimeoutError', () => {
    it('should create a TimeoutError', () => {
      const error = new TimeoutError('Request timeout');
      expect(error.context.category).toBe('timeout');
      expect(error.context.suggestion).toBe('请稍后重试或增加超时时间');
    });
  });
});

describe('ErrorHandler', () => {
  let handler: ErrorHandler;

  beforeEach(() => {
    handler = new ErrorHandler(10);
  });

  describe('handle', () => {
    it('should handle AppError', () => {
      const error = new AppError('Test error', { category: 'io' });
      const report = handler.handle(error);

      expect(report.message).toBe('Test error');
      expect(report.context.category).toBe('io');
    });

    it('should handle native Error', () => {
      const error = new Error('Native error');
      const report = handler.handle(error);

      expect(report.message).toBe('Native error');
      expect(report.context.category).toBe('unknown');
    });

    it('should handle string error', () => {
      const report = handler.handle('String error');

      expect(report.message).toBe('String error');
      expect(report.context.category).toBe('unknown');
    });

    it('should categorize ENOENT error as io', () => {
      const error = new Error('ENOENT: no such file');
      const report = handler.handle(error);

      expect(report.context.category).toBe('io');
    });

    it('should categorize permission error', () => {
      const error = new Error('EACCES: permission denied');
      const report = handler.handle(error);

      expect(report.context.category).toBe('permission');
    });

    it('should categorize timeout error', () => {
      const error = new Error('Request timeout');
      const report = handler.handle(error);

      expect(report.context.category).toBe('timeout');
    });

    it('should categorize network error', () => {
      const error = new Error('ECONNREFUSED: connection refused');
      const report = handler.handle(error);

      expect(report.context.category).toBe('network');
    });
  });

  describe('error history', () => {
    it('should record errors in history', () => {
      handler.handle(new Error('Error 1'));
      handler.handle(new Error('Error 2'));
      handler.handle(new Error('Error 3'));

      const history = handler.getHistory();
      expect(history).toHaveLength(3);
      expect(history[0].message).toBe('Error 1');
      expect(history[2].message).toBe('Error 3');
    });

    it('should limit history size', () => {
      const smallHandler = new ErrorHandler(3);

      smallHandler.handle(new Error('Error 1'));
      smallHandler.handle(new Error('Error 2'));
      smallHandler.handle(new Error('Error 3'));
      smallHandler.handle(new Error('Error 4'));

      const history = smallHandler.getHistory();
      expect(history).toHaveLength(3);
      expect(history[0].message).toBe('Error 2');
    });

    it('should get latest error', () => {
      handler.handle(new Error('Error 1'));
      handler.handle(new Error('Error 2'));

      const latest = handler.getLatestError();
      expect(latest?.message).toBe('Error 2');
    });

    it('should return null when no errors', () => {
      const latest = handler.getLatestError();
      expect(latest).toBeNull();
    });

    it('should clear history', () => {
      handler.handle(new Error('Error 1'));
      handler.handle(new Error('Error 2'));

      handler.clearHistory();
      expect(handler.getHistory()).toHaveLength(0);
    });
  });

  describe('error callbacks', () => {
    it('should call registered callbacks', () => {
      const callback = vi.fn();
      handler.onError(callback);

      handler.handle(new Error('Test error'));

      expect(callback).toHaveBeenCalledOnce();
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({
        message: 'Test error'
      }));
    });

    it('should support multiple callbacks', () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();

      handler.onError(callback1);
      handler.onError(callback2);

      handler.handle(new Error('Test error'));

      expect(callback1).toHaveBeenCalledOnce();
      expect(callback2).toHaveBeenCalledOnce();
    });

    it('should return unsubscribe function', () => {
      const callback = vi.fn();
      const unsubscribe = handler.onError(callback);

      handler.handle(new Error('Error 1'));
      expect(callback).toHaveBeenCalledTimes(1);

      unsubscribe();

      handler.handle(new Error('Error 2'));
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it('should handle callback errors gracefully', () => {
      const badCallback = vi.fn().mockImplementation(() => {
        throw new Error('Callback error');
      });
      const goodCallback = vi.fn();

      handler.onError(badCallback);
      handler.onError(goodCallback);

      expect(() => {
        handler.handle(new Error('Test error'));
      }).not.toThrow();

      expect(goodCallback).toHaveBeenCalledOnce();
    });
  });

  describe('getUserMessage', () => {
    it('should generate user-friendly message', () => {
      const error = new AppError('File not found', {
        category: 'io',
        code: 'ENOENT',
        suggestion: 'Check if the file exists'
      });
      const report = handler.handle(error);
      const message = handler.getUserMessage(report);

      expect(message).toContain('File not found');
      expect(message).toContain('Check if the file exists');
      expect(message).toContain('ENOENT');
    });
  });

  describe('getStats', () => {
    it('should return error statistics', () => {
      handler.handle(new ValidationError('Invalid input'));
      handler.handle(new IOError('File not found'));
      handler.handle(new NetworkError('Connection failed'));
      handler.handle(new TimeoutError('Request timeout'));

      const stats = handler.getStats();

      expect(stats.total).toBe(4);
      expect(stats.bySeverity.warning).toBe(2); // ValidationError and TimeoutError
      expect(stats.bySeverity.error).toBe(2); // IOError and NetworkError
      expect(stats.byCategory.validation).toBe(1);
      expect(stats.byCategory.io).toBe(1);
      expect(stats.byCategory.network).toBe(1);
      expect(stats.byCategory.timeout).toBe(1);
    });
  });

  describe('getRecoverableErrors', () => {
    it('should return only recoverable errors', () => {
      handler.handle(new IOError('File not found'));
      handler.handle(new PermissionError('Access denied'));
      handler.handle(new TimeoutError('Request timeout'));

      const recoverable = handler.getRecoverableErrors();

      expect(recoverable).toHaveLength(2);
      expect(recoverable.every(e => e.context.recoverable)).toBe(true);
    });
  });

  describe('getCriticalErrors', () => {
    it('should return only critical errors', () => {
      handler.handle(new IOError('File not found'));
      handler.handle(new PermissionError('Access denied'));
      handler.handle(new TimeoutError('Request timeout'));

      const critical = handler.getCriticalErrors();

      expect(critical).toHaveLength(1);
      expect(critical[0].context.category).toBe('permission');
    });
  });

  describe('retry', () => {
    it('should retry failed operations', async () => {
      let attempts = 0;
      const fn = vi.fn().mockImplementation(async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Temporary failure');
        }
        return 'success';
      });

      const result = await handler.retry(fn, { maxAttempts: 3, delayMs: 10 });

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('should throw after max attempts', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('Persistent failure'));

      await expect(
        handler.retry(fn, { maxAttempts: 2, delayMs: 10 })
      ).rejects.toThrow('Persistent failure');

      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('should call onRetry callback', async () => {
      const onRetry = vi.fn();
      let attempts = 0;
      const fn = vi.fn().mockImplementation(async () => {
        attempts++;
        if (attempts < 2) {
          throw new Error('Failure');
        }
        return 'success';
      });

      await handler.retry(fn, { maxAttempts: 3, delayMs: 10, onRetry });

      expect(onRetry).toHaveBeenCalledOnce();
      expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error));
    });

    it('should apply exponential backoff', async () => {
      const delays: number[] = [];
      const originalSetTimeout = global.setTimeout;
      
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      vi.spyOn(global, 'setTimeout').mockImplementation((callback: any, delay: number) => {
        delays.push(delay);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return originalSetTimeout(callback, 0) as any;
      });

      let attempts = 0;
      const fn = vi.fn().mockImplementation(async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Failure');
        }
        return 'success';
      });

      await handler.retry(fn, { maxAttempts: 3, delayMs: 100, backoffMultiplier: 2 });

      expect(delays).toEqual([100, 200]);
    });
  });
});
