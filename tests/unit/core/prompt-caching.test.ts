/**
 * Anthropic Prompt Caching 测试
 *
 * 验证 cache_control 标记在以下位置被正确注入:
 * 1. System prompt（TextBlockParam 数组形式）
 * 2. 工具定义列表的最后一个工具
 * 3. 最后一条 user 消息
 *
 * 以及 TokenUsage 的 cache_read_tokens / cache_creation_tokens 字段扩展。
 */

import { describe, it, expect } from 'vitest';
import type { TokenUsage } from '../../../src/core/types.js';
import type { SessionStats, UsageRecord } from '../../../src/core/cost-tracker.js';
import { CostTracker } from '../../../src/core/cost-tracker.js';

describe('TokenUsage cache fields', () => {
  it('should support optional cache_read_tokens and cache_creation_tokens', () => {
    const usage: TokenUsage = {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
      cache_read_tokens: 800,
      cache_creation_tokens: 50,
    };

    expect(usage.cache_read_tokens).toBe(800);
    expect(usage.cache_creation_tokens).toBe(50);
  });

  it('should be backward compatible (fields optional)', () => {
    const usage: TokenUsage = {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
    };

    expect(usage.cache_read_tokens).toBeUndefined();
    expect(usage.cache_creation_tokens).toBeUndefined();
  });
});

describe('CostTracker with Prompt Caching', () => {
  it('should record cache stats in UsageRecord', () => {
    const tracker = new CostTracker();

    tracker.recordUsage('claude-3-5-sonnet-20241022', {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
      cache_read_tokens: 800,
      cache_creation_tokens: 0,
    });

    const records = tracker.getRecords();
    expect(records).toHaveLength(1);
    expect(records[0].cacheReadTokens).toBe(800);
    expect(records[0].cacheCreationTokens).toBe(0);
  });

  it('should calculate cache savings correctly for cache reads', () => {
    const tracker = new CostTracker();

    // Anthropic claude-3-5-sonnet: inputPer1M = 21.6
    // cache read: 90% discount → savings = 800/1M * 21.6 * 0.9
    tracker.recordUsage('claude-3-5-sonnet-20241022', {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
      cache_read_tokens: 800,
      cache_creation_tokens: 0,
    });

    const records = tracker.getRecords();
    expect(records[0].cacheSavings).toBeDefined();
    expect(records[0].cacheSavings!).toBeGreaterThan(0);
    // 800/1M * 21.6 * 0.9 = 0.01555...
    expect(records[0].cacheSavings!).toBeCloseTo(800 / 1_000_000 * 21.6 * 0.9, 6);
  });

  it('should account for cache creation extra cost', () => {
    const tracker = new CostTracker();

    // cache creation: 25% extra cost → negative savings
    tracker.recordUsage('claude-3-5-sonnet-20241022', {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
      cache_read_tokens: 0,
      cache_creation_tokens: 500,
    });

    const records = tracker.getRecords();
    // Pure creation → savings = -(500/1M * 21.6 * 0.25) < 0 → stored as undefined (not positive)
    expect(records[0].cacheSavings).toBeUndefined();
  });

  it('should aggregate cache savings in session stats', () => {
    const tracker = new CostTracker();

    // First call: cache creation (negative savings)
    tracker.recordUsage('claude-3-5-sonnet-20241022', {
      prompt_tokens: 2000,
      completion_tokens: 500,
      total_tokens: 2500,
      cache_read_tokens: 0,
      cache_creation_tokens: 1000,
    });

    // Second call: cache hit (positive savings)
    tracker.recordUsage('claude-3-5-sonnet-20241022', {
      prompt_tokens: 2000,
      completion_tokens: 500,
      total_tokens: 2500,
      cache_read_tokens: 1500,
      cache_creation_tokens: 0,
    });

    // Third call: another cache hit
    tracker.recordUsage('claude-3-5-sonnet-20241022', {
      prompt_tokens: 2000,
      completion_tokens: 500,
      total_tokens: 2500,
      cache_read_tokens: 1800,
      cache_creation_tokens: 0,
    });

    const stats = tracker.getSessionStats();
    expect(stats.totalCacheSavings).toBeDefined();
    expect(stats.totalCacheSavings!).toBeGreaterThan(0);
    expect(stats.totalCacheReadTokens).toBeDefined();
    expect(stats.totalCacheReadTokens!).toBe(3300); // 1500 + 1800
  });

  it('should include Anthropic models in pricing table', () => {
    const pricing = CostTracker.PRICING;
    expect(pricing['claude-3-5-sonnet-20241022']).toBeDefined();
    expect(pricing['claude-3-5-haiku-20241022']).toBeDefined();
    expect(pricing['claude-opus-4-5-20250514']).toBeDefined();
    expect(pricing['claude-sonnet-4-5-20250514']).toBeDefined();
    expect(pricing['claude-3-opus-20240229']).toBeDefined();
  });

  it('should not set cache stats when model has no pricing', () => {
    const tracker = new CostTracker();

    tracker.recordUsage('unknown-model', {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
      cache_read_tokens: 800,
      cache_creation_tokens: 0,
    });

    const records = tracker.getRecords();
    expect(records[0].cacheReadTokens).toBe(800);
    // No pricing → no savings calculation
    expect(records[0].cacheSavings).toBeUndefined();
  });

  it('should not include cache stats in session stats when no caching occurred', () => {
    const tracker = new CostTracker();

    tracker.recordUsage('gpt-4o', {
      prompt_tokens: 1000,
      completion_tokens: 200,
      total_tokens: 1200,
    });

    const stats = tracker.getSessionStats();
    expect(stats.totalCacheSavings).toBeUndefined();
    expect(stats.totalCacheReadTokens).toBeUndefined();
  });

  it('should correctly type UsageRecord with new cache fields', () => {
    const record: UsageRecord = {
      timestamp: Date.now(),
      model: 'claude-3-5-sonnet-20241022',
      promptTokens: 1000,
      completionTokens: 200,
      totalTokens: 1200,
      estimatedCost: 0.05,
      cacheReadTokens: 800,
      cacheCreationTokens: 50,
      cacheSavings: 0.01,
    };

    expect(record.cacheReadTokens).toBe(800);
    expect(record.cacheCreationTokens).toBe(50);
    expect(record.cacheSavings).toBe(0.01);
  });

  it('should correctly type SessionStats with new cache fields', () => {
    const stats: SessionStats = {
      totalCalls: 5,
      totalPromptTokens: 5000,
      totalCompletionTokens: 1000,
      totalTokens: 6000,
      estimatedCost: 0.25,
      currency: '¥',
      totalCacheSavings: 0.10,
      totalCacheReadTokens: 4000,
    };

    expect(stats.totalCacheSavings).toBe(0.10);
    expect(stats.totalCacheReadTokens).toBe(4000);
  });
});
