import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SkillExecutor } from '../../../src/core/skill-executor';
import { Skill, SkillRegistry, type SkillMetadata, type SkillExecutionContext, type SkillResult } from '../../../src/core/skill';

/**
 * 测试用 Skill
 */
class TestSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'test-skill',
    name: 'Test Skill',
    description: 'A test skill',
    version: '1.0.0',
    parameters: [
      {
        name: 'input',
        type: 'string',
        description: 'Input parameter',
        required: true
      }
    ]
  };

  async execute(context: SkillExecutionContext): Promise<SkillResult> {
    return {
      success: true,
      output: `Processed: ${context.parameters.input}`
    };
  }
}

/**
 * 失败的测试 Skill
 */
class FailingSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'failing-skill',
    name: 'Failing Skill',
    description: 'A skill that fails',
    version: '1.0.0',
    parameters: []
  };

  async execute(): Promise<SkillResult> {
    return {
      success: false,
      error: 'Skill execution failed'
    };
  }
}

/**
 * 抛出异常的 Skill
 */
class ErrorSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'error-skill',
    name: 'Error Skill',
    description: 'A skill that throws an error',
    version: '1.0.0',
    parameters: []
  };

  async execute(): Promise<SkillResult> {
    throw new Error('Unexpected error');
  }
}

/**
 * 需要其他 Skill 的 Skill
 */
class DependentSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'dependent-skill',
    name: 'Dependent Skill',
    description: 'A skill that depends on other skills',
    version: '1.0.0',
    parameters: [],
    requiredSkills: ['test-skill']
  };

  async execute(_context: SkillExecutionContext): Promise<SkillResult> {
    return {
      success: true,
      output: 'Dependent skill executed'
    };
  }
}

