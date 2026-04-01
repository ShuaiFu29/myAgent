/**
 * 断路器模式 (Circuit Breaker)
 *
 * 防止工具连续失败导致级联故障。
 *
 * 三种状态：
 *   CLOSED  → 正常运行，允许请求通过
 *   OPEN    → 断路器打开，快速失败（拒绝请求）
 *   HALF_OPEN → 允许有限的试探请求，成功则恢复 CLOSED
 *
 * 状态转换：
 *   CLOSED  → (连续失败 ≥ threshold)  → OPEN
 *   OPEN    → (等待 resetTimeout 后)   → HALF_OPEN
 *   HALF_OPEN → (试探成功)             → CLOSED
 *   HALF_OPEN → (试探失败)             → OPEN
 *
 * 使用方法：
 *   const registry = new CircuitBreakerRegistry();
 *   const result = await registry.execute('read_file', () => tool.execute(params));
 */

import { getLogger, type StructuredLogger } from './structured-logger.js';

// ── 类型 ──────────────────────────────────────────────────────

/** 断路器状态 */
export enum CircuitState {
  /** 正常运行 */
  CLOSED = 'closed',
  /** 断路器打开，快速拒绝 */
  OPEN = 'open',
  /** 半开状态，允许试探 */
  HALF_OPEN = 'half_open',
}

/** 单个断路器配置 */
export interface CircuitBreakerConfig {
  /** 触发断路的连续失败次数阈值（默认 5） */
  failureThreshold: number;
  /** 从 OPEN 转为 HALF_OPEN 的等待时间（毫秒，默认 60s） */
  resetTimeoutMs: number;
  /** HALF_OPEN 状态下允许的试探请求数（默认 1） */
  halfOpenRequests: number;
  /** 统计窗口时间（毫秒，默认 120s）— 超出窗口的失败不计入 */
  windowMs: number;
}

/** 断路器快照（用于状态查询） */
export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  failures: number;
  successes: number;
  consecutiveFailures: number;
  lastFailureTime: number | null;
  lastSuccessTime: number | null;
  totalRequests: number;
  rejectedRequests: number;
}

/** 断路器注册表配置 */
export interface CircuitBreakerRegistryConfig {
  /** 默认断路器配置 */
  defaults?: Partial<CircuitBreakerConfig>;
  /** 按工具名覆盖配置 */
  overrides?: Record<string, Partial<CircuitBreakerConfig>>;
  /** 状态变更回调 */
  onStateChange?: (name: string, from: CircuitState, to: CircuitState) => void;
}

// ── 默认配置 ──────────────────────────────────────────────────

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  resetTimeoutMs: 60_000,
  halfOpenRequests: 1,
  windowMs: 120_000,
};

// ── 错误 ──────────────────────────────────────────────────────

/** 断路器打开时抛出的错误 */
export class CircuitOpenError extends Error {
  readonly toolName: string;
  readonly remainingMs: number;

  constructor(toolName: string, remainingMs: number) {
    super(
      `工具 "${toolName}" 因连续失败已被暂时禁用，` +
      `将在 ${Math.ceil(remainingMs / 1000)} 秒后自动恢复。`,
    );
    this.name = 'CircuitOpenError';
    this.toolName = toolName;
    this.remainingMs = remainingMs;
  }
}

// ── 单个断路器 ─────────────────────────────────────────────────

