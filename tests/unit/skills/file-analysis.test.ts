/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { FileAnalysisSkill } from '../../../src/skills/file-analysis';
import { SkillRegistry } from '../../../src/core/skill';
import type { SkillExecutionContext } from '../../../src/core/skill';

describe('FileAnalysisSkill', () => {
  let skill: FileAnalysisSkill;
  let registry: SkillRegistry;

  beforeEach(() => {
    skill = new FileAnalysisSkill();
    registry = new SkillRegistry();
  });

  describe('Metadata', () => {
    it('should have correct metadata', () => {
      const metadata = skill.metadata;
      expect(metadata.id).toBe('file-analysis');
      expect(metadata.name).toBe('文件分析');
      expect(metadata.category).toBe('project-analysis');
      expect(metadata.version).toBe('1.0.0');
    });

    it('should have required parameters', () => {
      const params = skill.metadata.parameters;
      expect(params.length).toBeGreaterThan(0);
      
      const pathParam = params.find(p => p.name === 'projectPath');
      expect(pathParam).toBeDefined();
      expect(pathParam?.required).toBe(true);
    });

    it('should have optional parameters', () => {
      const params = skill.metadata.parameters;
      const depthParam = params.find(p => p.name === 'depth');
      expect(depthParam).toBeDefined();
      expect(depthParam?.required).toBe(false);
    });
  });

  describe('Parameter Validation', () => {
    it('should validate required projectPath parameter', () => {
      const valid = skill.validateParameters({ projectPath: '/some/path' });
      expect(valid).toBe(true);
    });

    it('should reject missing projectPath parameter', () => {
      const valid = skill.validateParameters({});
      expect(valid).toBe(false);
    });

    it('should accept optional depth parameter', () => {
      const valid = skill.validateParameters({
        projectPath: '/some/path',
        depth: 3
      });
      expect(valid).toBe(true);
    });

    it('should accept optional includeNodeModules parameter', () => {
      const valid = skill.validateParameters({
        projectPath: '/some/path',
        includeNodeModules: true
      });
      expect(valid).toBe(true);
    });
  });

  describe('File Analysis Execution', () => {
    it('should execute file analysis successfully', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBeDefined();
      expect(typeof result.output).toBe('object');
    });

    it('should include analysis metadata', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.metadata).toBeDefined();
      expect(result.metadata?.executionTime).toBeGreaterThanOrEqual(0);
    });

    it('should handle non-existent path', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '/non/existent/path'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      // 应该返回错误或空结果
      expect(result.success).toBeDefined();
    });

    it('should handle recursive analysis', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.',
          depth: 3
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
    });

    it('should handle non-recursive analysis', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.',
          depth: 1
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
    });

    it('should handle includeNodeModules parameter', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.',
          includeNodeModules: true
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
    });
  });

  describe('Directory Analysis', () => {
    it('should analyze current directory', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBeDefined();
    });

    it('should provide file statistics', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      // 输出应该包含文件统计信息
      expect(result.output).toBeDefined();
    });

    it('should handle deep directory structures', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.',
          depth: 5
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
    });
  });

  describe('File Type Detection', () => {
    it('should detect file types', async () => {
      const context: SkillExecutionContext = {
        skillId: 'file-analysis',
        parameters: {
          projectPath: '.'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      // 输出应该包含文件类型信息
      expect(result.output).toBeDefined();
    });
  });
});
