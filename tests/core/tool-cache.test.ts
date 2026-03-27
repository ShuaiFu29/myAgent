/**
 * 工具缓存系统单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ToolCache } from '../../src/core/tool-cache.js';

describe('ToolCache', () => {
  let cache: ToolCache;

  beforeEach(() => {
    cache = new ToolCache({
      maxSize: 1024 * 1024, // 1MB
      defaultTTL: 5000, // 5 秒
    });
  });

  describe('基本操作', () => {
    it('应该能够缓存和检索结果', () => {
      const result = { success: true, content: 'test result' };
      cache.set('test-tool', { param: 'value' }, result);

      const cached = cache.get('test-tool', { param: 'value' });
      expect(cached).toEqual(result);
    });

    it('应该对不同参数返回 null', () => {
      const result = { success: true, content: 'test result' };
      cache.set('test-tool', { param: 'value1' }, result);

      const cached = cache.get('test-tool', { param: 'value2' });
      expect(cached).toBeNull();
    });

    it('应该能够清空缓存', () => {
      cache.set('test-tool', { param: 'value' }, { success: true, content: 'test' });
      cache.clear();

      const cached = cache.get('test-tool', { param: 'value' });
      expect(cached).toBeNull();
    });
  });

  describe('TTL 过期', () => {
    it('应该在 TTL 过期后返回 null', async () => {
      const result = { success: true, content: 'test result' };
      cache.set('test-tool', { param: 'value' }, result, 100); // 100ms TTL

      // 立即检索应该成功
      expect(cache.get('test-tool', { param: 'value' })).toEqual(result);

      // 等待 TTL 过期
      await new Promise((resolve) => setTimeout(resolve, 150));

      // 现在应该返回 null
      expect(cache.get('test-tool', { param: 'value' })).toBeNull();
    });
  });

  describe('统计信息', () => {
    it('应该正确追踪缓存命中和未命中', () => {
      cache.set('test-tool', { param: 'value' }, { success: true, content: 'test' });

      // 命中
      cache.get('test-tool', { param: 'value' });
      // 未命中
      cache.get('test-tool', { param: 'other' });

      const stats = cache.getStats();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBe(0.5);
    });

    it('应该能够重置统计信息', () => {
      cache.set('test-tool', { param: 'value' }, { success: true, content: 'test' });
      cache.get('test-tool', { param: 'value' });

      cache.resetStats();
      const stats = cache.getStats();
      expect(stats.hits).toBe(0);
      expect(stats.misses).toBe(0);
    });
  });

  describe('启用/禁用', () => {
    it('禁用后应该不缓存结果', () => {
      cache.disable();
      cache.set('test-tool', { param: 'value' }, { success: true, content: 'test' });

      const cached = cache.get('test-tool', { param: 'value' });
      expect(cached).toBeNull();
    });

    it('启用后应该恢复缓存功能', () => {
      cache.disable();
      cache.enable();

      const result = { success: true, content: 'test result' };
      cache.set('test-tool', { param: 'value' }, result);

      const cached = cache.get('test-tool', { param: 'value' });
      expect(cached).toEqual(result);
    });
  });

  describe('参数规范化', () => {
    it('应该对不同顺序的参数生成相同的键', () => {
      const result = { success: true, content: 'test result' };

      // 使用不同顺序的参数设置缓存
      cache.set('test-tool', { a: 1, b: 2 }, result);

      // 使用不同顺序的参数检索
      const cached = cache.get('test-tool', { b: 2, a: 1 });
      expect(cached).toEqual(result);
    });
  });

  describe('清理过期条目', () => {
    it('应该清理过期的条目', async () => {
      cache.set('tool1', { param: 'value' }, { success: true, content: 'test1' }, 100);
      cache.set('tool2', { param: 'value' }, { success: true, content: 'test2' }, 5000);

      await new Promise((resolve) => setTimeout(resolve, 150));

      const cleaned = cache.cleanup();
      expect(cleaned).toBe(1);

      // tool1 应该被清理
      expect(cache.get('tool1', { param: 'value' })).toBeNull();
      // tool2 应该仍然存在
      expect(cache.get('tool2', { param: 'value' })).not.toBeNull();
    });
  });
});
