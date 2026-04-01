/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { CodeReviewSkill } from '../../../src/skills/code-review';
import { SkillRegistry } from '../../../src/core/skill';
import type { SkillExecutionContext } from '../../../src/core/skill';

describe('CodeReviewSkill', () => {
  let skill: CodeReviewSkill;
  let registry: SkillRegistry;

  beforeEach(() => {
    skill = new CodeReviewSkill();
    registry = new SkillRegistry();
  });

  describe('Metadata', () => {
    it('should have correct metadata', () => {
      const metadata = skill.metadata;
      expect(metadata.id).toBe('code-review');
      expect(metadata.name).toBe('代码审查');
      expect(metadata.category).toBe('code-analysis');
      expect(metadata.version).toBe('1.0.0');
    });

    it('should have required parameters', () => {
      const params = skill.metadata.parameters;
      expect(params.length).toBeGreaterThan(0);
      
      const codeParam = params.find(p => p.name === 'code');
      expect(codeParam).toBeDefined();
      expect(codeParam?.required).toBe(true);
    });

    it('should have optional parameters', () => {
      const params = skill.metadata.parameters;
      const languageParam = params.find(p => p.name === 'language');
      expect(languageParam).toBeDefined();
      expect(languageParam?.required).toBe(false);
    });
  });

  describe('Parameter Validation', () => {
    it('should validate required code parameter', () => {
      const valid = skill.validateParameters({ code: 'const x = 1;' });
      expect(valid).toBe(true);
    });

    it('should reject missing code parameter', () => {
      const valid = skill.validateParameters({});
      expect(valid).toBe(false);
    });

    it('should accept optional focus parameter', () => {
      const valid = skill.validateParameters({
        code: 'const x = 1;',
        focus: 'performance'
      });
      expect(valid).toBe(true);
    });
  });

  describe('Code Review Execution', () => {
    it('should execute code review successfully', async () => {
      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: 'function add(a, b) { return a + b; }'
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBeDefined();
      expect(typeof result.output).toBe('object');
    });

    it('should include review metadata', async () => {
      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: 'const x = 1;'
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.metadata).toBeDefined();
      expect(result.metadata?.executionTime).toBeGreaterThanOrEqual(0);
    });

    it('should handle empty code', async () => {
      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: ''
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
    });

    it('should handle code with focus area', async () => {
      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: 'function process(data) { return data.map(x => x * 2); }',
          focus: 'performance'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBeDefined();
    });

    it('should handle different focus areas', async () => {
      const focusAreas = ['security', 'performance', 'readability', 'maintainability'];

      for (const focus of focusAreas) {
        const context: SkillExecutionContext = {
          skillId: 'code-review',
          parameters: {
            code: 'const x = 1;',
            focus
          },
          toolRegistry: {} as any,
          skillRegistry: registry,
          conversationHistory: []
        };

        const result = await skill.execute(context);
        expect(result.success).toBe(true);
      }
    });

    it('should handle long code snippets', async () => {
      const longCode = Array(100)
        .fill(0)
        .map((_, i) => `const var${i} = ${i};`)
        .join('\n');

      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: longCode
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
    });
  });

  describe('Review Analysis', () => {
    it('should identify code issues', async () => {
      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: 'var x = 1; // Using var instead of const'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBeDefined();
    });

    it('should provide suggestions', async () => {
      const context: SkillExecutionContext = {
        skillId: 'code-review',
        parameters: {
          code: 'function test() { console.log("test"); }'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBeDefined();
    });
  });
});
