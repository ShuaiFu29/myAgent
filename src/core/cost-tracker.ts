/**
 * Token 消耗追踪与成本估算
 *
 * 实时追踪每次 LLM API 调用的 token 消耗，基于模型定价估算费用。
 */

import type { TokenUsage } from './types.js';

/** 模型定价（每百万 token，单位：元） */
export interface ModelPricing {
  /** 每百万 prompt token 的费用 */
  inputPer1M: number;
  /** 每百万 completion token 的费用 */
  outputPer1M: number;
}

/** 单次使用记录 */
export interface UsageRecord {
  timestamp: number;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
}

/** 会话统计 */
export interface SessionStats {
  totalCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  currency: string;
}

export class CostTracker {
  private records: UsageRecord[] = [];

  /** 内置模型定价表（单位：元 / 百万 token） */
  static readonly PRICING: Record<string, ModelPricing> = {
    // Kimi / Moonshot
    'moonshot-v1-8k': { inputPer1M: 12, outputPer1M: 12 },
    'moonshot-v1-32k': { inputPer1M: 24, outputPer1M: 24 },
    'moonshot-v1-128k': { inputPer1M: 60, outputPer1M: 60 },
    // DeepSeek
    'deepseek-chat': { inputPer1M: 1, outputPer1M: 2 },
    'deepseek-reasoner': { inputPer1M: 4, outputPer1M: 16 },
    // OpenAI (转换为元，汇率约 7.2)
    'gpt-4o': { inputPer1M: 18, outputPer1M: 72 },
    'gpt-4o-mini': { inputPer1M: 1.1, outputPer1M: 4.3 },
    'gpt-4-turbo': { inputPer1M: 72, outputPer1M: 216 },
    // 本地模型（免费）
    'llama3': { inputPer1M: 0, outputPer1M: 0 },
  };

  /** 记录一次 API 调用的 token 用量 */
  recordUsage(model: string, usage: TokenUsage): void {
    const pricing = CostTracker.PRICING[model];
    let estimatedCost = 0;

    if (pricing) {
      estimatedCost =
        (usage.prompt_tokens / 1_000_000) * pricing.inputPer1M +
        (usage.completion_tokens / 1_000_000) * pricing.outputPer1M;
    }

    this.records.push({
      timestamp: Date.now(),
      model,
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
      estimatedCost,
    });
  }

  /** 获取本次会话累计统计 */
  getSessionStats(): SessionStats {
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    let estimatedCost = 0;

    for (const r of this.records) {
      totalPromptTokens += r.promptTokens;
      totalCompletionTokens += r.completionTokens;
      totalTokens += r.totalTokens;
      estimatedCost += r.estimatedCost;
    }

    return {
      totalCalls: this.records.length,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens,
      estimatedCost,
      currency: '¥',
    };
  }

  /** 获取最近一次记录 */
  getLastRecord(): UsageRecord | null {
    return this.records.length > 0 ? this.records[this.records.length - 1] : null;
  }

  /** 获取详细记录 */
  getRecords(): UsageRecord[] {
    return [...this.records];
  }

  /** 重置统计 */
  reset(): void {
    this.records = [];
  }

  /** 格式化费用显示 */
  static formatCost(cost: number): string {
    if (cost === 0) return '¥0.00';
    if (cost < 0.01) return `≈ ¥${cost.toFixed(4)}`;
    return `≈ ¥${cost.toFixed(2)}`;
  }

  /** 格式化 token 数显示（加千分位） */
  static formatTokens(count: number): string {
    return count.toLocaleString('en-US');
  }
}
