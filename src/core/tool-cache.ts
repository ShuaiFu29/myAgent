/**
 * 工具结果缓存系统
 *
 * 用于缓存工具执行结果，避免重复执行相同的工具调用。
 * 支持 TTL（生存时间）、大小限制和智能清理。
 */

import type { ToolExecuteResult } from './types.js';

/** 缓存条目 */
interface CacheEntry {
  result: ToolExecuteResult;
  timestamp: number;
  ttl: number; // 毫秒
  size: number; // 字节数
}

/** 缓存统计信息 */
export interface CacheStats {
  hits: number;
  misses: number;
  evictions: number;
  totalSize: number;
  entryCount: number;
  hitRate: number;
}

/**
 * 工具结果缓存
 *
 * 特性：
 * - 基于工具名称和参数的哈希缓存
 * - TTL 支持（默认 5 分钟）
 * - 大小限制（默认 100MB）
 * - LRU 淘汰策略
 * - 统计信息追踪
 */
export class ToolCache {
  private cache = new Map<string, CacheEntry>();
  private accessOrder: string[] = []; // 用于 LRU 追踪
  private stats = {
    hits: 0,
    misses: 0,
    evictions: 0,
  };

  /** 最大缓存大小（字节） */
  private maxSize: number;
  /** 默认 TTL（毫秒） */
  private defaultTTL: number;
  /** 是否启用缓存 */
  private enabled: boolean;

  constructor(options?: {
    maxSize?: number; // 默认 100MB
    defaultTTL?: number; // 默认 5 分钟
    enabled?: boolean; // 默认启用
  }) {
    this.maxSize = options?.maxSize ?? 100 * 1024 * 1024; // 100MB
    this.defaultTTL = options?.defaultTTL ?? 5 * 60 * 1000; // 5 分钟
    this.enabled = options?.enabled !== false;
  }

  /**
   * 生成缓存键
   * 基于工具名称和参数的哈希
   */
  private generateKey(toolName: string, params: Record<string, unknown>): string {
    // 对参数进行规范化排序，确保相同参数生成相同的键
    const sortedParams = JSON.stringify(params, Object.keys(params).sort());
    return `${toolName}:${this.simpleHash(sortedParams)}`;
  }

  /**
   * 简单的哈希函数
   */
  private simpleHash(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // 转换为 32 位整数
    }
    return Math.abs(hash).toString(16);
  }

  /**
   * 检查缓存条目是否已过期
   */
  private isExpired(entry: CacheEntry): boolean {
    return Date.now() - entry.timestamp > entry.ttl;
  }

  /**
   * 获取缓存的结果
   */
  get(toolName: string, params: Record<string, unknown>): ToolExecuteResult | null {
    if (!this.enabled) {
      this.stats.misses++;
      return null;
    }

    const key = this.generateKey(toolName, params);
    const entry = this.cache.get(key);

    if (!entry) {
      this.stats.misses++;
      return null;
    }

    // 检查是否过期
    if (this.isExpired(entry)) {
      this.cache.delete(key);
      this.stats.misses++;
      return null;
    }

    // 更新 LRU 顺序
    this.updateAccessOrder(key);

    this.stats.hits++;
    return entry.result;
  }

  /**
   * 设置缓存
   */
  set(
    toolName: string,
    params: Record<string, unknown>,
    result: ToolExecuteResult,
    ttl?: number,
  ): void {
    if (!this.enabled) {
      return;
    }

    const key = this.generateKey(toolName, params);
    const size = this.estimateSize(result);

    // 如果单个结果超过最大缓存大小，不缓存
    if (size > this.maxSize) {
      return;
    }

    // 删除旧条目（如果存在）
    if (this.cache.has(key)) {
      const oldEntry = this.cache.get(key)!;
      this.cache.delete(key);
      this.removeFromAccessOrder(key);
    }

    // 检查是否需要清理空间
    const currentSize = this.getTotalSize();
    if (currentSize + size > this.maxSize) {
      this.evictLRU(currentSize + size - this.maxSize);
    }

    // 添加新条目
    const entry: CacheEntry = {
      result,
      timestamp: Date.now(),
      ttl: ttl ?? this.defaultTTL,
      size,
    };

    this.cache.set(key, entry);
    this.accessOrder.push(key);
  }

  /**
   * 估计对象大小（粗略估计）
   */
  private estimateSize(obj: unknown): number {
    const str = JSON.stringify(obj);
    return str.length * 2; // 每个字符约 2 字节
  }

  /**
   * 获取总缓存大小
   */
  private getTotalSize(): number {
    let total = 0;
    for (const entry of this.cache.values()) {
      total += entry.size;
    }
    return total;
  }

  /**
   * 更新访问顺序（移到末尾）
   */
  private updateAccessOrder(key: string): void {
    const index = this.accessOrder.indexOf(key);
    if (index > -1) {
      this.accessOrder.splice(index, 1);
    }
    this.accessOrder.push(key);
  }

  /**
   * 从访问顺序中移除
   */
  private removeFromAccessOrder(key: string): void {
    const index = this.accessOrder.indexOf(key);
    if (index > -1) {
      this.accessOrder.splice(index, 1);
    }
  }

  /**
   * LRU 淘汰：删除最少使用的条目
   */
  private evictLRU(targetSize: number): void {
    let freedSize = 0;

    while (freedSize < targetSize && this.accessOrder.length > 0) {
      const key = this.accessOrder.shift()!;
      const entry = this.cache.get(key);

      if (entry) {
        freedSize += entry.size;
        this.cache.delete(key);
        this.stats.evictions++;
      }
    }
  }

  /**
   * 清空所有缓存
   */
  clear(): void {
    this.cache.clear();
    this.accessOrder = [];
  }

  /**
   * 禁用缓存
   */
  disable(): void {
    this.enabled = false;
  }

  /**
   * 启用缓存
   */
  enable(): void {
    this.enabled = true;
  }

  /**
   * 获取缓存统计信息
   */
  getStats(): CacheStats {
    const total = this.stats.hits + this.stats.misses;
    return {
      hits: this.stats.hits,
      misses: this.stats.misses,
      evictions: this.stats.evictions,
      totalSize: this.getTotalSize(),
      entryCount: this.cache.size,
      hitRate: total > 0 ? this.stats.hits / total : 0,
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      hits: 0,
      misses: 0,
      evictions: 0,
    };
  }

  /**
   * 清理过期条目
   */
  cleanup(): number {
    let cleaned = 0;
    const keysToDelete: string[] = [];

    for (const [key, entry] of this.cache.entries()) {
      if (this.isExpired(entry)) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      this.cache.delete(key);
      this.removeFromAccessOrder(key);
      cleaned++;
    }

    return cleaned;
  }

  /**
   * 定期清理任务（建议每 5 分钟运行一次）
   */
  startPeriodicCleanup(intervalMs: number = 5 * 60 * 1000): NodeJS.Timer {
    return setInterval(() => {
      this.cleanup();
    }, intervalMs);
  }
}
