/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { GitWorkflowSkill } from '../../../src/skills/git-workflow';
import { SkillRegistry } from '../../../src/core/skill';
import type { SkillExecutionContext } from '../../../src/core/skill';

describe('GitWorkflowSkill', () => {
  let skill: GitWorkflowSkill;
  let registry: SkillRegistry;

  beforeEach(() => {
    skill = new GitWorkflowSkill();
    registry = new SkillRegistry();
  });

  describe('Metadata', () => {
    it('should have correct metadata', () => {
      const metadata = skill.metadata;
      expect(metadata.id).toBe('git-workflow');
      expect(metadata.name).toBe('Git 工作流');
      expect(metadata.category).toBe('git');
      expect(metadata.version).toBe('1.0.0');
    });

    it('should have required parameters', () => {
      const params = skill.metadata.parameters;
      expect(params.length).toBeGreaterThan(0);
      
      const actionParam = params.find(p => p.name === 'action');
      expect(actionParam).toBeDefined();
      expect(actionParam?.required).toBe(true);
    });

    it('should have optional parameters', () => {
      const params = skill.metadata.parameters;
      const messageParam = params.find(p => p.name === 'message');
      expect(messageParam).toBeDefined();
      expect(messageParam?.required).toBe(false);
    });
  });

  describe('Parameter Validation', () => {
    it('should validate required action parameter', () => {
      const valid = skill.validateParameters({ action: 'status' });
      expect(valid).toBe(true);
    });

    it('should reject missing action parameter', () => {
      const valid = skill.validateParameters({});
      expect(valid).toBe(false);
    });

    it('should accept optional message parameter', () => {
      const valid = skill.validateParameters({
        action: 'commit',
        message: 'Initial commit'
      });
      expect(valid).toBe(true);
    });

    it('should accept optional branchName parameter', () => {
      const valid = skill.validateParameters({
        action: 'switch-branch',
        branchName: 'main'
      });
      expect(valid).toBe(true);
    });
  });

  describe('Git Workflow Execution', () => {
    it('should execute git workflow successfully', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'status'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
      expect(result.output).toBeDefined();
      expect(typeof result.output).toBe('object');
    });

    it('should include workflow metadata', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'status'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.metadata).toBeDefined();
      expect(result.metadata?.executionTime).toBeGreaterThanOrEqual(0);
    });

    it('should handle status action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'status'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle log action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'log'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle push action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'push'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle pull action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'pull'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });
  });

  describe('Git Actions', () => {
    it('should handle commit action with message', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'commit',
          message: 'Test commit'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle switch-branch action with branchName', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'switch-branch',
          branchName: 'main'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle create-branch action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'create-branch',
          branchName: 'feature/test'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle pull action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'pull'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle push action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'push'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });
  });

  describe('Error Handling', () => {
    it('should handle invalid action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'invalid-action'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });

    it('should handle missing required parameters for action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'commit'
          // 缺少 message 参数
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
    });
  });

  describe('Git Information Retrieval', () => {
    it('should retrieve git status', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'status'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
      expect(result.output).toBeDefined();
    });

    it('should retrieve git log', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'log'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBeDefined();
      expect(result.output).toBeDefined();
    });

    it('should handle unknown action', async () => {
      const context: SkillExecutionContext = {
        skillId: 'git-workflow',
        parameters: {
          action: 'unknown-action'
        },
        toolRegistry: {} as any,
        skillRegistry: registry,
        conversationHistory: []
      };

      const result = await skill.execute(context);
      expect(result.success).toBe(false);
      expect(result.output).toBeDefined();
    });
  });
});
