/**
 * 内存优化管理器单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryOptimizer } from '../../src/core/memory-optimizer.js';

describe('MemoryOptimizer', () => {
  let optimizer: MemoryOptimizer;

  beforeEach(() => {
    optimizer = new MemoryOptimizer({
      maxMemoryUsage: 512 * 1024 * 1024,
      largeFileThreshold: 1024 * 1024,
      chunkSize: 256 * 1024,
      enableMonitoring: true,
    });
  });

  describe('内存监控', () => {
    it('应该获取内存统计', () => {
      const stats = optimizer.getMemoryStats();

      expect(stats.heapUsed).toBeGreaterThan(0);
      expect(stats.heapTotal).toBeGreaterThan(0);
      expect(stats.usagePercent).toBeGreaterThan(0);
      expect(stats.usagePercent).toBeLessThanOrEqual(100);
    });

    it('应该检查内存是否充足', () => {
      const hasMemory = optimizer.hasEnoughMemory(1024);
      expect(typeof hasMemory).toBe('boolean');
    });

    it('应该获取内存使用百分比', () => {
      const percent = optimizer.getMemoryUsagePercent();
      expect(percent).toBeGreaterThan(0);
      expect(percent).toBeLessThanOrEqual(100);
    });
  });

  describe('垃圾回收', () => {
    it('应该检查是否需要垃圾回收', () => {
      const shouldGC = optimizer.shouldGarbageCollect();
      expect(typeof shouldGC).toBe('boolean');
    });

    it('应该能够强制垃圾回收', () => {
      // 这个测试只是确保方法不会抛出错误
      expect(() => {
        optimizer.forceGarbageCollection();
      }).not.toThrow();
    });
  });

  describe('内存趋势', () => {
    it('应该获取内存趋势', () => {
      const trend = optimizer.getMemoryTrend();

      expect(trend.current).toBeGreaterThan(0);
      expect(trend.peak).toBeGreaterThanOrEqual(trend.current);
      expect(trend.average).toBeGreaterThan(0);
      expect(['increasing', 'decreasing', 'stable']).toContain(trend.trend);
    });

    it('应该记录内存历史', () => {
      optimizer.getMemoryStats();
      optimizer.getMemoryStats();
      optimizer.getMemoryStats();

      const history = optimizer.getMemoryHistory();
      expect(history.length).toBeGreaterThan(0);
    });
  });

  describe('内存报告', () => {
    it('应该生成内存报告', () => {
      const report = optimizer.getMemoryReport();

      expect(report.current).toBeDefined();
      expect(report.trend).toBeDefined();
      expect(report.fileStats).toBeDefined();
      expect(report.recommendations).toBeDefined();
    });

    it('应该包含内存建议', () => {
      const report = optimizer.getMemoryReport();
      expect(Array.isArray(report.recommendations)).toBe(true);
    });
  });

  describe('统计重置', () => {
    it('应该能够重置统计信息', () => {
      optimizer.getMemoryStats();
      optimizer.getMemoryStats();

      optimizer.resetStats();

      const history = optimizer.getMemoryHistory();
      expect(history).toHaveLength(0);
    });
  });
});
