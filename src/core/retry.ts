/**
 * 重试机制
 *
 * 提供可配置的指数退避重试策略，用于处理 LLM API 的瞬态错误（限流、服务端错误、网络错误）。
 */

import { LLMError } from './types.js';

export interface RetryConfig {
  /** 最大重试次数，默认 3 */
  maxRetries: number;
  /** 初始延迟（ms），默认 1000 */
  initialDelayMs: number;
  /** 最大延迟（ms），默认 30000 */
  maxDelayMs: number;
  /** 退避倍数，默认 2 */
  backoffMultiplier: number;
  /** 重试通知回调 */
  onRetry?: (error: LLMError, attempt: number, delayMs: number) => void;
}

const DEFAULT_CONFIG: RetryConfig = {
  maxRetries: 5,
  initialDelayMs: 3000,
  maxDelayMs: 60_000,
  backoffMultiplier: 2,
};

/**
 * 针对 rate_limit 错误的重试配置
 * Kimi 免费版 RPM 很低（约 3 RPM），需要更长的退避间隔
 */
export const RATE_LIMIT_RETRY_CONFIG: Partial<RetryConfig> = {
  maxRetries: 6,
  initialDelayMs: 10_000,   // 10 秒起步
  maxDelayMs: 120_000,      // 最长 2 分钟
  backoffMultiplier: 2,     // 10s → 20s → 40s → 80s → 120s → 120s
};

/**
 * 计算指数退避延迟（带抖动）
 */
export function calculateDelay(
  attempt: number,
  initialDelayMs: number,
  maxDelayMs: number,
  backoffMultiplier: number,
): number {
  const baseDelay = initialDelayMs * Math.pow(backoffMultiplier, attempt);
  // 添加 ±25% 的随机抖动以避免"雷群效应"
  const jitter = baseDelay * 0.25 * (Math.random() * 2 - 1);
  return Math.min(baseDelay + jitter, maxDelayMs);
}

/**
 * 判断错误是否可重试
 */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof LLMError) {
    return error.retryable;
  }
  return false;
}

/**
 * 带重试逻辑的执行器
 *
 * @param fn - 要执行的异步函数
 * @param config - 重试配置（可选，合并默认配置）
 * @param signal - AbortSignal，用于中断重试（如用户按 Ctrl+C）
 * @returns fn 的返回值
 * @throws 最终失败时抛出最后一次的错误
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config?: Partial<RetryConfig>,
  signal?: AbortSignal,
): Promise<T> {
  const cfg: RetryConfig = { ...DEFAULT_CONFIG, ...config };

  let lastError: unknown;

  for (let attempt = 0; attempt <= cfg.maxRetries; attempt++) {
    // 检查是否被中断
    if (signal?.aborted) {
      throw new Error('请求被用户中断');
    }

    try {
      return await fn();
    } catch (error) {
      lastError = error;

      // 最后一次尝试或不可重试的错误 → 直接抛出
      if (attempt >= cfg.maxRetries || !isRetryableError(error)) {
        throw error;
      }

      const delayMs = calculateDelay(
        attempt,
        cfg.initialDelayMs,
        cfg.maxDelayMs,
        cfg.backoffMultiplier,
      );

      // 通知重试
      cfg.onRetry?.(error as LLMError, attempt + 1, delayMs);

      // 等待（支持中断）
      await sleepWithSignal(delayMs, signal);
    }
  }

  // 理论上不会到达这里，但 TS 要求
  throw lastError;
}

/**
 * 支持 AbortSignal 的 sleep 函数
 */
function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('请求被用户中断'));
      return;
    }

    const timeoutId = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timeoutId);
      reject(new Error('请求被用户中断'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** 简单 sleep */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
