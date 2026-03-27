/**
 * Skill 执行引擎
 *
 * 负责执行 Skill，处理参数验证、错误处理等
 */

import type { Skill, SkillRegistry, SkillResult, SkillExecutionContext, SkillMetadata } from './skill.js';
import type { Message } from './types.js';
import type { ToolRegistry } from '../tools/registry.js';

export interface SkillExecutionOptions {
  timeout?: number;
  retryCount?: number;
  stopOnError?: boolean;
}

export class SkillExecutor {
  constructor(
    private skillRegistry: SkillRegistry,
    private toolRegistry: ToolRegistry,
    private conversationHistory: Message[] = []
  ) {}

  /**
   * 执行 Skill（别名方法，用于兼容测试）
   */
  async execute(
    skillId: string,
    parameters: Record<string, unknown>,
    options?: SkillExecutionOptions
  ): Promise<SkillResult> {
    return this.executeSkill(skillId, parameters, options);
  }

  /**
   * 执行 Skill
   */
  async executeSkill(
    skillId: string,
    parameters: Record<string, unknown>,
    options?: SkillExecutionOptions
  ): Promise<SkillResult> {
    const skill = this.skillRegistry.getSkill(skillId);
    if (!skill) {
      return {
        success: false,
        output: `Skill 不存在: ${skillId}`,
        error: `Skill not found: ${skillId}`
      };
    }

    // 验证参数
    const errors = skill.getParameterErrors(parameters);
    if (errors.length > 0) {
      return {
        success: false,
        output: `参数错误: ${errors.join(', ')}`,
        error: errors.join(', ')
      };
    }

    // 检查依赖的 Skill
    if (skill.metadata.requiredSkills?.length) {
      for (const requiredSkillId of skill.metadata.requiredSkills) {
        if (!this.skillRegistry.getSkill(requiredSkillId)) {
          return {
            success: false,
            output: `缺少依赖的 Skill: ${requiredSkillId}`,
            error: `Required skill not found: ${requiredSkillId}`
          };
        }
      }
    }

    // 创建执行上下文
    const context: SkillExecutionContext = {
      skillId,
      parameters,
      toolRegistry: this.toolRegistry,
      skillRegistry: this.skillRegistry,
      conversationHistory: this.conversationHistory
    };

    // 处理重试
    const retryCount = options?.retryCount ?? 1;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < retryCount; attempt++) {
      try {
        const startTime = Date.now();
        
        // 处理超时
        let result: SkillResult;
        if (options?.timeout) {
          result = await Promise.race([
            skill.execute(context),
            new Promise<SkillResult>((_, reject) =>
              setTimeout(() => reject(new Error('Skill execution timeout')), options.timeout)
            )
          ]);
        } else {
          result = await skill.execute(context);
        }

        const executionTime = Date.now() - startTime;
        
        // 添加执行时间到元数据
        if (!result.metadata) {
          result.metadata = {
            executionTime,
            toolsCalled: [],
            skillsCalled: []
          };
        } else {
          result.metadata.executionTime = executionTime;
        }

        // 如果成功，直接返回
        if (result.success) {
          return result;
        }

        // 如果失败但不是最后一次尝试，继续重试
        if (attempt < retryCount - 1) {
          lastError = new Error(result.error || String(result.output));
          continue;
        }

        // 最后一次尝试失败，返回结果
        return result;
      } catch (error) {
        lastError = error as Error;
        
        // 如果是最后一次尝试，返回错误
        if (attempt === retryCount - 1) {
          const errorMsg = lastError.message;
          return {
            success: false,
            output: `Skill 执行失败: ${errorMsg}`,
            error: errorMsg
          };
        }
      }
    }

    // 不应该到达这里
    const errorMsg = lastError?.message ?? 'Unknown error';
    return {
      success: false,
      output: `Skill 执行失败: ${errorMsg}`,
      error: errorMsg
    };
  }

  /**
   * 批量执行 Skill
   */
  async executeBatch(
    skills: Array<{ skillId: string; parameters: Record<string, unknown> }>,
    options?: SkillExecutionOptions
  ): Promise<SkillResult[]> {
    const results: SkillResult[] = [];

    for (const { skillId, parameters } of skills) {
      const result = await this.executeSkill(skillId, parameters, options);
      results.push(result);

      if (options?.stopOnError && !result.success) {
        break;
      }
    }

    return results;
  }

  /**
   * 链式执行 Skill（前一个 Skill 的输出作为下一个 Skill 的输入）
   */
  async chain(
    skills: Array<{ skillId: string; parameters: Record<string, unknown> }>,
    options?: SkillExecutionOptions
  ): Promise<{
    success: boolean;
    results: SkillResult[];
    output: unknown;
  }> {
    const results: SkillResult[] = [];
    let previousOutput: unknown = null;

    for (const { skillId, parameters } of skills) {
      // 如果有前一个输出，将其作为 input 参数传递
      const finalParams = previousOutput
        ? { ...parameters, input: previousOutput }
        : parameters;

      const result = await this.executeSkill(skillId, finalParams, options);
      results.push(result);

      if (!result.success) {
        return {
          success: false,
          results,
          output: null
        };
      }

      previousOutput = result.output;
    }

    return {
      success: true,
      results,
      output: previousOutput
    };
  }

  /**
   * 列出所有可用 Skill
   */
  listAvailableSkills(): SkillMetadata[] {
    return this.skillRegistry.listSkills();
  }

  /**
   * 搜索 Skill
   */
  searchSkills(query: string): SkillMetadata[] {
    return this.skillRegistry.searchSkills(query);
  }

  /**
   * 获取 Skill 数量
   */
  getSkillCount(): number {
    return this.skillRegistry.getCount();
  }

  /**
   * 获取 Skill 详情
   */
  getSkillInfo(skillId: string): SkillMetadata | null {
    const skill = this.skillRegistry.getSkill(skillId);
    return skill?.metadata || null;
  }

  /**
   * 按分类获取 Skill
   */
  getSkillsByCategory(category: string): SkillMetadata[] {
    return this.skillRegistry.getSkillsByCategory(category);
  }

  /**
   * 按标签获取 Skill
   */
  getSkillsByTag(tag: string): SkillMetadata[] {
    return this.skillRegistry.getSkillsByTag(tag);
  }

  /**
   * 更新对话历史
   */
  updateConversationHistory(messages: Message[]): void {
    this.conversationHistory.splice(0, this.conversationHistory.length, ...messages);
  }
}

// 全局 Skill 执行器实例
export let globalSkillExecutor: SkillExecutor | null = null;

/**
 * 初始化全局 Skill 执行器
 */
export function initializeSkillExecutor(
  skillRegistry: SkillRegistry,
  toolRegistry: ToolRegistry,
  conversationHistory: Message[]
): SkillExecutor {
  globalSkillExecutor = new SkillExecutor(skillRegistry, toolRegistry, conversationHistory);
  return globalSkillExecutor;
}
