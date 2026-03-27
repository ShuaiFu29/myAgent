/**
 * 代码审查 Skill
 *
 * 使用 AI 对代码进行审查，提供改进建议
 */

import { Skill, type SkillMetadata, type SkillExecutionContext, type SkillResult } from '../core/skill.js';

export class CodeReviewSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'code-review',
    name: '代码审查',
    description: '使用 AI 对代码进行审查，提供改进建议',
    version: '1.0.0',
    author: 'my-claude-code',
    category: 'code-analysis',
    tags: ['code', 'review', 'quality', 'analysis'],
    parameters: [
      {
        name: 'code',
        type: 'string',
        description: '要审查的代码',
        required: true
      },
      {
        name: 'language',
        type: 'string',
        description: '编程语言',
        required: false,
        default: 'typescript',
        enum: ['typescript', 'javascript', 'python', 'java', 'go', 'rust', 'cpp', 'c']
      },
      {
        name: 'focusAreas',
        type: 'array',
        description: '关注领域（性能、安全、可读性、最佳实践等）',
        required: false
      }
    ]
  };

  async execute(context: SkillExecutionContext): Promise<SkillResult> {
    const startTime = Date.now();
    const { code, language = 'typescript' } = context.parameters;

    try {
      if (typeof code !== 'string') {
        return {
          success: false,
          output: '代码必须是字符串类型'
        };
      }

      // 基础代码审查逻辑
      const issues: string[] = [];
      const suggestions: string[] = [];
      let score = 100;

      // 检查代码长度
      if (code.length > 1000) {
        suggestions.push('代码过长（>1000 字符），建议拆分为多个函数');
        score -= 10;
      }

      // 检查注释
      const commentCount = (code.match(/\/\/|\/\*|\*\//g) || []).length;
      if (commentCount === 0 && code.length > 200) {
        suggestions.push('缺少注释，建议添加代码注释以提高可读性');
        score -= 15;
      }

      // 检查函数长度
      const functionMatches = code.match(/function\s+\w+|const\s+\w+\s*=\s*\(|async\s+\w+/g) || [];
      if (functionMatches.length > 0) {
        const avgFunctionLength = code.length / functionMatches.length;
        if (avgFunctionLength > 500) {
          suggestions.push('函数过长，建议拆分为更小的函数');
          score -= 10;
        }
      }

      // 检查错误处理
      if (code.includes('try') && code.includes('catch')) {
        suggestions.push('✓ 代码包含错误处理');
      } else if (code.includes('async') || code.includes('Promise')) {
        issues.push('异步代码缺少错误处理');
        score -= 20;
      }

      // 检查类型安全（TypeScript）
      if (language === 'typescript') {
        if (!code.includes(':') && !code.includes('as')) {
          suggestions.push('建议添加类型注解以提高类型安全性');
          score -= 10;
        }
      }

      // 检查代码风格
      if (code.includes('var ')) {
        issues.push('使用了 var，建议改为 const 或 let');
        score -= 5;
      }

      // 确保分数在 0-100 之间
      score = Math.max(0, Math.min(100, score));

      return {
        success: true,
        output: {
          language,
          codeLength: code.length,
          score,
          issues,
          suggestions,
          summary: `代码质量评分: ${score}/100。${issues.length > 0 ? `发现 ${issues.length} 个问题。` : ''}${suggestions.length > 0 ? `有 ${suggestions.length} 个改进建议。` : ''}`
        },
        metadata: {
          executionTime: Date.now() - startTime,
          toolsCalled: [],
          skillsCalled: []
        }
      };
    } catch (error) {
      return {
        success: false,
        output: `代码审查失败: ${(error as Error).message}`
      };
    }
  }
}
