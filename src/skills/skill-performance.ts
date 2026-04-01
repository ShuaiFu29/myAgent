/**
 * Skill 性能优化模块
 * 提供执行缓存、资源池管理和性能监控
 */

/**
 * 执行缓存项接口
 */
export interface CacheEntry<T> {
  key: string;
  value: T;
  timestamp: number;
  ttl: number;
  hits: number;
}

/**
 * 缓存统计接口
 */
export interface CacheStats {
  size: number;
  entries: number;
  hits: number;
  misses: number;
  hitRate: number;
  averageHits: number;
}

/**
 * 资源池配置接口
 */
export interface ResourcePoolConfig {
  maxSize: number;
  minSize: number;
  acquireTimeout: number;
  releaseTimeout: number;
}

/**
 * 资源接口
 */
export interface Resource {
  id: string;
  inUse: boolean;
  createdAt: Date;
  lastUsedAt: Date;
}

/**
 * Skill 执行缓存类
 */
export class SkillExecutionCache<T = unknown> {
  private cache: Map<string, CacheEntry<T>> = new Map();
  private maxSize: number;
  private defaultTTL: number;
  private stats = {
    hits: 0,
    misses: 0,
  };

  constructor(maxSize: number = 1000, defaultTTL: number = 5 * 60 * 1000) {
    this.maxSize = maxSize;
    this.defaultTTL = defaultTTL;
  }

  /**
   * 生成缓存键
   */
  public generateKey(skillId: string, inputs: Record<string, unknown>): string {
    const inputStr = JSON.stringify(inputs);
    return `${skillId}:${this.hashString(inputStr)}`;
  }

  /**
   * 获取缓存值
   */
  public get(key: string): T | undefined {
    const entry = this.cache.get(key);

    if (!entry) {
      this.stats.misses++;
      return undefined;
    }

    // 检查是否过期
    if (Date.now() - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      this.stats.misses++;
      return undefined;
    }

    entry.hits++;
    entry.timestamp = Date.now();
    this.stats.hits++;
    return entry.value;
  }

  /**
   * 设置缓存值
   */
  public set(key: string, value: T, ttl?: number): void {
    // 如果缓存已满，删除最少使用的项
    if (this.cache.size >= this.maxSize) {
      this.evictLRU();
    }

    this.cache.set(key, {
      key,
      value,
      timestamp: Date.now(),
      ttl: ttl ?? this.defaultTTL,
      hits: 0,
    });
  }

  /**
   * 删除缓存项
   */
  public delete(key: string): boolean {
    return this.cache.delete(key);
  }

  /**
   * 清空缓存
   */
  public clear(): void {
    this.cache.clear();
    this.stats.hits = 0;
    this.stats.misses = 0;
  }

  /**
   * 清理过期项
   */
  public cleanup(): number {
    const now = Date.now();
    let removed = 0;

    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > entry.ttl) {
        this.cache.delete(key);
        removed++;
      }
    }

    return removed;
  }

  /**
   * 获取缓存统计
   */
  public getStats(): CacheStats {
    const total = this.stats.hits + this.stats.misses;
    return {
      size: this.cache.size,
      entries: this.cache.size,
      hits: this.stats.hits,
      misses: this.stats.misses,
      hitRate: total > 0 ? this.stats.hits / total : 0,
      averageHits: this.cache.size > 0 ? this.stats.hits / this.cache.size : 0,
    };
  }

  /**
   * 驱逐最少使用的项
   */
  private evictLRU(): void {
    let lruKey: string | undefined;
    let lruHits = Infinity;
    let lruTime = Infinity;

    for (const [key, entry] of this.cache.entries()) {
      if (entry.hits < lruHits || (entry.hits === lruHits && entry.timestamp < lruTime)) {
        lruKey = key;
        lruHits = entry.hits;
        lruTime = entry.timestamp;
      }
    }

    if (lruKey) {
      this.cache.delete(lruKey);
    }
  }

  /**
   * 简单的哈希函数
   */
  private hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // 转换为 32 位整数
    }
    return Math.abs(hash).toString(16);
  }
}

/**
 * 资源池类
 */
export class ResourcePool<T extends Resource> {
  private resources: T[] = [];
  private available: T[] = [];
  private inUse: Set<string> = new Set();
  private config: ResourcePoolConfig;
  private factory: () => Promise<T>;
  private destroyer?: (resource: T) => Promise<void>;

