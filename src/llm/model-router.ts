/**
 * 智能模型路由器 (Smart Model Router)
 *
 * 根据用户查询的任务类型、复杂度自动选择最优模型。
 *
 * 设计思路：
 * 1. 分析用户输入，分类为不同的任务类型 (代码生成/问答/翻译/调试/重构等)
 * 2. 评估任务复杂度 (简单/中等/复杂)
 * 3. 根据任务类型 + 复杂度 + 可用 Provider 列表，选择最合适的模型
 * 4. 支持用户通过配置自定义路由策略
 *
 * 使用场景：
 * - 简单问答 → 快速廉价模型 (gpt-4o-mini / deepseek-chat)
 * - 复杂代码生成 → 强力模型 (claude-sonnet / gpt-4o)
 * - 代码审查/重构 → 思考模型 (claude-sonnet with thinking)
 */

import type { ProviderConfig } from '../core/types.js';
import { BUILTIN_PROVIDERS } from '../core/config.js';

// ── 任务分类 ──────────────────────────────────────────────────────

/** 任务类型 */
export enum TaskType {
  /** 代码生成（编写新代码、实现功能） */
  CODE_GENERATION = 'code_generation',
  /** 代码调试（修复 Bug、排查问题） */
  CODE_DEBUG = 'code_debug',
  /** 代码重构（优化、改善代码结构） */
  CODE_REFACTOR = 'code_refactor',
  /** 代码解释（理解、分析现有代码） */
  CODE_EXPLAIN = 'code_explain',
  /** 简单问答（概念性问题、用法查询） */
  SIMPLE_QA = 'simple_qa',
  /** 文件操作（读写文件、搜索、移动） */
  FILE_OPERATION = 'file_operation',
  /** Git 操作（提交、分支、合并） */
  GIT_OPERATION = 'git_operation',
  /** 架构设计（系统设计、技术选型） */
  ARCHITECTURE = 'architecture',
  /** 通用对话（闲聊、不明确的请求） */
  GENERAL = 'general',
}

/** 任务复杂度 */
export enum TaskComplexity {
  /** 简单：一步完成，无需深度推理 */
  SIMPLE = 'simple',
  /** 中等：需要多步思考或多文件操作 */
  MODERATE = 'moderate',
  /** 复杂：需要深度推理、大量代码生成或架构级思考 */
  COMPLEX = 'complex',
}

/** 任务分析结果 */
export interface TaskAnalysis {
  type: TaskType;
  complexity: TaskComplexity;
  /** 置信度 (0-1) */
  confidence: number;
  /** 分析依据 */
  reason: string;
}

/** 路由决策结果 */
export interface RoutingDecision {
  /** 推荐的 Provider 名称 */
  provider: string;
  /** 推荐的模型名称 */
  model: string;
  /** 是否启用思考模式 (Anthropic) */
  enableThinking?: boolean;
  /** 路由原因 */
  reason: string;
  /** 任务分析 */
  taskAnalysis: TaskAnalysis;
}

// ── 模型能力定义 ──────────────────────────────────────────────────

/** 模型能力画像 */
interface ModelProfile {
  /** Provider 名称 */
  provider: string;
  /** 模型名称 */
  model: string;
  /** 代码生成能力 (0-10) */
  codeGeneration: number;
  /** 推理能力 (0-10) */
  reasoning: number;
  /** 响应速度 (0-10, 10=最快) */
  speed: number;
  /** 成本效益 (0-10, 10=最便宜) */
  costEfficiency: number;
  /** 上下文窗口大小 */
  contextWindow: number;
  /** 是否支持思考模式 */
  supportsThinking: boolean;
  /** Provider 类型 */
  type: 'openai-compat' | 'anthropic';
}

