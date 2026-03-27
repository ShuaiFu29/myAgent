/**
 * CostTracker 单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { CostTracker } from '../../../src/core/cost-tracker.js';

describe('CostTracker', () => {
  let tracker: CostTracker;

  beforeEach(() => {
    tracker = new CostTracker();
  });

  it('初始状态应为空', () => {
    const stats = tracker.getSessionStats();
    expect(stats.totalCalls).toBe(0);
    expect(stats.totalTokens).toBe(0);
    expect(stats.estimatedCost).toBe(0);
    expect(stats.currency).toBe('¥');
    expect(tracker.getRecords()).toEqual([]);
    expect(tracker.getLastRecord()).toBeNull();
  });

  it('应正确记录已知模型的用量和费用', () => {
    tracker.recordUsage('moonshot-v1-32k', {
      prompt_tokens: 1000,
      completion_tokens: 500,
      total_tokens: 1500,
    });

    const records = tracker.getRecords();
    expect(records).toHaveLength(1);
    expect(records[0].model).toBe('moonshot-v1-32k');
    expect(records[0].promptTokens).toBe(1000);
    expect(records[0].completionTokens).toBe(500);
    expect(records[0].totalTokens).toBe(1500);

    // moonshot-v1-32k: inputPer1M=24, outputPer1M=24
    // cost = (1000/1M)*24 + (500/1M)*24 = 0.024 + 0.012 = 0.036
    expect(records[0].estimatedCost).toBeCloseTo(0.036, 6);
  });

  it('应正确记录 deepseek-chat 差异化定价', () => {
    tracker.recordUsage('deepseek-chat', {
      prompt_tokens: 10000,
      completion_tokens: 5000,
      total_tokens: 15000,
    });

    const record = tracker.getLastRecord()!;
    // deepseek-chat: inputPer1M=1, outputPer1M=2
    // cost = (10000/1M)*1 + (5000/1M)*2 = 0.01 + 0.01 = 0.02
    expect(record.estimatedCost).toBeCloseTo(0.02, 6);
  });

  it('未知模型应记录用量但费用为 0', () => {
    tracker.recordUsage('unknown-model', {
      prompt_tokens: 2000,
      completion_tokens: 1000,
      total_tokens: 3000,
    });

    const record = tracker.getLastRecord()!;
    expect(record.estimatedCost).toBe(0);
    expect(record.totalTokens).toBe(3000);
  });

  it('多次记录应正确累计统计', () => {
    tracker.recordUsage('deepseek-chat', {
      prompt_tokens: 5000,
      completion_tokens: 2000,
      total_tokens: 7000,
    });

    tracker.recordUsage('deepseek-chat', {
      prompt_tokens: 3000,
      completion_tokens: 1000,
      total_tokens: 4000,
    });

    const stats = tracker.getSessionStats();
    expect(stats.totalCalls).toBe(2);
    expect(stats.totalPromptTokens).toBe(8000);
    expect(stats.totalCompletionTokens).toBe(3000);
    expect(stats.totalTokens).toBe(11000);
    // (5000/1M)*1 + (2000/1M)*2 + (3000/1M)*1 + (1000/1M)*2
    // = 0.005 + 0.004 + 0.003 + 0.002 = 0.014
    expect(stats.estimatedCost).toBeCloseTo(0.014, 6);
  });

  it('reset 应清空所有记录', () => {
    tracker.recordUsage('deepseek-chat', {
      prompt_tokens: 1000,
      completion_tokens: 500,
      total_tokens: 1500,
    });

    expect(tracker.getRecords()).toHaveLength(1);

    tracker.reset();

    expect(tracker.getRecords()).toHaveLength(0);
    expect(tracker.getSessionStats().totalCalls).toBe(0);
    expect(tracker.getLastRecord()).toBeNull();
  });

  it('getRecords 应返回副本而非内部引用', () => {
    tracker.recordUsage('deepseek-chat', {
      prompt_tokens: 1000,
      completion_tokens: 500,
      total_tokens: 1500,
    });

    const records = tracker.getRecords();
    records.pop(); // 修改副本

    expect(tracker.getRecords()).toHaveLength(1); // 原始不变
  });

  it('getLastRecord 应返回最后一条记录', () => {
    tracker.recordUsage('deepseek-chat', {
      prompt_tokens: 1000,
      completion_tokens: 500,
      total_tokens: 1500,
    });

    tracker.recordUsage('gpt-4o', {
      prompt_tokens: 2000,
      completion_tokens: 1000,
      total_tokens: 3000,
    });

    const last = tracker.getLastRecord()!;
    expect(last.model).toBe('gpt-4o');
    expect(last.totalTokens).toBe(3000);
  });

  describe('静态格式化方法', () => {
    it('formatCost 应正确格式化费用', () => {
      expect(CostTracker.formatCost(0)).toBe('¥0.00');
      expect(CostTracker.formatCost(0.005)).toBe('≈ ¥0.0050');
      expect(CostTracker.formatCost(1.234)).toBe('≈ ¥1.23');
      expect(CostTracker.formatCost(12.5)).toBe('≈ ¥12.50');
    });

    it('formatTokens 应加千分位分隔符', () => {
      expect(CostTracker.formatTokens(999)).toBe('999');
      expect(CostTracker.formatTokens(1000)).toBe('1,000');
      expect(CostTracker.formatTokens(1234567)).toBe('1,234,567');
    });
  });

  it('PRICING 应包含内置模型定价', () => {
    expect(CostTracker.PRICING['moonshot-v1-32k']).toBeDefined();
    expect(CostTracker.PRICING['deepseek-chat']).toBeDefined();
    expect(CostTracker.PRICING['gpt-4o']).toBeDefined();
    expect(CostTracker.PRICING['gpt-4o-mini']).toBeDefined();
    expect(CostTracker.PRICING['llama3']).toBeDefined();
    // llama3 should be free
    expect(CostTracker.PRICING['llama3'].inputPer1M).toBe(0);
    expect(CostTracker.PRICING['llama3'].outputPer1M).toBe(0);
  });
});
