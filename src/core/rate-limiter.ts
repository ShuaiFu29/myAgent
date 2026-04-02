/**
 * API 调用速率限制器
 *
 * 使用令牌桶算法（Token Bucket）控制 API 调用频率，
 * 防止短时间内发送过多请求导致 429 Rate Limit。
 *
 * 特性：
 * - 按 Provider 独立限速
 * - 自动等待（不是直接拒绝）
 * - 支持突发流量
 */

import chalk from 'chalk';

/** 速率限制配置 */
export interface RateLimiterConfig {
  /** 每秒允许的最大请求数 */
  maxRequestsPerSecond?: number;
  /** 每分钟允许的最大请求数 */
  maxRequestsPerMinute?: number;
  /** 桶容量（允许的突发数量） */
  burstCapacity?: number;
}

/**
 * 令牌桶速率限制器
 */
export class RateLimiter {
  private tokens: number;
  private maxTokens: number;
  private refillRate: number; // 每毫秒补充的令牌数
  private lastRefill: number;
  private requestTimestamps: number[] = []; // 最近 60 秒的请求时间戳
  private maxRequestsPerMinute: number;
  /** 统计 */
  private totalRequests = 0;
  private totalWaitMs = 0;
  private throttledCount = 0;

  constructor(config?: RateLimiterConfig) {
    const rps = config?.maxRequestsPerSecond ?? 10;
    this.maxTokens = config?.burstCapacity ?? Math.max(rps * 2, 5);
    this.tokens = this.maxTokens;
    this.refillRate = rps / 1000; // 令牌/毫秒
    this.lastRefill = Date.now();
    this.maxRequestsPerMinute = config?.maxRequestsPerMinute ?? 60;
  }

  /**
   * 获取一个令牌（如果需要则等待）
   *
   * @returns 等待的毫秒数（0 表示立即获取）
   */
  async acquire(): Promise<number> {
    this.totalRequests++;
    this.refill();

    // 检查每分钟限制
    const now = Date.now();
    this.requestTimestamps = this.requestTimestamps.filter((t) => now - t < 60_000);
    if (this.requestTimestamps.length >= this.maxRequestsPerMinute) {
      const oldestInWindow = this.requestTimestamps[0];
      const waitMs = 60_000 - (now - oldestInWindow) + 100; // 多等 100ms 余量
      this.throttledCount++;
      this.totalWaitMs += waitMs;
      await this.sleep(waitMs);
      this.requestTimestamps.push(Date.now());
      return waitMs;
    }

    // 检查令牌桶
    if (this.tokens >= 1) {
      this.tokens -= 1;
      this.requestTimestamps.push(now);
      return 0;
    }

    // 需要等待令牌补充
    const waitMs = Math.ceil((1 - this.tokens) / this.refillRate);
    this.throttledCount++;
    this.totalWaitMs += waitMs;
    await this.sleep(waitMs);
    this.refill();
    this.tokens -= 1;
    this.requestTimestamps.push(Date.now());
    return waitMs;
  }

  /**
   * 检查是否可以立即获取令牌（不等待）
   */
  canAcquire(): boolean {
    this.refill();
    return this.tokens >= 1;
  }

  /**
   * 获取统计信息
   */
  getStats(): { totalRequests: number; throttledCount: number; totalWaitMs: number; currentTokens: number } {
    this.refill();
    return {
      totalRequests: this.totalRequests,
      throttledCount: this.throttledCount,
      totalWaitMs: this.totalWaitMs,
      currentTokens: Math.floor(this.tokens),
    };
  }

  /**
   * 格式化统计报告
   */
  formatReport(): string {
    const stats = this.getStats();
    const lines: string[] = [];
    lines.push(chalk.bold('\n  🚦 速率限制状态\n'));
    lines.push(`  ${chalk.dim('总请求数:')}  ${stats.totalRequests}`);
    lines.push(`  ${chalk.dim('被限制次数:')} ${stats.throttledCount}`);
    lines.push(`  ${chalk.dim('累计等待:')}  ${stats.totalWaitMs}ms`);
    lines.push(`  ${chalk.dim('当前令牌:')}  ${stats.currentTokens}/${this.maxTokens}`);
    lines.push(`  ${chalk.dim('限速配置:')}  ${Math.round(this.refillRate * 1000)}/s, ${this.maxRequestsPerMinute}/min`);
    lines.push('');
    return lines.join('\n');
  }

  /** 重置限制器 */
  reset(): void {
    this.tokens = this.maxTokens;
    this.lastRefill = Date.now();
    this.requestTimestamps = [];
    this.totalRequests = 0;
    this.totalWaitMs = 0;
    this.throttledCount = 0;
  }

  /** 补充令牌 */
  private refill(): void {
    const now = Date.now();
    const elapsed = now - this.lastRefill;
    this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.refillRate);
    this.lastRefill = now;
  }

  /** 异步等待 */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