/** 内置模型能力画像 */
const MODEL_PROFILES: ModelProfile[] = [
  {
    provider: 'claude-sonnet',
    model: 'claude-sonnet-4-5',
    codeGeneration: 9,
    reasoning: 10,
    speed: 6,
    costEfficiency: 5,
    contextWindow: 200_000,
    supportsThinking: true,
    type: 'anthropic',
  },
  {
    provider: 'claude-haiku',
    model: 'claude-haiku-3-5',
    codeGeneration: 7,
    reasoning: 7,
    speed: 9,
    costEfficiency: 8,
    contextWindow: 200_000,
    supportsThinking: false,
    type: 'anthropic',
  },
  {
    provider: 'anthropic',
    model: 'claude-opus-4-5',
    codeGeneration: 10,
    reasoning: 10,
    speed: 4,
    costEfficiency: 3,
    contextWindow: 200_000,
    supportsThinking: true,
    type: 'anthropic',
  },
  {
    provider: 'openai',
    model: 'gpt-4o',
    codeGeneration: 8,
    reasoning: 8,
    speed: 7,
    costEfficiency: 6,
    contextWindow: 128_000,
    supportsThinking: false,
    type: 'openai-compat',
  },
  {
    provider: 'openai-mini',
    model: 'gpt-4o-mini',
    codeGeneration: 6,
    reasoning: 6,
    speed: 9,
    costEfficiency: 9,
    contextWindow: 128_000,
    supportsThinking: false,
    type: 'openai-compat',
  },
  {
    provider: 'deepseek',
    model: 'deepseek-chat',
    codeGeneration: 8,
    reasoning: 8,
    speed: 7,
    costEfficiency: 9,
    contextWindow: 64_000,
    supportsThinking: false,
    type: 'openai-compat',
  },
  {
    provider: 'kimi',
    model: 'moonshot-v1-32k',
    codeGeneration: 6,
    reasoning: 6,
    speed: 7,
    costEfficiency: 7,
    contextWindow: 32_000,
    supportsThinking: false,
    type: 'openai-compat',
  },
  {
    provider: 'local',
    model: 'llama3',
    codeGeneration: 5,
    reasoning: 5,
    speed: 6,
    costEfficiency: 10,
    contextWindow: 8_000,
    supportsThinking: false,
    type: 'openai-compat',
  },
];

// ── 任务分类关键词 ─────────────────────────────────────────────────

/** 关键词 → 任务类型映射 */
interface KeywordRule {
  keywords: RegExp[];
  type: TaskType;
  /** 此规则暗示的最低复杂度 */
  minComplexity?: TaskComplexity;
}

const KEYWORD_RULES: KeywordRule[] = [
  // 架构设计（最先匹配，权重最高）
  {
    keywords: [
      /架构|设计方案|技术选型|系统设计|设计模式/,
      /architect/i,
      /system\s*design/i,
      /design\s*pattern/i,
    ],
    type: TaskType.ARCHITECTURE,
    minComplexity: TaskComplexity.COMPLEX,
  },
  // 代码重构
  {
    keywords: [
      /重构|优化|改[进善]|refactor/i,
      /clean\s*up/i,
      /improve|simplif/i,
      /性能优化|performance/i,
    ],
    type: TaskType.CODE_REFACTOR,
    minComplexity: TaskComplexity.MODERATE,
  },
  // 代码调试
  {
    keywords: [
      /修复|fix|bug|debug|调试|排查|报错|错误|异常/i,
      /不[工运]作|失败|crash/i,
      /为什么.*不/,
      /error|fail|broken/i,
    ],
    type: TaskType.CODE_DEBUG,
  },
  // 代码解释
  {
    keywords: [
      /解释|explain|解读|分析.*代码|这[段个].*是.*什么/,
      /what\s+does|how\s+does/i,
      /代码.*作用|代码.*功能|代码.*意思/,
      /理解|understand/i,
    ],
    type: TaskType.CODE_EXPLAIN,
  },
  // 代码生成
  {
    keywords: [
      /实现|implement|编写|写[一个]*|创建|生成|开发/,
      /添加.*功能|add.*feature/i,
      /新增|create|build|make/i,
      /写.*函数|写.*类|写.*组件|写.*方法|写.*接口/,
      /帮我.*写|帮我.*实现|帮我.*创建/,
    ],
    type: TaskType.CODE_GENERATION,
  },
  // Git 操作
  {
    keywords: [
      /git|commit|push|pull|merge|branch|rebase/i,
      /提交|推送|拉取|合并|分支/,
      /stash|cherry.?pick|tag/i,
    ],
    type: TaskType.GIT_OPERATION,
  },
  // 文件操作
  {
    keywords: [
      /文件|目录|文件夹|读取|写入|搜索|查找|移动|删除|复制/,
      /file|directory|folder|read|write|search|find|move|delete|copy/i,
      /ls|cat|grep|find\s/i,
    ],
    type: TaskType.FILE_OPERATION,
  },
  // 简单问答
  {
    keywords: [
      /是什么|什么是|怎[么样]用|如何|用法|区别/,
      /what\s+is|how\s+to|difference/i,
      /explain\s+(?:the\s+)?concept/i,
      /有什么.*推荐|建议/,
    ],
    type: TaskType.SIMPLE_QA,
  },
];

