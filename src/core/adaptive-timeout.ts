/**
 * 工具超时自适应管理器
 *
 * 基于工具的历史执行时间动态调整超时阈值，替代固定的 30 秒。
 *
 * 算法：P95 + 2σ（95 百分位 + 2 倍标准差），但不低于 `minTimeout` 且不高于 `maxTimeout`。
 * 每个工具独立统计，只保留最近 100 次执行记录。
 */

/** 自适应超时配置 */
export interface AdaptiveTimeoutConfig {
  /** 最小超时（毫秒），默认 5_000 */
  minTimeout?: number;
  /** 最大超时（毫秒），默认 300_000（5 分钟） */
  maxTimeout?: number;
  /** 默认超时（毫秒），在无历史数据时使用，默认 30_000 */
  defaultTimeout?: number;
  /** 每个工具保留的最大历史记录数，默认 100 */
  maxHistory?: number;
  /** 最少需要几次历史记录才启用自适应（否则使用默认值），默认 3 */
  minSamples?: number;
}

/** 工具执行时间统计 */
export interface ToolTimingStats {
  /** 执行次数 */
  count: number;
  /** 平均耗时（毫秒） */
  mean: number;
  /** 标准差（毫秒） */
  stdDev: number;
  /** P95 百分位（毫秒） */
  p95: number;
  /** 计算出的自适应超时（毫秒） */
  adaptiveTimeout: number;
  /** 最小耗时 */
  min: number;
  /** 最大耗时 */
  max: number;
}

export class AdaptiveTimeoutManager {
  private executionHistory: Map<string, number[]> = new Map();
  private minTimeout: number;
  private maxTimeout: number;
  private defaultTimeout: number;
  private maxHistory: number;
  private minSamples: number;

  constructor(config?: AdaptiveTimeoutConfig) {
    this.minTimeout = config?.minTimeout ?? 5_000;
    this.maxTimeout = config?.maxTimeout ?? 300_000;
    this.defaultTimeout = config?.defaultTimeout ?? 30_000;
    this.maxHistory = config?.maxHistory ?? 100;
    this.minSamples = config?.minSamples ?? 3;
  }

  /**
   * 记录工具执行耗时
   */
  recordExecution(toolName: string, durationMs: number): void {
    if (!this.executionHistory.has(toolName)) {
      this.executionHistory.set(toolName, []);
    }
    const history = this.executionHistory.get(toolName)!;
    history.push(durationMs);

    // 滑动窗口：只保留最近 maxHistory 次
    if (history.length > this.maxHistory) {
      history.splice(0, history.length - this.maxHistory);
    }
  }

  /**
   * 获取自适应超时（毫秒）
   *
   * 如果历史数据不足 minSamples 次，返回 defaultTimeout。
   * 否则使用 P95 + 2σ 计算，并 clamp 到 [minTimeout, maxTimeout]。
   */
  getAdaptiveTimeout(toolName: string): number {
    const history = this.executionHistory.get(toolName);
    if (!history || history.length < this.minSamples) {
      return this.defaultTimeout;
    }

    const stats = this.calculateStats(history);
    return Math.max(this.minTimeout, Math.min(this.maxTimeout, stats.adaptiveTimeout));
  }

  /**
   * 获取工具的执行时间统计
   */
  getStats(toolName: string): ToolTimingStats | null {
    const history = this.executionHistory.get(toolName);
    if (!history || history.length === 0) return null;
    return this.calculateStats(history);
  }

  /**
   * 获取所有工具的统计信息
   */
  getAllStats(): Map<string, ToolTimingStats> {
    const result = new Map<string, ToolTimingStats>();
    for (const [toolName, history] of this.executionHistory) {
      if (history.length > 0) {
        result.set(toolName, this.calculateStats(history));
      }
    }
    return result;
  }

  /**
   * 计算统计指标
   */
  private calculateStats(history: number[]): ToolTimingStats {
    const n = history.length;
    const sorted = [...history].sort((a, b) => a - b);

    // 均值
    const mean = history.reduce((sum, v) => sum + v, 0) / n;

    // 标准差
    const variance = history.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / n;
    const stdDev = Math.sqrt(variance);

    // P95
    const p95Index = Math.min(Math.floor(n * 0.95), n - 1);
    const p95 = sorted[p95Index];

    // 自适应超时 = P95 + 2σ，至少 defaultTimeout 的 50%
    const adaptiveTimeout = Math.max(
      this.defaultTimeout * 0.5,
      Math.ceil(p95 + 2 * stdDev),
    );

    return {
      count: n,
      mean: Math.round(mean),
      stdDev: Math.round(stdDev),
      p95,
      adaptiveTimeout: Math.max(this.minTimeout, Math.min(this.maxTimeout, adaptiveTimeout)),
      min: sorted[0],
      max: sorted[n - 1],
    };
  }

  /** 清空所有历史数据 */
  clear(): void {
    this.executionHistory.clear();
  }

  /** 获取已记录的工具数量 */
  get toolCount(): number {
    return this.executionHistory.size;
  }
}
