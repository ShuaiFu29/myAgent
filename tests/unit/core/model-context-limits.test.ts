/**
 * model-context-limits 单元测试
 */

import { describe, it, expect } from 'vitest';
import {
  getModelContextConfig,
  getRecommendedMaxTokens,
} from '../../../src/core/model-context-limits.js';

describe('model-context-limits', () => {
  // ============================================================
  //  精确匹配
  // ============================================================
  describe('精确匹配', () => {
    it('应返回 Claude 模型的 200K 配置', () => {
      const config = getModelContextConfig('claude-sonnet-4-5');
      expect(config.maxContextTokens).toBe(200_000);
      expect(config.defaultMaxTokens).toBe(160_000);
    });

    it('应返回 GPT-4o 的 128K 配置', () => {
      const config = getModelContextConfig('gpt-4o');
      expect(config.maxContextTokens).toBe(128_000);
      expect(config.defaultMaxTokens).toBe(100_000);
    });

    it('应返回 GPT-4 的 8K 配置', () => {
      const config = getModelContextConfig('gpt-4');
      expect(config.maxContextTokens).toBe(8_192);
      expect(config.defaultMaxTokens).toBe(6_000);
    });

    it('应返回 DeepSeek 的 64K 配置', () => {
      const config = getModelContextConfig('deepseek-chat');
      expect(config.maxContextTokens).toBe(64_000);
      expect(config.defaultMaxTokens).toBe(50_000);
    });

    it('应返回 Moonshot 32K 模型的正确配置', () => {
      const config = getModelContextConfig('moonshot-v1-32k');
      expect(config.maxContextTokens).toBe(32_000);
      expect(config.defaultMaxTokens).toBe(25_000);
    });

    it('应返回本地 Llama3 的 8K 配置', () => {
      const config = getModelContextConfig('llama3');
      expect(config.maxContextTokens).toBe(8_000);
      expect(config.defaultMaxTokens).toBe(6_000);
    });

    it('应返回 o1 模型的 200K 配置', () => {
      const config = getModelContextConfig('o1');
      expect(config.maxContextTokens).toBe(200_000);
    });
  });

  // ============================================================
  //  前缀匹配
  // ============================================================
  describe('前缀匹配', () => {
    it('应通过前缀匹配 claude-sonnet-4-5-20250514', () => {
      const config = getModelContextConfig('claude-sonnet-4-5-20250514');
      expect(config.maxContextTokens).toBe(200_000);
      expect(config.defaultMaxTokens).toBe(160_000);
    });

    it('应通过前缀匹配 gpt-4o-2024-08-06', () => {
      const config = getModelContextConfig('gpt-4o-2024-08-06');
      expect(config.maxContextTokens).toBe(128_000);
    });

    it('应通过前缀匹配 deepseek-chat-v3', () => {
      const config = getModelContextConfig('deepseek-chat-v3');
      expect(config.maxContextTokens).toBe(64_000);
    });

    it('应优先匹配更具体的前缀', () => {
      // gpt-4o-mini 应匹配到 gpt-4o-mini（精确），而非 gpt-4o（前缀）
      const config = getModelContextConfig('gpt-4o-mini');
      expect(config.maxContextTokens).toBe(128_000);
    });
  });

  // ============================================================
  //  关键词匹配
  // ============================================================
  describe('关键词匹配', () => {
    it('模型名包含 claude 应返回 200K', () => {
      const config = getModelContextConfig('my-custom-claude-model');
      expect(config.maxContextTokens).toBe(200_000);
    });

    it('模型名包含 deepseek 应返回 64K', () => {
      const config = getModelContextConfig('custom-deepseek-v2');
      expect(config.maxContextTokens).toBe(64_000);
    });

    it('模型名包含 gpt-4o 应返回 128K', () => {
      const config = getModelContextConfig('custom-gpt-4o-wrapper');
      expect(config.maxContextTokens).toBe(128_000);
    });
  });

  // ============================================================
  //  默认值回退
  // ============================================================
  describe('默认值回退', () => {
    it('完全未知的模型应返回默认 32K', () => {
      const config = getModelContextConfig('totally-unknown-model');
      expect(config.maxContextTokens).toBe(32_000);
      expect(config.defaultMaxTokens).toBe(25_000);
    });

    it('空字符串应返回默认值', () => {
      const config = getModelContextConfig('');
      expect(config.maxContextTokens).toBe(32_000);
    });
  });

  // ============================================================
  //  getRecommendedMaxTokens 快捷方法
  // ============================================================
  describe('getRecommendedMaxTokens', () => {
    it('应返回 Claude 模型的推荐 maxTokens', () => {
      expect(getRecommendedMaxTokens('claude-sonnet-4-5')).toBe(160_000);
    });

    it('应返回 GPT-4o 的推荐 maxTokens', () => {
      expect(getRecommendedMaxTokens('gpt-4o')).toBe(100_000);
    });

    it('未知模型应返回默认 25_000', () => {
      expect(getRecommendedMaxTokens('unknown-model')).toBe(25_000);
    });

    it('应与 getModelContextConfig 的 defaultMaxTokens 一致', () => {
      const models = ['claude-sonnet-4-5', 'gpt-4o', 'deepseek-chat', 'moonshot-v1-128k'];
      for (const model of models) {
        expect(getRecommendedMaxTokens(model)).toBe(
          getModelContextConfig(model).defaultMaxTokens,
        );
      }
    });
  });

  // ============================================================
  //  defaultMaxTokens 约束验证
  // ============================================================
  describe('defaultMaxTokens 约束', () => {
    it('defaultMaxTokens 应始终小于 maxContextTokens', () => {
      const testModels = [
        'claude-sonnet-4-5', 'gpt-4o', 'gpt-4', 'deepseek-chat',
        'moonshot-v1-8k', 'llama3', 'unknown-model',
      ];
      for (const model of testModels) {
        const config = getModelContextConfig(model);
        expect(config.defaultMaxTokens).toBeLessThan(config.maxContextTokens);
      }
    });
  });
});
