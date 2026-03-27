/**
 * retry 重试机制单元测试
 */

import { describe, it, expect, vi } from 'vitest';
import { withRetry, calculateDelay, isRetryableError } from '../../../src/core/retry.js';
import { LLMError, LLMErrorType } from '../../../src/core/types.js';

describe('retry', () => {
  describe('calculateDelay', () => {
    it('应计算指数退避延迟', () => {
      // attempt=0: 1000 * 2^0 = 1000 (±250 jitter)
      const delay0 = calculateDelay(0, 1000, 30000, 2);
      expect(delay0).toBeGreaterThanOrEqual(750);
      expect(delay0).toBeLessThanOrEqual(1250);

      // attempt=1: 1000 * 2^1 = 2000 (±500 jitter)
      const delay1 = calculateDelay(1, 1000, 30000, 2);
      expect(delay1).toBeGreaterThanOrEqual(1500);
      expect(delay1).toBeLessThanOrEqual(2500);
    });

    it('延迟不应超过 maxDelayMs', () => {
      const delay = calculateDelay(10, 1000, 5000, 2);
      expect(delay).toBeLessThanOrEqual(5000);
    });
  });

  describe('isRetryableError', () => {
    it('可重试的 LLMError 应返回 true', () => {
      const error = new LLMError('rate limit', LLMErrorType.RATE_LIMIT, 429, true);
      expect(isRetryableError(error)).toBe(true);
    });

    it('不可重试的 LLMError 应返回 false', () => {
      const error = new LLMError('auth error', LLMErrorType.AUTH_ERROR, 401, false);
      expect(isRetryableError(error)).toBe(false);
    });

    it('非 LLMError 应返回 false', () => {
      expect(isRetryableError(new Error('general error'))).toBe(false);
    });
  });

  describe('withRetry', () => {
    it('成功时应直接返回结果', async () => {
      const fn = vi.fn().mockResolvedValue('ok');
      const result = await withRetry(fn);
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('可重试错误应重试直到成功', async () => {
      const retryableError = new LLMError('rate limit', LLMErrorType.RATE_LIMIT, 429, true);
      const fn = vi
        .fn()
        .mockRejectedValueOnce(retryableError)
        .mockRejectedValueOnce(retryableError)
        .mockResolvedValue('ok');

      const onRetry = vi.fn();
      const result = await withRetry(fn, {
        maxRetries: 3,
        initialDelayMs: 10, // 使用很小的延迟以加速测试
        onRetry,
      });

      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(3);
      expect(onRetry).toHaveBeenCalledTimes(2);
    });

    it('不可重试错误应立即抛出', async () => {
      const authError = new LLMError('auth failed', LLMErrorType.AUTH_ERROR, 401, false);
      const fn = vi.fn().mockRejectedValue(authError);

      await expect(withRetry(fn, { maxRetries: 3 })).rejects.toThrow('auth failed');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('超过最大重试次数应抛出最后的错误', async () => {
      const retryableError = new LLMError('server error', LLMErrorType.SERVER_ERROR, 500, true);
      const fn = vi.fn().mockRejectedValue(retryableError);

      await expect(
        withRetry(fn, {
          maxRetries: 2,
          initialDelayMs: 10,
        }),
      ).rejects.toThrow('server error');

      expect(fn).toHaveBeenCalledTimes(3); // 初始 + 2 次重试
    });

    it('onRetry 应收到正确的参数', async () => {
      const error = new LLMError('rate limit', LLMErrorType.RATE_LIMIT, 429, true);
      const fn = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValue('ok');

      const onRetry = vi.fn();
      await withRetry(fn, {
        maxRetries: 3,
        initialDelayMs: 10,
        onRetry,
      });

      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onRetry).toHaveBeenCalledWith(
        error,
        1, // attempt number
        expect.any(Number), // delay
      );
    });

    it('普通 Error 应不重试', async () => {
      const fn = vi.fn().mockRejectedValue(new Error('unknown'));
      await expect(withRetry(fn, { maxRetries: 3 })).rejects.toThrow('unknown');
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });
});