// ── 复杂度评估指标 ─────────────────────────────────────────────────

/** 复杂度信号 */
interface ComplexitySignal {
  pattern: RegExp;
  weight: number;
  description: string;
}

const COMPLEXITY_SIGNALS: ComplexitySignal[] = [
  // 高复杂度信号
  { pattern: /多[个种]文件|across.*files|multiple.*files/i, weight: 2, description: '多文件操作' },
  { pattern: /整[个体]项目|entire.*project|whole.*codebase/i, weight: 3, description: '全项目范围' },
  { pattern: /从[零头]开始|from\s+scratch/i, weight: 2, description: '从零开始' },
  { pattern: /完整[的地]|comprehensive|thorough/i, weight: 1, description: '完整性要求' },
  { pattern: /架构|architecture|system/i, weight: 2, description: '架构级别' },
  { pattern: /测试.*覆盖|test.*coverage|单元测试/i, weight: 1, description: '测试要求' },
  { pattern: /数据库|database|sql|migration/i, weight: 1, description: '数据库操作' },
  { pattern: /安全|security|auth|encrypt/i, weight: 1, description: '安全相关' },
  { pattern: /并发|concurrent|async|parallel/i, weight: 1, description: '并发处理' },
  { pattern: /所有|全部|每[一个]|all\b/i, weight: 1, description: '全量操作' },

  // 低复杂度信号 (负权重)
  { pattern: /简[单短]|quick|simple|fast/i, weight: -1, description: '简单标识' },
  { pattern: /一[个行]|single|one\b/i, weight: -1, description: '单一操作' },
  { pattern: /看[看一下]|查[看一下]|check|show/i, weight: -1, description: '查看操作' },
];

// ── 路由策略 ──────────────────────────────────────────────────────

/** 任务类型 → 模型能力权重 */
const TASK_WEIGHTS: Record<TaskType, { code: number; reasoning: number; speed: number; cost: number }> = {
  [TaskType.CODE_GENERATION]:  { code: 0.40, reasoning: 0.25, speed: 0.15, cost: 0.20 },
  [TaskType.CODE_DEBUG]:       { code: 0.30, reasoning: 0.35, speed: 0.15, cost: 0.20 },
  [TaskType.CODE_REFACTOR]:    { code: 0.35, reasoning: 0.30, speed: 0.10, cost: 0.25 },
  [TaskType.CODE_EXPLAIN]:     { code: 0.20, reasoning: 0.30, speed: 0.25, cost: 0.25 },
  [TaskType.SIMPLE_QA]:        { code: 0.05, reasoning: 0.20, speed: 0.40, cost: 0.35 },
  [TaskType.FILE_OPERATION]:   { code: 0.10, reasoning: 0.15, speed: 0.40, cost: 0.35 },
  [TaskType.GIT_OPERATION]:    { code: 0.10, reasoning: 0.15, speed: 0.40, cost: 0.35 },
  [TaskType.ARCHITECTURE]:     { code: 0.25, reasoning: 0.45, speed: 0.05, cost: 0.25 },
  [TaskType.GENERAL]:          { code: 0.15, reasoning: 0.25, speed: 0.30, cost: 0.30 },
};