  constructor(
    config: ResourcePoolConfig,
    factory: () => Promise<T>,
    destroyer?: (resource: T) => Promise<void>
  ) {
    this.config = config;
    this.factory = factory;
    this.destroyer = destroyer;
  }

  /**
   * 初始化资源池
   */
  public async initialize(): Promise<void> {
    for (let i = 0; i < this.config.minSize; i++) {
      const resource = await this.factory();
      this.resources.push(resource);
      this.available.push(resource);
    }
  }

  /**
   * 获取资源
   */
  public async acquire(): Promise<T> {
    const startTime = Date.now();

    while (Date.now() - startTime < this.config.acquireTimeout) {
      // 尝试获取可用资源
      if (this.available.length > 0) {
        const resource = this.available.pop()!;
        resource.inUse = true;
        resource.lastUsedAt = new Date();
        this.inUse.add(resource.id);
        return resource;
      }

      // 如果还有空间，创建新资源
      if (this.resources.length < this.config.maxSize) {
        const resource = await this.factory();
        resource.inUse = true;
        resource.lastUsedAt = new Date();
        this.resources.push(resource);
        this.inUse.add(resource.id);
        return resource;
      }

      // 等待资源释放
      await this.sleep(100);
    }

    throw new Error('Failed to acquire resource within timeout');
  }

  /**
   * 释放资源
   */
  public async release(resource: T): Promise<void> {
    if (!this.inUse.has(resource.id)) {
      throw new Error('Resource not in use');
    }

    resource.inUse = false;
    this.inUse.delete(resource.id);
    this.available.push(resource);
  }

  /**
   * 销毁资源池
   */
  public async destroy(): Promise<void> {
    for (const resource of this.resources) {
      if (this.destroyer) {
        await this.destroyer(resource);
      }
    }
    this.resources = [];
    this.available = [];
    this.inUse.clear();
  }

  /**
   * 获取统计信息
   */
  public getStats(): {
    total: number;
    available: number;
    inUse: number;
    utilization: number;
  } {
    return {
      total: this.resources.length,
      available: this.available.length,
      inUse: this.inUse.size,
      utilization: this.resources.length > 0 ? this.inUse.size / this.resources.length : 0,
    };
  }

  /**
   * 睡眠函数
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * 性能监控类
 */
export class PerformanceMonitor {
  private metrics: Map<string, number[]> = new Map();
  private startTimes: Map<string, number> = new Map();

  /**
   * 开始计时
   */
  public startTimer(label: string): void {
    this.startTimes.set(label, Date.now());
  }

  /**
   * 结束计时
   */
  public endTimer(label: string): number {
    const startTime = this.startTimes.get(label);
    if (!startTime) {
      throw new Error(`Timer ${label} not started`);
    }

    const duration = Date.now() - startTime;
    this.startTimes.delete(label);

    if (!this.metrics.has(label)) {
      this.metrics.set(label, []);
    }
    this.metrics.get(label)!.push(duration);

    return duration;
  }

  /**
   * 记录指标
   */
  public recordMetric(label: string, value: number): void {
    if (!this.metrics.has(label)) {
      this.metrics.set(label, []);
    }
    this.metrics.get(label)!.push(value);
  }

  /**
   * 获取指标统计
   */
  public getMetrics(label: string): {
    count: number;
    min: number;
    max: number;
    average: number;
    median: number;
    p50: number;
    p95: number;
    p99: number;
  } | null {
    const values = this.metrics.get(label);
    if (!values || values.length === 0) {
      return null;
    }

    const sorted = [...values].sort((a, b) => a - b);
    const count = values.length;
    const min = sorted[0];
    const max = sorted[count - 1];
    const average = values.reduce((a, b) => a + b, 0) / count;
    const median = sorted[Math.floor(count / 2)];
    const p50 = sorted[Math.floor(count * 0.50)];
    const p95 = sorted[Math.floor(count * 0.95)];
    const p99 = sorted[Math.floor(count * 0.99)];

    return { count, min, max, average, median, p50, p95, p99 };
  }

  /**
   * 获取所有指标
   */
  public getAllMetrics(): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [label] of this.metrics) {
      result[label] = this.getMetrics(label);
    }
    return result;
  }

  /**
   * 清空指标
   */
  public clear(): void {
    this.metrics.clear();
    this.startTimes.clear();
  }
}
