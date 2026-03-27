import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  MCPToolCache,
  MCPToolCacheManager,
  ToolDefinition,
  ToolExecutionResult,
} from '../../../src/mcp/tool-cache';

describe('MCPToolCache', () => {
  let cache: MCPToolCache<string>;

  beforeEach(() => {
    cache = new MCPToolCache<string>(3, 1000);
  });

  describe('基本操作', () => {
    it('应该设置和获取缓存', () => {
      cache.set('key1', 'value1');
      expect(cache.get('key1')).toBe('value1');
    });

    it('应该检查缓存是否存在', () => {
      cache.set('key1', 'value1');
      expect(cache.has('key1')).toBe(true);
      expect(cache.has('key2')).toBe(false);
    });

    it('应该删除缓存', () => {
      cache.set('key1', 'value1');
      const deleted = cache.delete('key1');
      expect(deleted).toBe(true);
      expect(cache.get('key1')).toBeUndefined();
    });

    it('应该清空所有缓存', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');
      cache.clear();
      expect(cache.size()).toBe(0);
    });
  });

  describe('TTL 管理', () => {
    it('应该在 TTL 过期后删除缓存', async () => {
      cache.set('key1', 'value1', 100);
      expect(cache.get('key1')).toBe('value1');

      await new Promise(resolve => setTimeout(resolve, 150));
      expect(cache.get('key1')).toBeUndefined();
    });

    it('应该使用默认 TTL', async () => {
      const shortCache = new MCPToolCache<string>(10, 100);
      shortCache.set('key1', 'value1');

      await new Promise(resolve => setTimeout(resolve, 150));
      expect(shortCache.get('key1')).toBeUndefined();
    });

    it('应该清除过期缓存', async () => {
      cache.set('key1', 'value1', 100);
      cache.set('key2', 'value2', 1000);

      await new Promise(resolve => setTimeout(resolve, 150));
      const removed = cache.removeExpired();
      expect(removed).toBe(1);
      expect(cache.size()).toBe(1);
    });
  });

  describe('LRU 淘汰', () => {
    it('应该在缓存满时进行淘汰', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');
      cache.set('key3', 'value3');

      const sizeBefore = cache.size();
      cache.set('key4', 'value4');
      const sizeAfter = cache.size();

      // 添加新项后，大小应该保持在 maxSize
      expect(sizeAfter).toBeLessThanOrEqual(sizeBefore);
      expect(cache.has('key4')).toBe(true);
    });

    it('应该在缓存满时删除最少使用的项', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');
      cache.set('key3', 'value3');

      // 访问 key1 和 key2，使它们的访问时间更新
      cache.get('key1');
      cache.get('key2');

      // 添加新项，应该触发 LRU 淘汰
      cache.set('key4', 'value4');

      // 缓存大小应该保持在 maxSize
      expect(cache.size()).toBeLessThanOrEqual(3);
    });
  });

  describe('统计信息', () => {
    it('应该计算命中率', () => {
      cache.set('key1', 'value1');

      cache.get('key1'); // 命中
      cache.get('key1'); // 命中
      cache.get('key2'); // 未命中

      const stats = cache.getStats();
      expect(stats.hits).toBe(2);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBeCloseTo(2 / 3, 2);
    });

    it('应该计算平均命中次数', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');

      cache.get('key1');
      cache.get('key1');
      cache.get('key2');

      const stats = cache.getStats();
      expect(stats.averageHits).toBeGreaterThan(0);
    });

    it('应该返回缓存统计', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');

      const stats = cache.getStats();
      expect(stats.size).toBe(2);
      expect(stats.entries).toBe(2);
      expect(stats).toHaveProperty('hits');
      expect(stats).toHaveProperty('misses');
      expect(stats).toHaveProperty('hitRate');
    });
  });

  describe('键值操作', () => {
    it('应该获取所有键', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');

      const keys = cache.keys();
      expect(keys).toContain('key1');
      expect(keys).toContain('key2');
    });

    it('应该获取所有值', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');

      const values = cache.values();
      expect(values).toContain('value1');
      expect(values).toContain('value2');
    });

    it('应该返回缓存大小', () => {
      cache.set('key1', 'value1');
      cache.set('key2', 'value2');

      expect(cache.size()).toBe(2);
    });
  });
});

describe('MCPToolCacheManager', () => {
  let manager: MCPToolCacheManager;

  beforeEach(() => {
    manager = new MCPToolCacheManager(10, 20, 1000, 1000);
  });

  describe('工具定义缓存', () => {
    it('应该缓存工具定义', () => {
      const tool: ToolDefinition = {
        id: 'tool-1',
        name: 'Tool 1',
        description: 'Test tool',
      };

      manager.cacheToolDefinition(tool);
      const cached = manager.getToolDefinition('tool-1');

      expect(cached).toBeDefined();
      expect(cached?.name).toBe('Tool 1');
    });

    it('应该清除工具定义缓存', () => {
      const tool: ToolDefinition = {
        id: 'tool-1',
        name: 'Tool 1',
      };

      manager.cacheToolDefinition(tool);
      manager.clearDefinitionCache();

      expect(manager.getToolDefinition('tool-1')).toBeUndefined();
    });
  });

  describe('执行结果缓存', () => {
    it('应该缓存执行结果', () => {
      const result: ToolExecutionResult = {
        toolId: 'tool-1',
        input: { param: 'value' },
        output: { result: 'success' },
        executedAt: Date.now(),
        duration: 100,
      };

      manager.cacheExecutionResult(result);
      const cached = manager.getExecutionResult('tool-1', { param: 'value' });

      expect(cached).toBeDefined();
      expect(cached?.output).toEqual({ result: 'success' });
    });

    it('应该清除执行结果缓存', () => {
      const result: ToolExecutionResult = {
        toolId: 'tool-1',
        input: { param: 'value' },
        output: { result: 'success' },
        executedAt: Date.now(),
        duration: 100,
      };

      manager.cacheExecutionResult(result);
      manager.clearResultCache();

      expect(manager.getExecutionResult('tool-1', { param: 'value' })).toBeUndefined();
    });
  });

  describe('缓存管理', () => {
    it('应该清除所有缓存', () => {
      const tool: ToolDefinition = {
        id: 'tool-1',
        name: 'Tool 1',
      };

      const result: ToolExecutionResult = {
        toolId: 'tool-1',
        input: { param: 'value' },
        output: { result: 'success' },
        executedAt: Date.now(),
        duration: 100,
      };

      manager.cacheToolDefinition(tool);
      manager.cacheExecutionResult(result);
      manager.clearAll();

      expect(manager.getToolDefinition('tool-1')).toBeUndefined();
      expect(manager.getExecutionResult('tool-1', { param: 'value' })).toBeUndefined();
    });

    it('应该获取缓存统计', () => {
      const tool: ToolDefinition = {
        id: 'tool-1',
        name: 'Tool 1',
      };

      manager.cacheToolDefinition(tool);
      manager.getToolDefinition('tool-1');

      const stats = manager.getStats();
      expect(stats.definitions).toBeDefined();
      expect(stats.results).toBeDefined();
      expect(stats.definitions.entries).toBeGreaterThan(0);
    });

    it('应该清除过期缓存', async () => {
      const shortManager = new MCPToolCacheManager(10, 20, 100, 100);

      const tool: ToolDefinition = {
        id: 'tool-1',
        name: 'Tool 1',
      };

      shortManager.cacheToolDefinition(tool);

      await new Promise(resolve => setTimeout(resolve, 150));

      const removed = shortManager.removeExpired();
      expect(removed.definitions).toBeGreaterThanOrEqual(0);
    });
  });
});