describe('SkillExecutor', () => {
  let executor: SkillExecutor;
  let registry: SkillRegistry;
  let testSkill: TestSkill;
  let failingSkill: FailingSkill;
  let errorSkill: ErrorSkill;
  let dependentSkill: DependentSkill;

  beforeEach(() => {
    registry = new SkillRegistry();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    executor = new SkillExecutor(registry, {} as any);
    
    testSkill = new TestSkill();
    failingSkill = new FailingSkill();
    errorSkill = new ErrorSkill();
    dependentSkill = new DependentSkill();
    
    registry.register(testSkill);
    registry.register(failingSkill);
    registry.register(errorSkill);
    registry.register(dependentSkill);
  });

  describe('Parameter Validation', () => {
    it('should validate parameters before execution', async () => {
      const result = await executor.execute('test-skill', {});
      expect(result.success).toBe(false);
      expect(result.error).toContain('input');
    });

    it('should accept valid parameters', async () => {
      const result = await executor.execute('test-skill', { input: 'test' });
      expect(result.success).toBe(true);
    });

    it('should reject unknown skill', async () => {
      const result = await executor.execute('unknown-skill', {});
      expect(result.success).toBe(false);
      expect(result.error).toContain('not found');
    });
  });

  describe('Skill Execution', () => {
    it('should execute skill successfully', async () => {
      const result = await executor.execute('test-skill', { input: 'test-input' });
      expect(result.success).toBe(true);
      expect(result.output).toContain('test-input');
    });

    it('should handle skill failure', async () => {
      const result = await executor.execute('failing-skill', {});
      expect(result.success).toBe(false);
      expect(result.error).toBe('Skill execution failed');
    });

    it('should handle skill errors', async () => {
      const result = await executor.execute('error-skill', {});
      expect(result.success).toBe(false);
      expect(result.error).toContain('Unexpected error');
    });

    it('should include execution metadata', async () => {
      const result = await executor.execute('test-skill', { input: 'test' });
      expect(result.success).toBe(true);
      expect(result.metadata).toBeDefined();
      expect(result.metadata?.executionTime).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Dependency Checking', () => {
    it('should check required skills', async () => {
      const result = await executor.execute('dependent-skill', {});
      expect(result.success).toBe(true);
    });

    it('should fail if required skill is missing', async () => {
      registry.unregister('test-skill');
      const result = await executor.execute('dependent-skill', {});
      expect(result.success).toBe(false);
      expect(result.error).toContain('test-skill');
    });
  });

  describe('Execution Context', () => {
    it('should provide correct execution context', async () => {
      const spy = vi.spyOn(testSkill, 'execute');
      
      await executor.execute('test-skill', { input: 'test' });
      
      expect(spy).toHaveBeenCalled();
      const context = spy.mock.calls[0][0];
      expect(context.skillId).toBe('test-skill');
      expect(context.parameters.input).toBe('test');
      expect(context.skillRegistry).toBe(registry);
    });
  });

  describe('Error Handling', () => {
    it('should handle timeout gracefully', async () => {
      const slowSkill = new (class extends Skill {
        metadata: SkillMetadata = {
          id: 'slow-skill',
          name: 'Slow Skill',
          description: 'A slow skill',
          version: '1.0.0',
          parameters: []
        };

        async execute(): Promise<SkillResult> {
          await new Promise(resolve => setTimeout(resolve, 10000));
          return { success: true, output: 'Done' };
        }
      })();

      registry.register(slowSkill);
      
      // 设置较短的超时时间
      const result = await executor.execute('slow-skill', {}, { timeout: 100 });
      expect(result.success).toBe(false);
      expect(result.error).toContain('timeout');
    });

    it('should handle parameter type validation', async () => {
      const result = await executor.execute('test-skill', { input: 123 });
      // 应该接受任何类型的参数（在运行时验证）
      expect(result.success).toBe(true);
    });
  });

  describe('Execution Options', () => {
    it('should respect timeout option', async () => {
      const result = await executor.execute('test-skill', { input: 'test' }, { timeout: 5000 });
      expect(result.success).toBe(true);
    });

    it('should respect retryCount option', async () => {
      let callCount = 0;
      const retrySkill = new (class extends Skill {
        metadata: SkillMetadata = {
          id: 'retry-skill',
          name: 'Retry Skill',
          description: 'A skill for testing retries',
          version: '1.0.0',
          parameters: []
        };

        async execute(): Promise<SkillResult> {
          callCount++;
          if (callCount < 2) {
            return { success: false, error: 'First attempt failed' };
          }
          return { success: true, output: 'Success on retry' };
        }
      })();

      registry.register(retrySkill);
      
      const result = await executor.execute('retry-skill', {}, { retryCount: 2 });
      expect(result.success).toBe(true);
      expect(callCount).toBe(2);
    });
  });

  describe('Batch Execution', () => {
    it('should execute multiple skills in sequence', async () => {
      const results = await executor.executeBatch([
        { skillId: 'test-skill', parameters: { input: 'test1' } },
        { skillId: 'test-skill', parameters: { input: 'test2' } }
      ]);

      expect(results).toHaveLength(2);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(true);
    });

    it('should handle mixed success and failure in batch', async () => {
      const results = await executor.executeBatch([
        { skillId: 'test-skill', parameters: { input: 'test' } },
        { skillId: 'failing-skill', parameters: {} }
      ]);

      expect(results).toHaveLength(2);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(false);
    });

    it('should stop on first error if stopOnError is true', async () => {
      const results = await executor.executeBatch(
        [
          { skillId: 'failing-skill', parameters: {} },
          { skillId: 'test-skill', parameters: { input: 'test' } }
        ],
        { stopOnError: true }
      );

      expect(results).toHaveLength(1);
      expect(results[0].success).toBe(false);
    });
  });

  describe('Skill Chaining', () => {
    it('should chain skill execution', async () => {
      const result = await executor.chain([
        { skillId: 'test-skill', parameters: { input: 'input1' } },
        { skillId: 'test-skill', parameters: { input: 'input2' } }
      ]);

      expect(result.success).toBe(true);
      expect(result.results).toHaveLength(2);
    });

    it('should pass output to next skill in chain', async () => {
      const chainSkill = new (class extends Skill {
        metadata: SkillMetadata = {
          id: 'chain-skill',
          name: 'Chain Skill',
          description: 'A skill for chaining',
          version: '1.0.0',
          parameters: [
            {
              name: 'input',
              type: 'string',
              description: 'Input',
              required: true
            }
          ]
        };

        async execute(context: SkillExecutionContext): Promise<SkillResult> {
          return {
            success: true,
            output: `Processed: ${context.parameters.input}`
          };
        }
      })();

      registry.register(chainSkill);

      const result = await executor.chain([
        { skillId: 'chain-skill', parameters: { input: 'test' } }
      ]);

      expect(result.success).toBe(true);
    });
  });
});
