/**
 * Skill 分析模块单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { SkillAnalytics, ExecutionRecord } from '../../../src/core/skill-analytics';

describe('SkillAnalytics', () => {
  let analytics: SkillAnalytics;

  beforeEach(() => {
    analytics = new SkillAnalytics();
  });

  describe('基础功能', () => {
    it('应该创建分析器实例', () => {
      expect(analytics).toBeDefined();
    });

    it('应该记录执行', () => {
      const record: ExecutionRecord = {
        id: 'exec-1',
        skillId: 'skill-1',
        startTime: new Date(),
        endTime: new Date(),
        duration: 100,
        status: 'success',
      };

      analytics.recordExecution(record);
      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.totalExecutions).toBe(1);
    });
  });

  describe('执行统计', () => {
    beforeEach(() => {
      const now = new Date();
      for (let i = 0; i < 10; i++) {
        const record: ExecutionRecord = {
          id: `exec-${i}`,
          skillId: 'skill-1',
          startTime: new Date(now.getTime() - 1000),
          endTime: now,
          duration: 100 + i * 10,
          status: i < 8 ? 'success' : 'failure',
        };
        analytics.recordExecution(record);
      }
    });

    it('应该计算执行统计', () => {
      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.totalExecutions).toBe(10);
      expect(stats.successfulExecutions).toBe(8);
      expect(stats.failedExecutions).toBe(2);
    });

    it('应该计算成功率', () => {
      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.successRate).toBe(0.8);
    });

    it('应该计算平均执行时间', () => {
      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.averageDuration).toBeGreaterThan(0);
    });

    it('应该计算最小和最大执行时间', () => {
      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.minDuration).toBeLessThanOrEqual(stats.maxDuration);
    });
  });

  describe('性能指标', () => {
    beforeEach(() => {
      const now = new Date();
      for (let i = 0; i < 100; i++) {
        const record: ExecutionRecord = {
          id: `exec-${i}`,
          skillId: 'skill-1',
          startTime: new Date(now.getTime() - 1000),
          endTime: now,
          duration: 50 + Math.random() * 100,
          status: Math.random() > 0.1 ? 'success' : 'failure',
        };
        analytics.recordExecution(record);
      }
    });

    it('应该计算百分位数', () => {
      const metrics = analytics.getPerformanceMetrics('skill-1');
      expect(metrics.p50).toBeDefined();
      expect(metrics.p95).toBeDefined();
      expect(metrics.p99).toBeDefined();
      expect(metrics.p50).toBeLessThanOrEqual(metrics.p95);
      expect(metrics.p95).toBeLessThanOrEqual(metrics.p99);
    });

    it('应该计算吞吐量', () => {
      const metrics = analytics.getPerformanceMetrics('skill-1');
      expect(metrics.throughput).toBeGreaterThan(0);
    });

    it('应该计算错误率', () => {
      const metrics = analytics.getPerformanceMetrics('skill-1');
      expect(metrics.errorRate).toBeGreaterThan(0);
      expect(metrics.errorRate).toBeLessThan(1);
    });
  });

  describe('排名和排序', () => {
    beforeEach(() => {
      const now = new Date();
      // 创建多个 Skill 的执行记录
      for (let skillNum = 1; skillNum <= 3; skillNum++) {
        for (let i = 0; i < 10 * skillNum; i++) {
          const record: ExecutionRecord = {
            id: `exec-skill${skillNum}-${i}`,
            skillId: `skill-${skillNum}`,
            startTime: new Date(now.getTime() - 1000),
            endTime: now,
            duration: 100 * skillNum,
            status: 'success',
          };
          analytics.recordExecution(record);
        }
      }
    });

    it('应该获取排名前 N 的 Skill', () => {
      const topSkills = analytics.getTopSkills(2);
      expect(topSkills).toHaveLength(2);
      expect(topSkills[0].totalExecutions).toBeGreaterThanOrEqual(topSkills[1].totalExecutions);
    });

    it('应该获取最慢的 Skill', () => {
      const slowest = analytics.getSlowestSkills(1);
      expect(slowest).toHaveLength(1);
      expect(slowest[0].skillId).toBe('skill-3');
    });

    it('应该获取失败率最高的 Skill', () => {
      const mostFailed = analytics.getMostFailedSkills(3);
      expect(mostFailed).toBeDefined();
    });
  });

  describe('历史和日志', () => {
    beforeEach(() => {
      const now = new Date();
      for (let i = 0; i < 20; i++) {
        const record: ExecutionRecord = {
          id: `exec-${i}`,
          skillId: 'skill-1',
          startTime: new Date(now.getTime() - 1000),
          endTime: now,
          duration: 100,
          status: i % 3 === 0 ? 'failure' : 'success',
          error: i % 3 === 0 ? 'Test error' : undefined,
        };
        analytics.recordExecution(record);
      }
    });

    it('应该获取执行历史', () => {
      const history = analytics.getExecutionHistory('skill-1', 10);
      expect(history).toHaveLength(10);
    });

    it('应该获取错误日志', () => {
      const errors = analytics.getErrorLogs('skill-1');
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every((e) => e.status === 'failure')).toBe(true);
    });
  });

  describe('数据导入导出', () => {
    it('应该导出数据', () => {
      const record: ExecutionRecord = {
        id: 'exec-1',
        skillId: 'skill-1',
        startTime: new Date(),
        endTime: new Date(),
        duration: 100,
        status: 'success',
      };

      analytics.recordExecution(record);
      const exported = analytics.exportData();

      expect(exported.executions).toHaveLength(1);
      expect(exported.executions[0].skillId).toBe('skill-1');
    });

    it('应该导入数据', () => {
      const record: ExecutionRecord = {
        id: 'exec-1',
        skillId: 'skill-1',
        startTime: new Date(),
        endTime: new Date(),
        duration: 100,
        status: 'success',
      };

      const data = {
        executions: [record],
        trends: [],
      };

      analytics.importData(data);
      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.totalExecutions).toBe(1);
    });
  });

  describe('统计摘要', () => {
    beforeEach(() => {
      const now = new Date();
      for (let skillNum = 1; skillNum <= 3; skillNum++) {
        for (let i = 0; i < 10; i++) {
          const record: ExecutionRecord = {
            id: `exec-skill${skillNum}-${i}`,
            skillId: `skill-${skillNum}`,
            startTime: new Date(now.getTime() - 1000),
            endTime: now,
            duration: 100,
            status: i < 8 ? 'success' : 'failure',
          };
          analytics.recordExecution(record);
        }
      }
    });

    it('应该获取统计摘要', () => {
      const summary = analytics.getSummary();
      expect(summary.totalExecutions).toBe(30);
      expect(summary.totalSkills).toBe(3);
      expect(summary.successRate).toBeGreaterThan(0);
      expect(summary.topSkills).toBeDefined();
      expect(summary.slowestSkills).toBeDefined();
      expect(summary.mostFailedSkills).toBeDefined();
    });

    it('应该计算总体成功率', () => {
      const summary = analytics.getSummary();
      expect(summary.successRate).toBe(0.8); // 24 成功 / 30 总数
    });
  });

  describe('数据管理', () => {
    it('应该清空数据', () => {
      const record: ExecutionRecord = {
        id: 'exec-1',
        skillId: 'skill-1',
        startTime: new Date(),
        endTime: new Date(),
        duration: 100,
        status: 'success',
      };

      analytics.recordExecution(record);
      analytics.clear();

      const stats = analytics.getExecutionStats('skill-1');
      expect(stats.totalExecutions).toBe(0);
    });

    it('应该获取所有 Skill 的统计', () => {
      const now = new Date();
      for (let i = 1; i <= 3; i++) {
        const record: ExecutionRecord = {
          id: `exec-${i}`,
          skillId: `skill-${i}`,
          startTime: new Date(now.getTime() - 1000),
          endTime: now,
          duration: 100,
          status: 'success',
        };
        analytics.recordExecution(record);
      }

      const allStats = analytics.getAllStats();
      expect(allStats).toHaveLength(3);
    });
  });

  describe('时间窗口', () => {
    it('应该支持时间窗口的性能指标', () => {
      const now = new Date();
      const record: ExecutionRecord = {
        id: 'exec-1',
        skillId: 'skill-1',
        startTime: new Date(now.getTime() - 1000),
        endTime: now,
        duration: 100,
        status: 'success',
      };

      analytics.recordExecution(record);

      // 在 2 秒的时间窗口内应该找到记录
      const metrics = analytics.getPerformanceMetrics('skill-1', 2000);
      expect(metrics.throughput).toBeGreaterThan(0);

      // 在 100 毫秒的时间窗口内应该找不到记录
      const metricsSmall = analytics.getPerformanceMetrics('skill-1', 100);
      expect(metricsSmall.throughput).toBe(0);
    });
  });
});
