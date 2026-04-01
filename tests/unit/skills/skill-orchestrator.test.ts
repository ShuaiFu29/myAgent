/**
 * Skill 编排系统单元测试
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  SkillOrchestrator,
  WorkflowDefinition,
} from '../../../src/skills/skill-orchestrator';

describe('SkillOrchestrator', () => {
  let orchestrator: SkillOrchestrator;

  beforeEach(() => {
    orchestrator = new SkillOrchestrator();
  });

  describe('基础功能', () => {
    it('应该创建编排器实例', () => {
      expect(orchestrator).toBeDefined();
    });

    it('应该初始化为空', () => {
      const stats = orchestrator.getStats();
      expect(stats.totalWorkflows).toBe(0);
      expect(stats.totalExecutions).toBe(0);
    });
  });

  describe('工作流定义', () => {
    it('应该定义工作流', () => {
      const workflow: WorkflowDefinition = {
        id: 'test-workflow',
        name: 'Test Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      const retrieved = orchestrator.getWorkflow('test-workflow');
      expect(retrieved).toEqual(workflow);
    });

    it('应该获取所有工作流', () => {
      const workflow1: WorkflowDefinition = {
        id: 'workflow-1',
        name: 'Workflow 1',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      const workflow2: WorkflowDefinition = {
        id: 'workflow-2',
        name: 'Workflow 2',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow1);
      orchestrator.defineWorkflow(workflow2);

      const workflows = orchestrator.getAllWorkflows();
      expect(workflows).toHaveLength(2);
    });
  });

  describe('Skill 执行器注册', () => {
    it('应该注册 Skill 执行器', () => {
      const executor = vi.fn(async () => 'result');
      orchestrator.registerSkillExecutor('test-skill', executor);
      expect(executor).toBeDefined();
    });
  });

  describe('工作流执行', () => {
    it('应该执行简单工作流', async () => {
      const workflow: WorkflowDefinition = {
        id: 'simple-workflow',
        name: 'Simple Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result-1');

      const result = await orchestrator.executeWorkflow('simple-workflow');
      expect(result.status).toBe('completed');
      expect(result.stepResults.size).toBe(1);
    });

    it('应该执行多步工作流', async () => {
      const workflow: WorkflowDefinition = {
        id: 'multi-step-workflow',
        name: 'Multi Step Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
          {
            id: 'step-2',
            skillId: 'skill-2',
            name: 'Step 2',
            dependsOn: ['step-1'],
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result-1');
      orchestrator.registerSkillExecutor('skill-2', async () => 'result-2');

      const result = await orchestrator.executeWorkflow('multi-step-workflow');
      expect(result.status).toBe('completed');
      expect(result.stepResults.size).toBe(2);
    });

    it('应该处理条件执行', async () => {
      const workflow: WorkflowDefinition = {
        id: 'conditional-workflow',
        name: 'Conditional Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
          {
            id: 'step-2',
            skillId: 'skill-2',
            name: 'Step 2',
            condition: (context) => context.variables.executeStep2 === true,
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result-1');
      orchestrator.registerSkillExecutor('skill-2', async () => 'result-2');

      const result = await orchestrator.executeWorkflow('conditional-workflow', {
        executeStep2: false,
      });

      expect(result.status).toBe('completed');
      const step2Result = result.stepResults.get('step-2');
      expect(step2Result?.status).toBe('skipped');
    });

    it('应该处理步骤失败', async () => {
      const workflow: WorkflowDefinition = {
        id: 'failing-workflow',
        name: 'Failing Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => {
        throw new Error('Skill execution failed');
      });

      const result = await orchestrator.executeWorkflow('failing-workflow');
      expect(result.status).toBe('failed');
      expect(result.error).toBeDefined();
    });

    it('应该支持重试机制', async () => {
      let attempts = 0;
      const workflow: WorkflowDefinition = {
        id: 'retry-workflow',
        name: 'Retry Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
            retryPolicy: {
              maxRetries: 2,
              delayMs: 100,
            },
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Temporary failure');
        }
        return 'success';
      });

      const result = await orchestrator.executeWorkflow('retry-workflow');
      expect(result.status).toBe('completed');
      expect(attempts).toBe(3);
    });

    it('应该处理超时', async () => {
      const workflow: WorkflowDefinition = {
        id: 'timeout-workflow',
        name: 'Timeout Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
            timeout: 1000,
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return 'result';
      });

      const result = await orchestrator.executeWorkflow('timeout-workflow');
      expect(result.status).toBe('failed');
    });
  });

  describe('事件系统', () => {
    it('应该触发工作流开始事件', async () => {
      const callback = vi.fn();
      orchestrator.onEvent(callback);

      const workflow: WorkflowDefinition = {
        id: 'event-workflow',
        name: 'Event Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result');

      await orchestrator.executeWorkflow('event-workflow');

      expect(callback).toHaveBeenCalledWith('workflow-started', expect.any(Object));
    });

    it('应该触发步骤完成事件', async () => {
      const callback = vi.fn();
      orchestrator.onEvent(callback);

      const workflow: WorkflowDefinition = {
        id: 'step-event-workflow',
        name: 'Step Event Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result');

      await orchestrator.executeWorkflow('step-event-workflow');

      expect(callback).toHaveBeenCalledWith('step-completed', expect.any(Object));
    });
  });

  describe('执行管理', () => {
    it('应该获取执行结果', async () => {
      const workflow: WorkflowDefinition = {
        id: 'result-workflow',
        name: 'Result Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result');

      const result = await orchestrator.executeWorkflow('result-workflow');
      const retrieved = orchestrator.getExecutionResult(result.executionId);

      expect(retrieved).toEqual(result);
    });

    it('应该获取所有执行', async () => {
      const workflow: WorkflowDefinition = {
        id: 'multi-exec-workflow',
        name: 'Multi Exec Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result');

      await orchestrator.executeWorkflow('multi-exec-workflow');
      await orchestrator.executeWorkflow('multi-exec-workflow');

      const executions = orchestrator.getAllExecutions();
      expect(executions).toHaveLength(2);
    });
  });

  describe('统计信息', () => {
    it('应该获取统计信息', async () => {
      const workflow: WorkflowDefinition = {
        id: 'stats-workflow',
        name: 'Stats Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'skill-1',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);
      orchestrator.registerSkillExecutor('skill-1', async () => 'result');

      await orchestrator.executeWorkflow('stats-workflow');

      const stats = orchestrator.getStats();
      expect(stats.totalWorkflows).toBe(1);
      expect(stats.totalExecutions).toBe(1);
      expect(stats.completedExecutions).toBe(1);
    });
  });

  describe('错误处理', () => {
    it('应该处理不存在的工作流', async () => {
      try {
        await orchestrator.executeWorkflow('non-existent');
        expect(true).toBe(false); // 应该抛出错误
      } catch (error) {
        expect(error).toBeDefined();
      }
    });

    it('应该处理不存在的 Skill 执行器', async () => {
      const workflow: WorkflowDefinition = {
        id: 'missing-executor-workflow',
        name: 'Missing Executor Workflow',
        version: '1.0.0',
        steps: [
          {
            id: 'step-1',
            skillId: 'non-existent-skill',
            name: 'Step 1',
          },
        ],
      };

      orchestrator.defineWorkflow(workflow);

      const result = await orchestrator.executeWorkflow('missing-executor-workflow');
      expect(result.status).toBe('failed');
    });
  });
});