// ── 路由配置 ──────────────────────────────────────────────────────

/** 用户自定义路由规则 */
export interface RoutingRule {
  /** 匹配的任务类型（可选，不设则匹配所有） */
  taskType?: TaskType;
  /** 匹配的复杂度（可选，不设则匹配所有） */
  complexity?: TaskComplexity;
  /** 路由到的 Provider 名称 */
  provider: string;
  /** 是否启用思考模式 */
  enableThinking?: boolean;
}

/** 路由器配置 */
export interface ModelRouterConfig {
  /** 是否启用智能路由，默认 false（兼容现有行为） */
  enabled: boolean;
  /** 用户自定义路由规则（优先级高于自动路由） */
  rules?: RoutingRule[];
  /** 可用的 Provider 列表（已配置 API Key 的），为空则使用所有内置 Provider */
  availableProviders?: string[];
  /** 偏好：倾向快速还是质量 */
  preference?: 'speed' | 'quality' | 'balanced';
}

// ── 智能模型路由器 ─────────────────────────────────────────────────

export class ModelRouter {
  private config: ModelRouterConfig;
  private availableProfiles: ModelProfile[];

  constructor(config: ModelRouterConfig) {
    this.config = config;
    this.availableProfiles = this.resolveAvailableProfiles();
  }

  /**
   * 分析用户输入并选择最优模型
   */
  route(userMessage: string, currentProvider?: string): RoutingDecision {
    const analysis = this.analyzeTask(userMessage);

    // 1. 先检查用户自定义规则
    const customMatch = this.matchCustomRule(analysis);
    if (customMatch) {
      return customMatch;
    }

    // 2. 自动路由
    return this.autoRoute(analysis, currentProvider);
  }

