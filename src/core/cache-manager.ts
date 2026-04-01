/**
 * 缓存管理器 - 用于缓存工具执行结果和其他频繁访问的数据
 */

export interface CacheEntry<T> {
  value: T;
  timestamp: number;
  ttl?: number; // 生存时间（毫秒），undefined 表示永久
}

export interface CacheStats {
  hits: number;
  misses: number;
  size: number;
  hitRate: number;
}

export class CacheManager {
  private cache: Map<string, CacheEntry<unknown>> = new Map();
  private hits = 0;
  private misses = 0;
  private maxSize: number;

  constructor(maxSize: number = 1000) {
    this.maxSize = maxSize;
  }

  /**
   * 生成缓存键
   */
  private generateKey(namespace: string, ...args: unknown[]): string {
    const argStr = args.map(arg => {
      if (typeof arg === 'object') {
        return JSON.stringify(arg);
      }
      return String(arg);
    }).join(':');
    return `${namespace}:${argStr}`;
  }

  /**
   * 设置缓存
   */
  set<T>(namespace: string, value: T, ttl?: number, ...args: unknown[]): void {
    const key = this.generateKey(namespace, ...args);
    
    // 如果缓存已满，删除最旧的条目
    if (this.cache.size >= this.maxSize) {
      const oldestKey = Array.from(this.cache.entries())
        .sort((a, b) => a[1].timestamp - b[1].timestamp)[0][0];
      this.cache.delete(oldestKey);
    }

    this.cache.set(key, {
      value,
      timestamp: Date.now(),
      ttl
    });
  }

  /**
   * 获取缓存
   */
  get<T>(namespace: string, ...args: unknown[]): T | null {
    const key = this.generateKey(namespace, ...args);
    const entry = this.cache.get(key);

    if (!entry) {
      this.misses++;
      return null;
    }

    // 检查 TTL
    if (entry.ttl && Date.now() - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      this.misses++;
      return null;
    }

    this.hits++;
    return entry.value as T;
  }

  /**
   * 删除缓存
   */
  delete(namespace: string, ...args: unknown[]): boolean {
    const key = this.generateKey(namespace, ...args);
    return this.cache.delete(key);
  }

  /**
   * 清空指定命名空间的所有缓存
   */
  clearNamespace(namespace: string): number {
    let count = 0;
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${namespace}:`)) {
        this.cache.delete(key);
        count++;
      }
    }
    return count;
  }

  /**
   * 清空所有缓存
   */
  clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * 获取缓存统计信息
   */
  getStats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      size: this.cache.size,
      hitRate: total === 0 ? 0 : this.hits / total
    };
  }

  /**
   * 获取缓存大小
   */
  getSize(): number {
    return this.cache.size;
  }

  /**
   * 检查缓存是否存在
   */
  has(namespace: string, ...args: unknown[]): boolean {
    const key = this.generateKey(namespace, ...args);
    const entry = this.cache.get(key);
    
    if (!entry) return false;
    
    // 检查 TTL
    if (entry.ttl && Date.now() - entry.timestamp > entry.ttl) {
      this.cache.delete(key);
      return false;
    }
    
    return true;
  }
}

// 全局缓存实例
export const globalCache = new CacheManager();
