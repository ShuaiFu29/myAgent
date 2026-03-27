/**
 * Skill 系统 - 高级功能模块
 *
 * Skill 是一个高级功能模块，可以：
 * - 组合多个工具完成复杂任务
 * - 封装特定领域的知识
 * - 支持参数化和可配置
 * - 可以被其他 Skill 调用
 */

import type { Message } from './types.js';
import type { ToolRegistry } from '../tools/registry.js';

export interface SkillParameter {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description: string;
  required: boolean;
  default?: unknown;
  enum?: unknown[];
}

export interface SkillMetadata {
  id: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  category?: string;
  tags?: string[];
  parameters: SkillParameter[];
  requiredTools?: string[];
  requiredSkills?: string[];
}

export interface SkillExecutionContext {
  skillId: string;
  parameters: Record<string, unknown>;
  toolRegistry: ToolRegistry;
  skillRegistry: SkillRegistry;
  conversationHistory: Message[];
}

export interface SkillResult {
  success: boolean;
  output: unknown;
  error?: string;
  metadata?: {
    executionTime: number;
    toolsCalled: string[];
    skillsCalled: string[];
  };
}

/**
 * Skill 基类
 *
 * 所有 Skill 都应该继承此类并实现 execute 方法
 */
export abstract class Skill {
  abstract metadata: SkillMetadata;

  /**
   * 执行 Skill
   */
  abstract execute(context: SkillExecutionContext): Promise<SkillResult>;

  /**
   * 验证参数
   */
  validateParameters(params: Record<string, unknown>): boolean {
    for (const param of this.metadata.parameters) {
      if (param.required && !(param.name in params)) {
        return false;
      }
    }
    return true;
  }

  /**
   * 获取参数错误信息
   */
  getParameterErrors(params: Record<string, unknown>): string[] {
    const errors: string[] = [];
    for (const param of this.metadata.parameters) {
      if (param.required && !(param.name in params)) {
        errors.push(`缺少必需参数: ${param.name}`);
      }
    }
    return errors;
  }
}

/**
 * Skill 注册表
 *
 * 管理所有已注册的 Skill
 */
export class SkillRegistry {
  private skills: Map<string, Skill> = new Map();

  /**
   * 注册 Skill
   */
  register(skill: Skill): void {
    this.skills.set(skill.metadata.id, skill);
  }

  /**
   * 获取 Skill
   */
  getSkill(id: string): Skill | null {
    return this.skills.get(id) || null;
  }

  /**
   * 列出所有 Skill 的元数据
   */
  listSkills(): SkillMetadata[] {
    return Array.from(this.skills.values()).map(s => s.metadata);
  }

  /**
   * 搜索 Skill
   */
  searchSkills(query: string): SkillMetadata[] {
    const lowerQuery = query.toLowerCase();
    return Array.from(this.skills.values())
      .filter(s => 
        s.metadata.name.toLowerCase().includes(lowerQuery) ||
        s.metadata.description.toLowerCase().includes(lowerQuery) ||
        s.metadata.tags?.some(t => t.toLowerCase().includes(lowerQuery))
      )
      .map(s => s.metadata);
  }

  /**
   * 获取 Skill 数量
   */
  getCount(): number {
    return this.skills.size;
  }

  /**
   * 获取所有 Skill 实例
   */
  getAllSkills(): Skill[] {
    return Array.from(this.skills.values());
  }

  /**
   * 按分类获取 Skill
   */
  getSkillsByCategory(category: string): SkillMetadata[] {
    return Array.from(this.skills.values())
      .filter(s => s.metadata.category === category)
      .map(s => s.metadata);
  }

  /**
   * 按标签获取 Skill
   */
  getSkillsByTag(tag: string): SkillMetadata[] {
    return Array.from(this.skills.values())
      .filter(s => s.metadata.tags?.includes(tag))
      .map(s => s.metadata);
  }

  /**
   * 注销 Skill
   */
  unregister(id: string): boolean {
    return this.skills.delete(id);
  }

  /**
   * 清空所有 Skill
   */
  clear(): void {
    this.skills.clear();
  }
}

// 全局 Skill 注册表
export const globalSkillRegistry = new SkillRegistry();
