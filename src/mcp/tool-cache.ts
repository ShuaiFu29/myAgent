/**
 * MCP 工具缓存模块
 * 缓存工具定义和执行结果
 */

/**
 * 缓存项接口
 */
export interface CacheEntry<T> {
  key: string;
  value: T;
  timestamp: number;
  ttl: number;
  hits: number;
  lastAccessed: number;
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
 * MCP 工具缓存类
 */
export class MCPToolCache<T = unknown> {
  private cache: Map<string, CacheEntry<T>> = new Map();
  private maxSize: number;
  private defaultTTL: number;
  private hits: number = 0;
  private misses: number = 0;

  constructor(maxSize: number = 100, defaultTTL: number = 5 * 60 * 1000) {
    this.maxSize = maxSize;
    this.defaultTTL = defaultTTL;
  }

  /**
   * 设置缓存
   */
  public set(key: string, value: T, ttl?: number): void {
    const now = Date.now();
    const entryTTL = ttl || this.defaultTTL;

    // 如果缓存已存在，更新它
    if (this.cache.has(key)) {
      const entry = this.cache.get(key)!;
      entry.value = value;
      entry.timestamp = now;
      entry.ttl = entryTTL;
      entry.lastAccessed = now;
      return;
    }

    // 如果缓存满了，删除最少使用的项
    if (this.cache.size >= this.maxSize) {
      this.evictLRU();
    }

    // 添加新缓存项
    this.cache.set(key, {
      key,
      value,
      timestamp: now,
      ttl: entryTTL,
      hits: 0,
      lastAccessed: now,
    });

    // 如果仍然超过 maxSize，继续淘汰
    while (this.cache.size > this.maxSize) {
      this.evictLRU();
    }
  }

  /**
   * 获取缓存
   */
  public get(key: string): T | undefined {
    const entry = this.cache.get(key);

    if (!entry) {
      this.misses++;
      return undefined;
    }

    // 检查是否过期
    if (Date.now() - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      this.misses++;
      return undefined;
    }

    // 更新访问信息
    entry.hits++;
    entry.lastAccessed = Date.now();
    this.hits++;

    return entry.value;
  }

  /**
   * 检查缓存是否存在
   */
  public has(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) {
      return false;
    }

    // 检查是否过期
    if (Date.now() - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      return false;
    }

    return true;
  }

  /**
   * 删除缓存
   */
  public delete(key: string): boolean {
    return this.cache.delete(key);
  }

  /**
   * 清空所有缓存
   */
  public clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * 删除过期缓存
   */
  public removeExpired(): number {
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
   * 删除最少使用的项 (LRU)
   */
  private evictLRU(): void {
    let lruKey: string | null = null;
    let lruTime = Date.now();

    for (const [key, entry] of this.cache.entries()) {
      if (entry.lastAccessed < lruTime) {
        lruTime = entry.lastAccessed;
        lruKey = key;
      }
    }

    if (lruKey) {
      this.cache.delete(lruKey);
    }
  }

  /**
   * 获取缓存统计
   */
  public getStats(): CacheStats {
    const entries = Array.from(this.cache.values());
    const totalHits = entries.reduce((sum, e) => sum + e.hits, 0);
    const totalRequests = this.hits + this.misses;

    return {
      size: this.cache.size,
      entries: entries.length,
      hits: this.hits,
      misses: this.misses,
      hitRate: totalRequests > 0 ? this.hits / totalRequests : 0,
      averageHits: entries.length > 0 ? totalHits / entries.length : 0,
    };
  }

  /**
   * 获取所有缓存键
   */
  public keys(): string[] {
    return Array.from(this.cache.keys());
  }

  /**
   * 获取所有缓存值
   */
  public values(): T[] {
    return Array.from(this.cache.values()).map(e => e.value);
  }

  /**
   * 获取缓存大小
   */
  public size(): number {
    return this.cache.size;
  }
}

/**
 * 工具定义缓存
 */
export interface ToolDefinition {
  id: string;
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

/**
 * 工具执行结果缓存
 */
export interface ToolExecutionResult {
  toolId: string;
  input: unknown;
  output: unknown;
  executedAt: number;
  duration: number;
}

/**
 * MCP 工具缓存管理器
 */
export class MCPToolCacheManager {
  private definitionCache: MCPToolCache<ToolDefinition>;
  private resultCache: MCPToolCache<ToolExecutionResult>;

  constructor(
    maxDefinitions: number = 100,
    maxResults: number = 1000,
    definitionTTL: number = 24 * 60 * 60 * 1000, // 24 小时
    resultTTL: number = 60 * 60 * 1000 // 1 小时
  ) {
    this.definitionCache = new MCPToolCache<ToolDefinition>(maxDefinitions, definitionTTL);
    this.resultCache = new MCPToolCache<ToolExecutionResult>(maxResults, resultTTL);
  }

  /**
   * 缓存工具定义
   */
  public cacheToolDefinition(tool: ToolDefinition): void {
    this.definitionCache.set(tool.id, tool);
  }

  /**
   * 获取缓存的工具定义
   */
  public getToolDefinition(toolId: string): ToolDefinition | undefined {
    return this.definitionCache.get(toolId);
  }

  /**
   * 缓存工具执行结果
   */
  public cacheExecutionResult(result: ToolExecutionResult): void {
    const key = `${result.toolId}:${JSON.stringify(result.input)}`;
    this.resultCache.set(key, result);
  }

  /**
   * 获取缓存的执行结果
   */
  public getExecutionResult(toolId: string, input: unknown): ToolExecutionResult | undefined {
    const key = `${toolId}:${JSON.stringify(input)}`;
    return this.resultCache.get(key);
  }

  /**
   * 清除工具定义缓存
   */
  public clearDefinitionCache(): void {
    this.definitionCache.clear();
  }

  /**
   * 清除执行结果缓存
   */
  public clearResultCache(): void {
    this.resultCache.clear();
  }

  /**
   * 清除所有缓存
   */
  public clearAll(): void {
    this.definitionCache.clear();
    this.resultCache.clear();
  }

  /**
   * 获取缓存统计
   */
  public getStats(): {
    definitions: CacheStats;
    results: CacheStats;
  } {
    return {
      definitions: this.definitionCache.getStats(),
      results: this.resultCache.getStats(),
    };
  }

  /**
   * 清除过期缓存
   */
  public removeExpired(): { definitions: number; results: number } {
    return {
      definitions: this.definitionCache.removeExpired(),
      results: this.resultCache.removeExpired(),
    };
  }
}
