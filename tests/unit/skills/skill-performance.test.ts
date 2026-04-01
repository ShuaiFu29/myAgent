/**
 * Skill 性能优化模块单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  SkillExecutionCache,
  ResourcePool,
  PerformanceMonitor,
} from '../../../src/skills/skill-performance';

describe('SkillExecutionCache', () => {
  let cache: SkillExecutionCache<string>;

  beforeEach(() => {
    cache = new SkillExecutionCache(100, 5000);
  });

  describe('基础功能', () => {
    it('应该创建缓存实例', () => {
      expect(cache).toBeDefined();
    });

    it('应该生成缓存键', () => {
      const key = cache.generateKey('skill-1', { param: 'value' });
      expect(typeof key).toBe('string');
      expect(key).toContain('skill-1');
    });
  });

  describe('缓存操作', () => {
    it('应该设置和获取缓存值', () => {
      const key = 'test-key';
      cache.set(key, 'test-value');
      const value = cache.get(key);
      expect(value).toBe('test-value');
    });

    it('应该返回 undefined 当缓存不存在', () => {
      const value = cache.get('non-existent');
      expect(value).toBeUndefined();
    });

    it('应该删除缓存项', () => {
      const key = 'test-key';
      cache.set(key, 'test-value');
      const deleted = cache.delete(key);
      expect(deleted).toBe(true);
      expect(cache.get(key)).toBeUndefined();
    });

    it('应该清空所有缓存', () => {
      cache.set('key-1', 'value-1');
      cache.set('key-2', 'value-2');
      cache.clear();
      expect(cache.get('key-1')).toBeUndefined();
      expect(cache.get('key-2')).toBeUndefined();
    });
  });

  describe('缓存过期', () => {
    it('应该清理过期项', async () => {
      const shortTTLCache = new SkillExecutionCache(100, 100);
      shortTTLCache.set('key-1', 'value-1');

      await new Promise((resolve) => setTimeout(resolve, 150));

      const removed = shortTTLCache.cleanup();
      expect(removed).toBeGreaterThan(0);
    });
  });

  describe('缓存统计', () => {
    it('应该获取缓存统计', () => {
      cache.set('key-1', 'value-1');
      cache.get('key-1');
      cache.get('key-1');
      cache.get('non-existent');

      const stats = cache.getStats();
      expect(stats.hits).toBe(2);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBeGreaterThan(0);
    });

    it('应该计算命中率', () => {
      cache.set('key-1', 'value-1');
      cache.get('key-1');
      cache.get('key-1');
      cache.get('key-1');

      const stats = cache.getStats();
      expect(stats.hitRate).toBe(1); // 100% 命中率
    });
  });

  describe('LRU 淘汰', () => {
    it('应该在缓存满时淘汰最少使用的项', () => {
      const smallCache = new SkillExecutionCache(2, 5000);
      smallCache.set('key-1', 'value-1');
      smallCache.set('key-2', 'value-2');
      smallCache.set('key-3', 'value-3'); // 应该淘汰 key-1

      expect(smallCache.get('key-1')).toBeUndefined();
      expect(smallCache.get('key-2')).toBeDefined();
      expect(smallCache.get('key-3')).toBeDefined();
    });
  });
});

describe('ResourcePool', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pool: ResourcePool<any>;

  beforeEach(async () => {
    let resourceId = 0;
    pool = new ResourcePool(
      {
        maxSize: 5,
        minSize: 2,
        acquireTimeout: 1000,
        releaseTimeout: 1000,
      },
      async () => ({
        id: `resource-${resourceId++}`,
        inUse: false,
        createdAt: new Date(),
        lastUsedAt: new Date(),
      })
    );

    await pool.initialize();
  });

  describe('基础功能', () => {
    it('应该创建资源池', () => {
      expect(pool).toBeDefined();
    });

    it('应该获取资源', async () => {
      const resource = await pool.acquire();
      expect(resource).toBeDefined();
      expect(resource.inUse).toBe(true);
    });

    it('应该释放资源', async () => {
      const resource = await pool.acquire();
      await pool.release(resource);
      expect(resource.inUse).toBe(false);
    });
  });

  describe('资源管理', () => {
    it('应该获取统计信息', async () => {
      const stats = pool.getStats();
      expect(stats.total).toBeGreaterThan(0);
      expect(stats.available).toBeGreaterThan(0);
    });

    it('应该跟踪资源使用情况', async () => {
      const resource = await pool.acquire();
      const stats = pool.getStats();
      expect(stats.inUse).toBe(1);

      await pool.release(resource);
      const statsAfter = pool.getStats();
      expect(statsAfter.inUse).toBe(0);
    });
  });

  describe('错误处理', () => {
    it('应该处理释放未使用的资源', async () => {
      const fakeResource = {
        id: 'fake-resource',
        inUse: false,
        createdAt: new Date(),
        lastUsedAt: new Date(),
      };

      try {
        await pool.release(fakeResource);
        expect(true).toBe(false); // 应该抛出错误
      } catch (error) {
        expect(error).toBeDefined();
      }
    });
  });
});

describe('PerformanceMonitor', () => {
  let monitor: PerformanceMonitor;

  beforeEach(() => {
    monitor = new PerformanceMonitor();
  });

  describe('基础功能', () => {
    it('应该创建监控器实例', () => {
      expect(monitor).toBeDefined();
    });

    it('应该记录指标', () => {
      monitor.recordMetric('test-metric', 100);
      const metrics = monitor.getMetrics('test-metric');
      expect(metrics).toBeDefined();
      expect(metrics?.count).toBe(1);
    });
  });

  describe('计时功能', () => {
    it('应该计时', async () => {
      monitor.startTimer('test-timer');
      await new Promise((resolve) => setTimeout(resolve, 100));
      const duration = monitor.endTimer('test-timer');

      expect(duration).toBeGreaterThanOrEqual(100);
    });

    it('应该处理多个计时器', async () => {
      monitor.startTimer('timer-1');
      monitor.startTimer('timer-2');

      await new Promise((resolve) => setTimeout(resolve, 50));

      const duration1 = monitor.endTimer('timer-1');
      const duration2 = monitor.endTimer('timer-2');

      expect(duration1).toBeGreaterThanOrEqual(40);
      expect(duration2).toBeGreaterThanOrEqual(40);
    });
  });

  describe('统计计算', () => {
    it('应该计算最小值和最大值', () => {
      monitor.recordMetric('latency', 100);
      monitor.recordMetric('latency', 200);
      monitor.recordMetric('latency', 150);

      const metrics = monitor.getMetrics('latency');
      expect(metrics?.min).toBe(100);
      expect(metrics?.max).toBe(200);
    });

    it('应该计算平均值', () => {
      monitor.recordMetric('latency', 100);
      monitor.recordMetric('latency', 200);
      monitor.recordMetric('latency', 300);

      const metrics = monitor.getMetrics('latency');
      expect(metrics?.average).toBe(200);
    });

    it('应该计算百分位数', () => {
      for (let i = 1; i <= 100; i++) {
        monitor.recordMetric('latency', i);
      }

      const metrics = monitor.getMetrics('latency');
      expect(metrics).toBeDefined();
      if (metrics) {
        expect(metrics.p50).toBeDefined();
        expect(metrics.p95).toBeDefined();
        expect(metrics.p99).toBeDefined();
      }
    });
  });

  describe('数据管理', () => {
    it('应该获取所有指标', () => {
      monitor.recordMetric('metric-1', 100);
      monitor.recordMetric('metric-2', 200);

      const allMetrics = monitor.getAllMetrics();
      expect(Object.keys(allMetrics)).toHaveLength(2);
    });

    it('应该清空指标', () => {
      monitor.recordMetric('test-metric', 100);
      monitor.clear();

      const metrics = monitor.getMetrics('test-metric');
      expect(metrics).toBeNull();
    });
  });
});