class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private config: CircuitBreakerConfig;

  /** 时间窗口内的失败记录 (timestamp[]) */
  private failureTimestamps: number[] = [];
  /** 连续失败计数 */
  private consecutiveFailures = 0;
  /** 成功计数 */
  private successCount = 0;
  /** 总请求数 */
  private totalRequests = 0;
  /** 被拒绝的请求数 */
  private rejectedRequests = 0;
  /** 最后失败时间 */
  private lastFailureTime: number | null = null;
  /** 最后成功时间 */
  private lastSuccessTime: number | null = null;
  /** 进入 OPEN 状态的时间 */
  private openedAt: number | null = null;
  /** HALF_OPEN 状态下的试探请求计数 */
  private halfOpenAttempts = 0;

  constructor(config: CircuitBreakerConfig) {
    this.config = config;
  }

  /** 获取当前状态 */
  getState(): CircuitState {
    // 检查是否应该从 OPEN 转为 HALF_OPEN
    if (this.state === CircuitState.OPEN && this.openedAt) {
      const elapsed = Date.now() - this.openedAt;
      if (elapsed >= this.config.resetTimeoutMs) {
        this.state = CircuitState.HALF_OPEN;
        this.halfOpenAttempts = 0;
      }
    }
    return this.state;
  }

  /** 检查是否允许请求通过 */
  canExecute(): boolean {
    const currentState = this.getState();

    switch (currentState) {
      case CircuitState.CLOSED:
        return true;
      case CircuitState.OPEN:
        return false;
      case CircuitState.HALF_OPEN:
        return this.halfOpenAttempts < this.config.halfOpenRequests;
    }
  }

  /** 获取 OPEN 状态剩余时间 */
  getRemainingOpenTime(): number {
    if (this.state !== CircuitState.OPEN || !this.openedAt) return 0;
    const elapsed = Date.now() - this.openedAt;
    return Math.max(0, this.config.resetTimeoutMs - elapsed);
  }

  /** 记录成功 */
  recordSuccess(): void {
    this.totalRequests++;
    this.successCount++;
    this.consecutiveFailures = 0;
    this.lastSuccessTime = Date.now();

    if (this.state === CircuitState.HALF_OPEN) {
      // 试探成功 → 恢复 CLOSED
      this.state = CircuitState.CLOSED;
      this.openedAt = null;
      this.failureTimestamps = [];
    }
  }

  /** 记录失败 */
  recordFailure(): CircuitState {
    const now = Date.now();
    this.totalRequests++;
    this.consecutiveFailures++;
    this.lastFailureTime = now;
    this.failureTimestamps.push(now);

    // 清理窗口外的失败记录
    const windowStart = now - this.config.windowMs;
    this.failureTimestamps = this.failureTimestamps.filter(t => t >= windowStart);

    if (this.state === CircuitState.HALF_OPEN) {
      // 试探失败 → 重新打开
      this.trip();
      return CircuitState.OPEN;
    }

    // CLOSED 状态下检查是否触发断路
    if (this.failureTimestamps.length >= this.config.failureThreshold) {
      this.trip();
      return CircuitState.OPEN;
    }

    return this.state;
  }

  /** 记录被拒绝 */
  recordRejection(): void {
    this.rejectedRequests++;
  }

  /** 触发断路（转为 OPEN） */
  private trip(): void {
    this.state = CircuitState.OPEN;
    this.openedAt = Date.now();
  }

  /** 手动重置断路器 */
  reset(): void {
    this.state = CircuitState.CLOSED;
    this.consecutiveFailures = 0;
    this.failureTimestamps = [];
    this.openedAt = null;
    this.halfOpenAttempts = 0;
  }

  /** 获取快照 */
  getSnapshot(name: string): CircuitBreakerSnapshot {
    return {
      name,
      state: this.getState(),
      failures: this.failureTimestamps.length,
      successes: this.successCount,
      consecutiveFailures: this.consecutiveFailures,
      lastFailureTime: this.lastFailureTime,
      lastSuccessTime: this.lastSuccessTime,
      totalRequests: this.totalRequests,
      rejectedRequests: this.rejectedRequests,
    };
  }

  /** 在 HALF_OPEN 中增加试探计数 */
  incrementHalfOpenAttempts(): void {
    this.halfOpenAttempts++;
  }
}

// ── 断路器注册表 ─────────────────────────────────────────────

/**
 * 断路器注册表
 *
 * 为每个工具自动创建和管理独立的断路器实例。
 * 用法：
 *   const registry = new CircuitBreakerRegistry();
 *   const result = await registry.execute('read_file', () => tool.execute(params));
 */
export class CircuitBreakerRegistry {
  private breakers: Map<string, CircuitBreaker> = new Map();
  private config: CircuitBreakerRegistryConfig;
  private logger: StructuredLogger;

  constructor(config?: CircuitBreakerRegistryConfig) {
    this.config = config ?? {};
    this.logger = getLogger('CircuitBreaker');
  }

  /**
   * 通过断路器执行工具函数
   *
   * @param toolName - 工具名称（作为断路器 key）
   * @param fn - 要执行的异步函数
   * @returns 执行结果
   * @throws CircuitOpenError - 断路器打开时
   */
  async execute<T>(toolName: string, fn: () => Promise<T>): Promise<T> {
    const breaker = this.getOrCreate(toolName);

    // 1. 检查断路器状态
    if (!breaker.canExecute()) {
      breaker.recordRejection();
      const remaining = breaker.getRemainingOpenTime();
      throw new CircuitOpenError(toolName, remaining);
    }

    // 2. 在 HALF_OPEN 状态中标记试探
    if (breaker.getState() === CircuitState.HALF_OPEN) {
      breaker.incrementHalfOpenAttempts();
    }

    // 3. 执行
    const previousState = breaker.getState();
    try {
      const result = await fn();
      breaker.recordSuccess();
      const newState = breaker.getState();
      if (previousState !== newState) {
        this.onStateChange(toolName, previousState, newState);
      }
      return result;
    } catch (error) {
      const newState = breaker.recordFailure();
      if (previousState !== newState) {
        this.onStateChange(toolName, previousState, newState);
      }
      throw error;
    }
  }

