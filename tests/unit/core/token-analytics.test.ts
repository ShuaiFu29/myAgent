/**
 * token-analytics.ts 单元测试
 *
 * 覆盖：recordMessage / recordApiCall / getStatsByRole / getStatsByTool /
 *       getStatsByModel / getTrend / getBudgetStatus / formatReport / reset
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TokenAnalytics } from '../../../src/core/token-analytics.js';

// 静默 structured-logger 输出
vi.mock('../../../src/core/structured-logger.js', () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

describe('TokenAnalytics', () => {
  let analytics: TokenAnalytics;

  beforeEach(() => {
    analytics = new TokenAnalytics();
  });

  // ── recordMessage ────────────────────────────────────────────

  describe('recordMessage', () => {
    it('应正确记录消息', () => {
      analytics.recordMessage('user', 100);
      analytics.recordMessage('assistant', 200);
      analytics.recordMessage('tool', 50, 'read_file');

      const stats = analytics.getStatsByRole();
      expect(stats.length).toBe(3);

      const totalTokens = stats.reduce((sum, s) => sum + s.totalTokens, 0);
      expect(totalTokens).toBe(350);
    });

    it('应支持可选的 toolName 和 model', () => {
      analytics.recordMessage('tool', 50, 'read_file', 'gpt-4');
      const toolStats = analytics.getStatsByTool();
      expect(toolStats.length).toBe(1);
      expect(toolStats[0].toolName).toBe('read_file');
    });
  });

  // ── recordApiCall ────────────────────────────────────────────

  describe('recordApiCall', () => {
    it('应正确记录 API 调用', () => {
      analytics.recordApiCall('gpt-4', 1000, 500);
      analytics.recordApiCall('gpt-4', 800, 300);

      const modelStats = analytics.getStatsByModel();
      expect(modelStats.length).toBe(1);
      expect(modelStats[0].model).toBe('gpt-4');
      expect(modelStats[0].totalPromptTokens).toBe(1800);
      expect(modelStats[0].totalCompletionTokens).toBe(800);
      expect(modelStats[0].totalTokens).toBe(2600);
      expect(modelStats[0].callCount).toBe(2);
    });

    it('应正确记录 hasToolCalls 标记', () => {
      analytics.recordApiCall('claude-3', 500, 200, true);
      const stats = analytics.getStatsByModel();
      expect(stats[0].callCount).toBe(1);
    });
  });

  // ── getStatsByRole ───────────────────────────────────────────

  describe('getStatsByRole', () => {
    it('应按角色汇总并计算百分比', () => {
      analytics.recordMessage('user', 100);
      analytics.recordMessage('assistant', 300);
      analytics.recordMessage('user', 100);

      const stats = analytics.getStatsByRole();
      // 按 totalTokens 降序
      expect(stats[0].role).toBe('assistant');
      expect(stats[0].totalTokens).toBe(300);
      expect(stats[0].messageCount).toBe(1);
      expect(stats[0].percentage).toBe(60);

      expect(stats[1].role).toBe('user');
      expect(stats[1].totalTokens).toBe(200);
      expect(stats[1].messageCount).toBe(2);
      expect(stats[1].avgTokensPerMessage).toBe(100);
      expect(stats[1].percentage).toBe(40);
    });

    it('无记录时应返回空数组', () => {
      expect(analytics.getStatsByRole()).toEqual([]);
    });
  });

  // ── getStatsByTool ───────────────────────────────────────────

  describe('getStatsByTool', () => {
    it('应只统计 role=tool 的记录', () => {
      analytics.recordMessage('user', 100);
      analytics.recordMessage('tool', 500, 'read_file');
      analytics.recordMessage('tool', 300, 'write_file');
      analytics.recordMessage('assistant', 200);

      const stats = analytics.getStatsByTool();
      expect(stats.length).toBe(2);
      expect(stats[0].toolName).toBe('read_file');
      expect(stats[0].totalTokens).toBe(500);
      expect(stats[1].toolName).toBe('write_file');
      expect(stats[1].totalTokens).toBe(300);
    });

    it('应限制结果为 top 10', () => {
      for (let i = 0; i < 15; i++) {
        analytics.recordMessage('tool', 100 + i, `tool_${i}`);
      }
      const stats = analytics.getStatsByTool();
      expect(stats.length).toBe(10);
    });

    it('应计算百分比', () => {
      analytics.recordMessage('tool', 750, 'read_file');
      analytics.recordMessage('tool', 250, 'write_file');

      const stats = analytics.getStatsByTool();
      expect(stats[0].percentage).toBe(75);
      expect(stats[1].percentage).toBe(25);
    });

    it('无 toolName 的 tool 消息不应被统计', () => {
      analytics.recordMessage('tool', 100);  // 无 toolName
      const stats = analytics.getStatsByTool();
      expect(stats.length).toBe(0);
    });
  });

  // ── getStatsByModel ──────────────────────────────────────────

  describe('getStatsByModel', () => {
    it('应按模型汇总', () => {
      analytics.recordApiCall('gpt-4', 1000, 500);
      analytics.recordApiCall('claude-3', 800, 400);
      analytics.recordApiCall('gpt-4', 500, 200);

      const stats = analytics.getStatsByModel();
      expect(stats.length).toBe(2);

      // 按 totalTokens 降序：gpt-4(2200) > claude-3(1200)
      expect(stats[0].model).toBe('gpt-4');
      expect(stats[0].totalTokens).toBe(2200);
      expect(stats[0].callCount).toBe(2);
      expect(stats[0].avgTokensPerCall).toBe(1100);

      expect(stats[1].model).toBe('claude-3');
      expect(stats[1].totalTokens).toBe(1200);
    });

    it('无记录时应返回空数组', () => {
      expect(analytics.getStatsByModel()).toEqual([]);
    });
  });

  // ── getTrend ─────────────────────────────────────────────────

  describe('getTrend', () => {
    it('应按 groupSize 分组', () => {
      for (let i = 0; i < 12; i++) {
        analytics.recordApiCall('gpt-4', 100, 50);
      }

      const trend = analytics.getTrend(5);
      // 12 次调用，每 5 个一组 → 3 组（5, 5, 2）
      expect(trend.length).toBe(3);
      expect(trend[0].label).toBe('第1轮');
      expect(trend[0].promptTokens).toBe(500);
      expect(trend[0].completionTokens).toBe(250);
      expect(trend[0].totalTokens).toBe(750);
      expect(trend[0].cumulativeTokens).toBe(750);

      expect(trend[1].label).toBe('第2轮');
      expect(trend[1].cumulativeTokens).toBe(1500);

      expect(trend[2].label).toBe('第3轮');
      expect(trend[2].promptTokens).toBe(200); // 只有 2 条
      expect(trend[2].cumulativeTokens).toBe(1800);
    });

    it('无记录时应返回空数组', () => {
      expect(analytics.getTrend()).toEqual([]);
    });

    it('自定义 groupSize 应生效', () => {
      for (let i = 0; i < 6; i++) {
        analytics.recordApiCall('gpt-4', 100, 50);
      }
      const trend = analytics.getTrend(2);
      expect(trend.length).toBe(3);
    });
  });

  // ── getBudgetStatus ──────────────────────────────────────────

  describe('getBudgetStatus', () => {
    it('未设置预算时应返回 null', () => {
      expect(analytics.getBudgetStatus()).toBeNull();
    });

    it('正常使用应返回 normal', () => {
      analytics.setBudget(10000);
      analytics.recordApiCall('gpt-4', 1000, 500); // 1500 / 10000 = 15%
      const status = analytics.getBudgetStatus()!;
      expect(status.level).toBe('normal');
      expect(status.used).toBe(1500);
      expect(status.budget).toBe(10000);
      expect(status.message).toBeUndefined();
    });

    it('使用率 >= 75% 应返回 warning', () => {
      analytics.setBudget(10000);
      // 总共 7800 → 78%
      analytics.recordApiCall('gpt-4', 5000, 2800);
      const status = analytics.getBudgetStatus()!;
      expect(status.level).toBe('warning');
      expect(status.message).toBeDefined();
      expect(status.message).toContain('78%');
    });

    it('使用率 >= 90% 应返回 critical', () => {
      analytics.setBudget(10000);
      // 总共 9200 → 92%
      analytics.recordApiCall('gpt-4', 6000, 3200);
      const status = analytics.getBudgetStatus()!;
      expect(status.level).toBe('critical');
      expect(status.message).toContain('92%');
    });

    it('使用率 >= 100% 应返回 exceeded', () => {
      analytics.setBudget(10000);
      analytics.recordApiCall('gpt-4', 7000, 4000); // 11000 > 10000
      const status = analytics.getBudgetStatus()!;
      expect(status.level).toBe('exceeded');
      expect(status.message).toContain('预算');
    });

    it('自定义阈值应生效', () => {
      const custom = new TokenAnalytics({
        tokenBudget: 10000,
        warningThreshold: 0.5,
        criticalThreshold: 0.8,
      });
      custom.recordApiCall('gpt-4', 3500, 1500); // 5000/10000 = 50%
      const status = custom.getBudgetStatus()!;
      expect(status.level).toBe('warning');
    });
  });

  // ── generateReport ───────────────────────────────────────────

  describe('generateReport', () => {
    it('应生成完整报告结构', () => {
      analytics.recordMessage('user', 100);
      analytics.recordMessage('assistant', 200);
      analytics.recordMessage('tool', 50, 'read_file');
      analytics.recordApiCall('gpt-4', 300, 200);

      const report = analytics.generateReport();
      expect(report.summary.totalTokens).toBe(500);
      expect(report.summary.totalPromptTokens).toBe(300);
      expect(report.summary.totalCompletionTokens).toBe(200);
      expect(report.summary.totalApiCalls).toBe(1);
      expect(report.summary.totalMessages).toBe(3);
      expect(report.summary.sessionDurationMs).toBeGreaterThanOrEqual(0);
      expect(report.byRole.length).toBe(3);
      expect(report.byTool.length).toBe(1);
      expect(report.byModel.length).toBe(1);
    });

    it('有预算时 report.budget 应存在', () => {
      analytics.setBudget(100000);
      analytics.recordApiCall('gpt-4', 1000, 500);
      const report = analytics.generateReport();
      expect(report.budget).toBeDefined();
      expect(report.budget!.level).toBe('normal');
    });

    it('无预算时 report.budget 应为 undefined', () => {
      analytics.recordApiCall('gpt-4', 1000, 500);
      const report = analytics.generateReport();
      expect(report.budget).toBeUndefined();
    });
  });

  // ── formatReport ─────────────────────────────────────────────

  describe('formatReport', () => {
    it('应生成 Markdown 格式报告', () => {
      analytics.recordMessage('user', 100);
      analytics.recordMessage('assistant', 200);
      analytics.recordApiCall('gpt-4', 300, 200);

      const report = analytics.formatReport();
      expect(report).toContain('## Token 使用分析');
      expect(report).toContain('### 汇总');
      expect(report).toContain('API 调用');
      expect(report).toContain('消息数');
    });

    it('有工具数据时应包含工具表格', () => {
      analytics.recordMessage('tool', 500, 'read_file');
      analytics.recordMessage('tool', 300, 'search');
      const report = analytics.formatReport();
      expect(report).toContain('工具 Token 消耗 Top 10');
      expect(report).toContain('read_file');
      expect(report).toContain('search');
    });

    it('有模型数据时应包含模型表格', () => {
      analytics.recordApiCall('gpt-4', 1000, 500);
      analytics.recordApiCall('claude-3', 800, 300);
      const report = analytics.formatReport();
      expect(report).toContain('按模型分布');
      expect(report).toContain('gpt-4');
      expect(report).toContain('claude-3');
    });

    it('有预算时应包含预算状态', () => {
      analytics.setBudget(10000);
      analytics.recordApiCall('gpt-4', 1000, 500);
      const report = analytics.formatReport();
      expect(report).toContain('预算状态');
      expect(report).toContain('🟢');
    });

    it('趋势上升时应包含警告', () => {
      // 创建上升趋势：每轮 token 倍增
      for (let i = 0; i < 5; i++) {
        analytics.recordApiCall('gpt-4', 100, 50);
      }
      for (let i = 0; i < 5; i++) {
        analytics.recordApiCall('gpt-4', 200, 100);
      }
      for (let i = 0; i < 5; i++) {
        analytics.recordApiCall('gpt-4', 500, 250);
      }
      const report = analytics.formatReport();
      expect(report).toContain('使用趋势');
    });
  });

  // ── reset ────────────────────────────────────────────────────

  describe('reset', () => {
    it('应清空所有记录', () => {
      analytics.recordMessage('user', 100);
      analytics.recordApiCall('gpt-4', 1000, 500);
      analytics.setBudget(10000);

      analytics.reset();

      expect(analytics.getStatsByRole()).toEqual([]);
      expect(analytics.getStatsByModel()).toEqual([]);
      expect(analytics.getTrend()).toEqual([]);

      // 预算不受 reset 影响（只重置记录）
      const report = analytics.generateReport();
      expect(report.summary.totalTokens).toBe(0);
      expect(report.summary.totalApiCalls).toBe(0);
    });
  });

  // ── 边界情况 ─────────────────────────────────────────────────

  describe('边界情况', () => {
    it('空报告应正常生成', () => {
      const report = analytics.formatReport();
      expect(report).toContain('Token 使用分析');
      expect(report).toContain('0');
    });

    it('单次调用应正常统计', () => {
      analytics.recordApiCall('gpt-4', 100, 50);
      const model = analytics.getStatsByModel()[0];
      expect(model.avgTokensPerCall).toBe(150);
    });

    it('setBudget 应在后续调用中生效', () => {
      expect(analytics.getBudgetStatus()).toBeNull();
      analytics.setBudget(5000);
      analytics.recordApiCall('gpt-4', 100, 50);
      expect(analytics.getBudgetStatus()).not.toBeNull();
    });
  });
});
