/**
 * 并发优化管理器单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ConcurrencyOptimizer } from '../../src/core/concurrency-optimizer.js';

describe('ConcurrencyOptimizer', () => {
  let optimizer: ConcurrencyOptimizer;

  beforeEach(() => {
    optimizer = new ConcurrencyOptimizer({
      maxConcurrency: 3,
      enableSmartScheduling: true,
    });
  });

  describe('基本并发控制', () => {
    it('应该限制最大并发数', async () => {
      const toolCall = { id: '1', function: { name: 'test-tool', arguments: '{}' } };
      let activeCount = 0;
      let maxActive = 0;

      const promises = Array.from({ length: 5 }, (_, i) =>
        optimizer.executeWithConcurrencyControl(
          { ...toolCall, id: String(i) },
          async () => {
            activeCount++;
            maxActive = Math.max(maxActive, activeCount);
            await new Promise((resolve) => setTimeout(resolve, 50));
            activeCount--;
            return 'done';
          },
        ),
      );

      await Promise.all(promises);
      expect(maxActive).toBeLessThanOrEqual(3);
    });

    it('应该追踪活跃执行数', async () => {
      const toolCall = { id: '1', function: { name: 'test-tool', arguments: '{}' } };

      const promise = optimizer.executeWithConcurrencyControl(
        toolCall,
        async () => {
          expect(optimizer.getActiveExecutionCount()).toBeGreaterThan(0);
          await new Promise((resolve) => setTimeout(resolve, 50));
          return 'done';
        },
      );

      await promise;
      expect(optimizer.getActiveExecutionCount()).toBe(0);
    });
  });

  describe('执行统计', () => {
    it('应该记录工具执行统计', async () => {
      const toolCall = { id: '1', function: { name: 'test-tool', arguments: '{}' } };

      await optimizer.executeWithConcurrencyControl(toolCall, async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return 'done';
      });

      const stats = optimizer.getToolStats('test-tool');
      expect(stats).not.toBeNull();
      expect(stats?.executionCount).toBe(1);
      expect(stats?.successCount).toBe(1);
      expect(stats?.averageDurationMs).toBeGreaterThanOrEqual(100);
    });

    it('应该计算成功率', async () => {
      const toolCall = { id: '1', function: { name: 'test-tool', arguments: '{}' } };

      // 成功执行
      await optimizer.executeWithConcurrencyControl(toolCall, async () => 'done');

      // 失败执行
      try {
        await optimizer.executeWithConcurrencyControl(toolCall, async () => {
          throw new Error('Test error');
        });
      } catch {
        // 忽略错误
      }

      const stats = optimizer.getToolStats('test-tool');
      expect(stats?.successRate).toBe(0.5);
    });
  });

  describe('工具并发限制', () => {
    it('应该支持工具特定的并发限制', async () => {
      optimizer.setToolConcurrencyLimit('slow-tool', 1);

      const toolCall = { id: '1', function: { name: 'slow-tool', arguments: '{}' } };
      let activeCount = 0;
      let maxActive = 0;

      const promises = Array.from({ length: 3 }, (_, i) =>
        optimizer.executeWithConcurrencyControl(
          { ...toolCall, id: String(i) },
          async () => {
            activeCount++;
            maxActive = Math.max(maxActive, activeCount);
            await new Promise((resolve) => setTimeout(resolve, 50));
            activeCount--;
            return 'done';
          },
        ),
      );

      await Promise.all(promises);
      expect(maxActive).toBe(1);
    });
  });

  describe('性能报告', () => {
    it('应该生成性能报告', async () => {
      const toolCall = { id: '1', function: { name: 'test-tool', arguments: '{}' } };

      await optimizer.executeWithConcurrencyControl(toolCall, async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return 'done';
      });

      const report = optimizer.getPerformanceReport();
      expect(report.totalExecutions).toBe(1);
      expect(report.successRate).toBe(1);
      expect(report.toolStats).toHaveLength(1);
    });
  });
});