  /**
   * 分析用户消息，判断任务类型和复杂度
   */
  analyzeTask(message: string): TaskAnalysis {
    const normalizedMessage = message.trim();

    // 1. 基于关键词匹配任务类型
    let bestMatch: { type: TaskType; confidence: number; minComplexity?: TaskComplexity } | null = null;

    for (const rule of KEYWORD_RULES) {
      let matchCount = 0;
      for (const keyword of rule.keywords) {
        if (keyword.test(normalizedMessage)) {
          matchCount++;
        }
      }
      if (matchCount > 0) {
        const confidence = Math.min(0.5 + matchCount * 0.2, 0.95);
        if (!bestMatch || confidence > bestMatch.confidence) {
          bestMatch = { type: rule.type, confidence, minComplexity: rule.minComplexity };
        }
      }
    }

    const taskType = bestMatch?.type ?? TaskType.GENERAL;
    const baseConfidence = bestMatch?.confidence ?? 0.3;

    // 2. 评估复杂度
    let complexityScore = 0;
    const signals: string[] = [];

    for (const signal of COMPLEXITY_SIGNALS) {
      if (signal.pattern.test(normalizedMessage)) {
        complexityScore += signal.weight;
        signals.push(signal.description);
      }
    }

    // 消息长度也影响复杂度判断
    if (normalizedMessage.length > 500) {
      complexityScore += 2;
      signals.push('长消息');
    } else if (normalizedMessage.length > 200) {
      complexityScore += 1;
      signals.push('中等长度');
    }

    // 包含代码块通常意味着更复杂
    const codeBlockCount = (normalizedMessage.match(/```/g) || []).length / 2;
    if (codeBlockCount >= 1) {
      complexityScore += Math.min(codeBlockCount, 3);
      signals.push(`${Math.floor(codeBlockCount)} 个代码块`);
    }

    // 确定复杂度等级
    let complexity: TaskComplexity;
    if (complexityScore >= 4) {
      complexity = TaskComplexity.COMPLEX;
    } else if (complexityScore >= 2) {
      complexity = TaskComplexity.MODERATE;
    } else {
      complexity = TaskComplexity.SIMPLE;
    }

    // 应用最低复杂度约束
    if (bestMatch?.minComplexity) {
      const order = [TaskComplexity.SIMPLE, TaskComplexity.MODERATE, TaskComplexity.COMPLEX];
      const currentIdx = order.indexOf(complexity);
      const minIdx = order.indexOf(bestMatch.minComplexity);
      if (currentIdx < minIdx) {
        complexity = bestMatch.minComplexity;
      }
    }

    return {
      type: taskType,
      complexity,
      confidence: baseConfidence,
      reason: signals.length > 0
        ? `检测到信号: ${signals.join(', ')}`
        : '未检测到特殊信号，使用默认分类',
    };
  }

  /**
   * 更新可用 Provider 列表
   */
  updateAvailableProviders(providers: string[]): void {
    this.config.availableProviders = providers;
    this.availableProfiles = this.resolveAvailableProfiles();
  }

  /**
   * 获取当前路由配置
   */
  getConfig(): Readonly<ModelRouterConfig> {
    return this.config;
  }

  /**
   * 启用或禁用智能路由
   */
  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
  }

  /**
   * 设置路由偏好
   */
  setPreference(preference: 'speed' | 'quality' | 'balanced'): void {
    this.config.preference = preference;
  }

  // ── 内部方法 ─────────────────────────────────────────────────────

  /** 解析可用的模型画像 */
  private resolveAvailableProfiles(): ModelProfile[] {
    if (!this.config.availableProviders || this.config.availableProviders.length === 0) {
      return MODEL_PROFILES;
    }
    return MODEL_PROFILES.filter((p) =>
      this.config.availableProviders!.includes(p.provider),
    );
  }

  /** 匹配用户自定义路由规则 */
  private matchCustomRule(analysis: TaskAnalysis): RoutingDecision | null {
    if (!this.config.rules || this.config.rules.length === 0) return null;

    for (const rule of this.config.rules) {
      const typeMatch = !rule.taskType || rule.taskType === analysis.type;
      const complexityMatch = !rule.complexity || rule.complexity === analysis.complexity;

      if (typeMatch && complexityMatch) {
        const profile = MODEL_PROFILES.find((p) => p.provider === rule.provider);
        const builtin = BUILTIN_PROVIDERS[rule.provider];
        const model = profile?.model ?? builtin?.model ?? rule.provider;

        return {
          provider: rule.provider,
          model,
          enableThinking: rule.enableThinking,
          reason: `命中自定义路由规则: 任务=${analysis.type}, 复杂度=${analysis.complexity}`,
          taskAnalysis: analysis,
        };
      }
    }
    return null;
  }

  /** 自动路由：根据任务分析 + 模型画像计算最优模型 */
  private autoRoute(analysis: TaskAnalysis, currentProvider?: string): RoutingDecision {
    if (this.availableProfiles.length === 0) {
      // fallback: 无可用模型时返回当前 Provider
      const fallbackProvider = currentProvider ?? 'kimi';
      const builtin = BUILTIN_PROVIDERS[fallbackProvider];
      return {
        provider: fallbackProvider,
        model: builtin?.model ?? 'unknown',
        reason: '无可用模型画像，使用当前 Provider',
        taskAnalysis: analysis,
      };
    }

    // 获取任务权重
    const weights = TASK_WEIGHTS[analysis.type];

    // 偏好调整
    const preferenceMultiplier = this.getPreferenceMultiplier();

    // 计算每个模型的得分
    const scores = this.availableProfiles.map((profile) => {
      let score =
        profile.codeGeneration * weights.code * preferenceMultiplier.code +
        profile.reasoning * weights.reasoning * preferenceMultiplier.reasoning +
        profile.speed * weights.speed * preferenceMultiplier.speed +
        profile.costEfficiency * weights.cost * preferenceMultiplier.cost;

      // 复杂任务 bonus: 偏好强推理模型
      if (analysis.complexity === TaskComplexity.COMPLEX) {
        score += profile.reasoning * 0.15;
        if (profile.supportsThinking) {
          score += 1.0;
        }
      }

      // 简单任务 bonus: 偏好快速廉价模型
      if (analysis.complexity === TaskComplexity.SIMPLE) {
        score += profile.speed * 0.1 + profile.costEfficiency * 0.1;
      }

      // 当前 Provider 微调：如果任务不需要切换，给当前 Provider 一个小 bonus 以减少频繁切换
      if (currentProvider && profile.provider === currentProvider) {
        score += 0.3;
      }

      return { profile, score };
    });

    // 排序取最优
    scores.sort((a, b) => b.score - a.score);
    const best = scores[0];

    // 判断是否启用思考模式
    const enableThinking =
      best.profile.supportsThinking &&
      (analysis.complexity === TaskComplexity.COMPLEX ||
       analysis.type === TaskType.ARCHITECTURE);

    return {
      provider: best.profile.provider,
      model: best.profile.model,
      enableThinking,
      reason: this.formatRoutingReason(analysis, best.profile, scores.slice(0, 3)),
      taskAnalysis: analysis,
    };
  }

  /** 获取偏好系数 */
  private getPreferenceMultiplier(): { code: number; reasoning: number; speed: number; cost: number } {
    switch (this.config.preference) {
      case 'speed':
        return { code: 0.8, reasoning: 0.8, speed: 1.5, cost: 1.3 };
      case 'quality':
        return { code: 1.3, reasoning: 1.5, speed: 0.6, cost: 0.6 };
      case 'balanced':
      default:
        return { code: 1.0, reasoning: 1.0, speed: 1.0, cost: 1.0 };
    }
  }

  /** 格式化路由原因（人类可读） */
  private formatRoutingReason(
    analysis: TaskAnalysis,
    chosen: ModelProfile,
    topCandidates: Array<{ profile: ModelProfile; score: number }>,
  ): string {
    const taskLabel = this.taskTypeLabel(analysis.type);
    const complexityLabel = this.complexityLabel(analysis.complexity);
    const candidateList = topCandidates
      .map((c, i) => `${i + 1}. ${c.profile.provider}/${c.profile.model} (${c.score.toFixed(2)})`)
      .join(', ');

    return `${taskLabel}(${complexityLabel}) → ${chosen.provider}/${chosen.model} | 候选: ${candidateList}`;
  }

  private taskTypeLabel(type: TaskType): string {
    const labels: Record<TaskType, string> = {
      [TaskType.CODE_GENERATION]: '代码生成',
      [TaskType.CODE_DEBUG]: '代码调试',
      [TaskType.CODE_REFACTOR]: '代码重构',
      [TaskType.CODE_EXPLAIN]: '代码解释',
      [TaskType.SIMPLE_QA]: '简单问答',
      [TaskType.FILE_OPERATION]: '文件操作',
      [TaskType.GIT_OPERATION]: 'Git 操作',
      [TaskType.ARCHITECTURE]: '架构设计',
      [TaskType.GENERAL]: '通用对话',
    };
    return labels[type];
  }

  private complexityLabel(complexity: TaskComplexity): string {
    const labels: Record<TaskComplexity, string> = {
      [TaskComplexity.SIMPLE]: '简单',
      [TaskComplexity.MODERATE]: '中等',
      [TaskComplexity.COMPLEX]: '复杂',
    };
    return labels[complexity];
  }
}

/**
 * 从已配置的 Provider 列表中提取可用 Provider 名称
 */
export function getAvailableProviders(
  providers: Record<string, ProviderConfig>,
): string[] {
  return Object.entries(providers)
    .filter(([, config]) => config.apiKey && config.apiKey.length > 0)
    .map(([name]) => name);
}
