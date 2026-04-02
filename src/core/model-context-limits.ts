/**
 * 模型上下文窗口限制配置
 *
 * 集中管理各模型的上下文窗口大小，供 ContextManager 在模型切换时
 * 自动调整 maxTokens 阈值，避免超窗或浪费容量。
 *
 * 设计原则：
 * - maxContextTokens: 模型最大支持的 token 数
 * - defaultMaxTokens: 推荐的 ContextManager maxTokens（通常为 contextWindow 的 80%，
 *   为 system prompt、工具定义等预留空间）
 */

/** 单个模型的上下文窗口配置 */
export interface ModelContextConfig {
  /** 模型最大上下文窗口（token 数） */
  maxContextTokens: number;
  /** 推荐的 ContextManager maxTokens（预留 ~20% 给 system prompt + 工具） */
  defaultMaxTokens: number;
}

/**
 * 内置模型上下文窗口配置表
 *
 * key 支持两种查找策略：
 * 1. 精确匹配模型名称（如 "gpt-4o"）
 * 2. 前缀匹配（如 "claude-sonnet" 匹配 "claude-sonnet-4-5-20250514"）
 */
const MODEL_CONTEXT_MAP: Record<string, ModelContextConfig> = {
  // ── Anthropic ──────────────────────────────────────────────
  'claude-opus-4-5': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },
  'claude-sonnet-4-5': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },
  'claude-haiku-3-5': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },
  'claude-3-opus': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },
  'claude-3-sonnet': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },
  'claude-3-haiku': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },

  // ── OpenAI ─────────────────────────────────────────────────
  'gpt-4o': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },
  'gpt-4o-mini': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },
  'gpt-4-turbo': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },
  'gpt-4': { maxContextTokens: 8_192, defaultMaxTokens: 6_000 },
  'gpt-3.5-turbo': { maxContextTokens: 16_385, defaultMaxTokens: 12_000 },
  'o1': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },
  'o1-mini': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },
  'o1-preview': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },
  'o3-mini': { maxContextTokens: 200_000, defaultMaxTokens: 160_000 },

  // ── DeepSeek ───────────────────────────────────────────────
  'deepseek-chat': { maxContextTokens: 64_000, defaultMaxTokens: 50_000 },
  'deepseek-coder': { maxContextTokens: 64_000, defaultMaxTokens: 50_000 },
  'deepseek-reasoner': { maxContextTokens: 64_000, defaultMaxTokens: 50_000 },

  // ── Kimi / Moonshot ────────────────────────────────────────
  'moonshot-v1-8k': { maxContextTokens: 8_000, defaultMaxTokens: 6_000 },
  'moonshot-v1-32k': { maxContextTokens: 32_000, defaultMaxTokens: 25_000 },
  'moonshot-v1-128k': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },

  // ── 本地模型（保守默认值） ─────────────────────────────────
  'llama3': { maxContextTokens: 8_000, defaultMaxTokens: 6_000 },
  'llama3.1': { maxContextTokens: 128_000, defaultMaxTokens: 100_000 },
  'mistral': { maxContextTokens: 32_000, defaultMaxTokens: 25_000 },
  'codellama': { maxContextTokens: 16_000, defaultMaxTokens: 12_000 },
  'qwen2': { maxContextTokens: 32_000, defaultMaxTokens: 25_000 },
  'gemma': { maxContextTokens: 8_000, defaultMaxTokens: 6_000 },
};

/** 未知模型的默认配置 */
const DEFAULT_CONFIG: ModelContextConfig = {
  maxContextTokens: 32_000,
  defaultMaxTokens: 25_000,
};

/**
 * 获取指定模型的上下文窗口配置
 *
 * 查找策略：
 * 1. 精确匹配（如 "gpt-4o" → 128K）
 * 2. 前缀匹配（如 "claude-sonnet-4-5-20250514" → 匹配 "claude-sonnet-4-5"）
 * 3. 回退到默认值（32K）
 */
export function getModelContextConfig(modelName: string): ModelContextConfig {
  // 1. 精确匹配
  const exact = MODEL_CONTEXT_MAP[modelName];
  if (exact) return exact;

  // 2. 前缀匹配（按 key 长度降序，优先匹配更具体的前缀）
  const keys = Object.keys(MODEL_CONTEXT_MAP).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (modelName.startsWith(key)) {
      return MODEL_CONTEXT_MAP[key];
    }
  }

  // 3. 模型名中包含已知关键词的宽松匹配
  const lowerModel = modelName.toLowerCase();
  if (lowerModel.includes('claude')) {
    return { maxContextTokens: 200_000, defaultMaxTokens: 160_000 };
  }
  if (lowerModel.includes('gpt-4o') || lowerModel.includes('gpt4o')) {
    return { maxContextTokens: 128_000, defaultMaxTokens: 100_000 };
  }
  if (lowerModel.includes('deepseek')) {
    return { maxContextTokens: 64_000, defaultMaxTokens: 50_000 };
  }

  return DEFAULT_CONFIG;
}

/**
 * 获取推荐的 maxTokens 值
 *
 * 快捷方法，直接返回 defaultMaxTokens。
 * 用于 ContextManager 在模型切换时调整阈值。
 */
export function getRecommendedMaxTokens(modelName: string): number {
  return getModelContextConfig(modelName).defaultMaxTokens;
}
