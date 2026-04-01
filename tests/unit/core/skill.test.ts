import { describe, it, expect, beforeEach } from 'vitest';
import { Skill, SkillRegistry, type SkillMetadata, type SkillExecutionContext, type SkillResult } from '../../../src/core/skill';

/**
 * 测试用 Skill
 */
class TestSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'test-skill',
    name: 'Test Skill',
    description: 'A test skill for testing',
    version: '1.0.0',
    category: 'test',
    tags: ['test', 'example'],
    parameters: [
      {
        name: 'input',
        type: 'string',
        description: 'Input parameter',
        required: true
      },
      {
        name: 'optional',
        type: 'string',
        description: 'Optional parameter',
        required: false,
        default: 'default-value'
      }
    ]
  };

  async execute(context: SkillExecutionContext): Promise<SkillResult> {
    return {
      success: true,
      output: `Processed: ${context.parameters.input}`,
      metadata: {
        executionTime: 100,
        toolsCalled: [],
        skillsCalled: []
      }
    };
  }
}

/**
 * 另一个测试 Skill
 */
class AnotherTestSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'another-skill',
    name: 'Another Test Skill',
    description: 'Another test skill',
    version: '1.0.0',
    category: 'analysis',
    tags: ['test', 'analysis'],
    parameters: []
  };

  async execute(_context: SkillExecutionContext): Promise<SkillResult> {
    return {
      success: true,
      output: 'Another skill executed'
    };
  }
}

describe('Skill System', () => {
  let registry: SkillRegistry;
  let testSkill: TestSkill;
  let anotherSkill: AnotherTestSkill;

  beforeEach(() => {
    registry = new SkillRegistry();
    testSkill = new TestSkill();
    anotherSkill = new AnotherTestSkill();
  });

  describe('SkillRegistry', () => {
    it('should register a skill', () => {
      registry.register(testSkill);
      expect(registry.getSkill('test-skill')).toBe(testSkill);
    });

    it('should return null for non-existent skill', () => {
      expect(registry.getSkill('non-existent')).toBeNull();
    });

    it('should list all skills', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const skills = registry.listSkills();
      expect(skills).toHaveLength(2);
      expect(skills[0].id).toBe('test-skill');
      expect(skills[1].id).toBe('another-skill');
    });

    it('should search skills by name', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const results = registry.searchSkills('test');
      expect(results).toHaveLength(2);
    });

    it('should search skills by description', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const results = registry.searchSkills('analysis');
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('another-skill');
    });

    it('should search skills by tags', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const results = registry.searchSkills('example');
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('test-skill');
    });

    it('should return empty array for no matches', () => {
      registry.register(testSkill);
      
      const results = registry.searchSkills('nonexistent');
      expect(results).toHaveLength(0);
    });

    it('should get skill count', () => {
      expect(registry.getCount()).toBe(0);
      
      registry.register(testSkill);
      expect(registry.getCount()).toBe(1);
      
      registry.register(anotherSkill);
      expect(registry.getCount()).toBe(2);
    });

    it('should get all skill instances', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const skills = registry.getAllSkills();
      expect(skills).toHaveLength(2);
      expect(skills[0]).toBe(testSkill);
      expect(skills[1]).toBe(anotherSkill);
    });

    it('should get skills by category', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const testSkills = registry.getSkillsByCategory('test');
      expect(testSkills).toHaveLength(1);
      expect(testSkills[0].id).toBe('test-skill');
      
      const analysisSkills = registry.getSkillsByCategory('analysis');
      expect(analysisSkills).toHaveLength(1);
      expect(analysisSkills[0].id).toBe('another-skill');
    });

    it('should get skills by tag', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      
      const testSkills = registry.getSkillsByTag('test');
      expect(testSkills).toHaveLength(2);
      
      const exampleSkills = registry.getSkillsByTag('example');
      expect(exampleSkills).toHaveLength(1);
      expect(exampleSkills[0].id).toBe('test-skill');
    });

    it('should unregister a skill', () => {
      registry.register(testSkill);
      expect(registry.getCount()).toBe(1);
      
      const unregistered = registry.unregister('test-skill');
      expect(unregistered).toBe(true);
      expect(registry.getCount()).toBe(0);
      expect(registry.getSkill('test-skill')).toBeNull();
    });

    it('should return false when unregistering non-existent skill', () => {
      const unregistered = registry.unregister('non-existent');
      expect(unregistered).toBe(false);
    });

    it('should clear all skills', () => {
      registry.register(testSkill);
      registry.register(anotherSkill);
      expect(registry.getCount()).toBe(2);
      
      registry.clear();
      expect(registry.getCount()).toBe(0);
      expect(registry.listSkills()).toHaveLength(0);
    });
  });

  describe('Skill Validation', () => {
    it('should validate parameters with all required fields', () => {
      const valid = testSkill.validateParameters({ input: 'test' });
      expect(valid).toBe(true);
    });

    it('should validate parameters with optional fields', () => {
      const valid = testSkill.validateParameters({ 
        input: 'test',
        optional: 'value'
      });
      expect(valid).toBe(true);
    });

    it('should reject missing required parameters', () => {
      const valid = testSkill.validateParameters({});
      expect(valid).toBe(false);
    });

    it('should reject missing required parameters even with optional ones', () => {
      const valid = testSkill.validateParameters({ optional: 'value' });
      expect(valid).toBe(false);
    });

    it('should get parameter errors', () => {
      const errors = testSkill.getParameterErrors({});
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('input');
    });

    it('should return empty errors for valid parameters', () => {
      const errors = testSkill.getParameterErrors({ input: 'test' });
      expect(errors).toHaveLength(0);
    });
  });

  describe('Skill Execution', () => {
    it('should execute skill successfully', async () => {
      const context: SkillExecutionContext = {
        skillId: 'test-skill',
        parameters: { input: 'test-input' },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await testSkill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toContain('test-input');
      expect(result.metadata?.executionTime).toBe(100);
    });

    it('should execute skill with no parameters', async () => {
      const context: SkillExecutionContext = {
        skillId: 'another-skill',
        parameters: {},
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await anotherSkill.execute(context);
      expect(result.success).toBe(true);
      expect(result.output).toBe('Another skill executed');
    });
  });

  describe('Skill Metadata', () => {
    it('should have correct metadata', () => {
      const metadata = testSkill.metadata;
      expect(metadata.id).toBe('test-skill');
      expect(metadata.name).toBe('Test Skill');
      expect(metadata.version).toBe('1.0.0');
      expect(metadata.category).toBe('test');
      expect(metadata.tags).toContain('test');
      expect(metadata.parameters).toHaveLength(2);
    });

    it('should have correct parameter definitions', () => {
      const params = testSkill.metadata.parameters;
      
      const inputParam = params.find(p => p.name === 'input');
      expect(inputParam?.required).toBe(true);
      expect(inputParam?.type).toBe('string');
      
      const optionalParam = params.find(p => p.name === 'optional');
      expect(optionalParam?.required).toBe(false);
      expect(optionalParam?.default).toBe('default-value');
    });
  });
});