  /**
   * 获取指定工具的断路器快照
   */
  getSnapshot(toolName: string): CircuitBreakerSnapshot | null {
    const breaker = this.breakers.get(toolName);
    return breaker ? breaker.getSnapshot(toolName) : null;
  }

  /**
   * 获取所有断路器的快照
   */
  getAllSnapshots(): CircuitBreakerSnapshot[] {
    const snapshots: CircuitBreakerSnapshot[] = [];
    for (const [name, breaker] of this.breakers) {
      snapshots.push(breaker.getSnapshot(name));
    }
    return snapshots;
  }

  /**
   * 获取当前处于 OPEN 状态的工具列表
   */
  getOpenCircuits(): CircuitBreakerSnapshot[] {
    return this.getAllSnapshots().filter(s => s.state === CircuitState.OPEN);
  }

  /**
   * 手动重置指定工具的断路器
   */
  reset(toolName: string): void {
    const breaker = this.breakers.get(toolName);
    if (breaker) {
      const previousState = breaker.getState();
      breaker.reset();
      if (previousState !== CircuitState.CLOSED) {
        this.onStateChange(toolName, previousState, CircuitState.CLOSED);
      }
    }
  }

  /**
   * 重置所有断路器
   */
  resetAll(): void {
    for (const [name] of this.breakers) {
      this.reset(name);
    }
  }

  /**
   * 格式化状态报告
   */
  formatReport(): string {
    const snapshots = this.getAllSnapshots();
    if (snapshots.length === 0) {
      return '断路器：无记录。';
    }

    const lines: string[] = ['## 断路器状态', ''];

    // 按状态排序：OPEN > HALF_OPEN > CLOSED
    const stateOrder: Record<CircuitState, number> = {
      [CircuitState.OPEN]: 0,
      [CircuitState.HALF_OPEN]: 1,
      [CircuitState.CLOSED]: 2,
    };
    snapshots.sort((a, b) => stateOrder[a.state] - stateOrder[b.state]);

    const stateIcons: Record<CircuitState, string> = {
      [CircuitState.OPEN]: '🔴',
      [CircuitState.HALF_OPEN]: '🟡',
      [CircuitState.CLOSED]: '🟢',
    };

    const stateLabels: Record<CircuitState, string> = {
      [CircuitState.OPEN]: '已断路',
      [CircuitState.HALF_OPEN]: '试探中',
      [CircuitState.CLOSED]: '正常',
    };

    for (const snap of snapshots) {
      const icon = stateIcons[snap.state];
      const label = stateLabels[snap.state];
      const stats = `请求 ${snap.totalRequests} | 失败 ${snap.failures} | 拒绝 ${snap.rejectedRequests}`;
      lines.push(`${icon} **${snap.name}** — ${label} (${stats})`);
    }

    return lines.join('\n');
  }

  // ── 内部方法 ────────────────────────────────────────────────

  /** 获取或创建断路器 */
  private getOrCreate(toolName: string): CircuitBreaker {
    let breaker = this.breakers.get(toolName);
    if (!breaker) {
      const config = this.resolveConfig(toolName);
      breaker = new CircuitBreaker(config);
      this.breakers.set(toolName, breaker);
    }
    return breaker;
  }

  /** 解析配置（defaults + overrides） */
  private resolveConfig(toolName: string): CircuitBreakerConfig {
    const defaults = { ...DEFAULT_CONFIG, ...this.config.defaults };
    const override = this.config.overrides?.[toolName];
    return override ? { ...defaults, ...override } : defaults;
  }

  /** 状态变更处理 */
  private onStateChange(name: string, from: CircuitState, to: CircuitState): void {
    const stateLabels: Record<CircuitState, string> = {
      [CircuitState.OPEN]: '已断路',
      [CircuitState.HALF_OPEN]: '试探中',
      [CircuitState.CLOSED]: '正常',
    };

    if (to === CircuitState.OPEN) {
      this.logger.warn(`断路器 "${name}": ${stateLabels[from]} → ${stateLabels[to]}`);
    } else {
      this.logger.info(`断路器 "${name}": ${stateLabels[from]} → ${stateLabels[to]}`);
    }

    this.config.onStateChange?.(name, from, to);
  }
}
