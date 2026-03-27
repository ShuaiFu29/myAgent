/**
 * Skill 组合编排系统
 * 支持 Skill 工作流定义、条件执行、并行执行和错误处理
 */

import { EventEmitter } from 'events';

/**
 * 工作流步骤接口
 */
export interface WorkflowStep {
  id: string;
  skillId: string;
  name: string;
  description?: string;
  inputs?: Record<string, any>;
  condition?: (context: WorkflowContext) => boolean;
  retryPolicy?: {
    maxRetries: number;
    delayMs: number;
    backoffMultiplier?: number;
  };
  timeout?: number;
  parallel?: boolean;
  dependsOn?: string[]; // 依赖的步骤 ID
}

/**
 * 工作流定义接口
 */
export interface WorkflowDefinition {
  id: string;
  name: string;
  description?: string;
  version: string;
  steps: WorkflowStep[];
  variables?: Record<string, any>;
  timeout?: number;
  maxConcurrency?: number;
}

/**
 * 工作流执行上下文
 */
export interface WorkflowContext {
  workflowId: string;
  executionId: string;
  variables: Record<string, any>;
  stepResults: Map<string, any>;
  startTime: Date;
  currentStep?: string;
  error?: Error;
}

/**
 * 步骤执行结果
 */
export interface StepExecutionResult {
  stepId: string;
  skillId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  result?: any;
  error?: Error;
  startTime: Date;
  endTime?: Date;
  duration?: number;
  retries: number;
}

/**
 * 工作流执行结果
 */
export interface WorkflowExecutionResult {
  workflowId: string;
  executionId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  startTime: Date;
  endTime?: Date;
  duration?: number;
  stepResults: Map<string, StepExecutionResult>;
  error?: Error;
  variables: Record<string, any>;
}

/**
 * 编排事件类型
 */
export type OrchestratorEventType =
  | 'workflow-started'
  | 'workflow-completed'
  | 'workflow-failed'
  | 'workflow-cancelled'
  | 'step-started'
  | 'step-completed'
  | 'step-failed'
  | 'step-skipped'
  | 'step-retrying';

/**
 * 编排事件回调
 */
export type OrchestratorEventCallback = (event: OrchestratorEventType, data: any) => void;

/**
 * Skill 执行函数类型
 */
export type SkillExecutor = (inputs: Record<string, any>, context: WorkflowContext) => Promise<any>;

/**
 * Skill 组合编排类
 */
export class SkillOrchestrator extends EventEmitter {
  private workflows: Map<string, WorkflowDefinition> = new Map();
  private executions: Map<string, WorkflowExecutionResult> = new Map();
  private skillExecutors: Map<string, SkillExecutor> = new Map();
  private eventCallbacks: OrchestratorEventCallback[] = [];
  private runningExecutions: Set<string> = new Set();

  constructor() {
    super();
  }

  /**
   * 注册 Skill 执行器
   */
  public registerSkillExecutor(skillId: string, executor: SkillExecutor): void {
    this.skillExecutors.set(skillId, executor);
  }

  /**
   * 注册事件回调
   */
  public on(callback: OrchestratorEventCallback): void {
    this.eventCallbacks.push(callback);
  }

  /**
   * 移除事件回调
   */
  public off(callback: OrchestratorEventCallback): void {
    const index = this.eventCallbacks.indexOf(callback);
    if (index > -1) {
      this.eventCallbacks.splice(index, 1);
    }
  }

  /**
   * 触发事件
   */
  private emitEvent(event: OrchestratorEventType, data: any): void {
    this.eventCallbacks.forEach((callback) => {
      try {
        callback(event, data);
      } catch (error) {
        console.error(`Error in event callback for ${event}:`, error);
      }
    });
  }

  /**
   * 定义工作流
   */
  public defineWorkflow(workflow: WorkflowDefinition): void {
    this.workflows.set(workflow.id, workflow);
  }

  /**
   * 获取工作流定义
   */
  public getWorkflow(workflowId: string): WorkflowDefinition | undefined {
    return this.workflows.get(workflowId);
  }

  /**
   * 执行工作流
   */
  public async executeWorkflow(
    workflowId: string,
    variables?: Record<string, any>
  ): Promise<WorkflowExecutionResult> {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error(`Workflow ${workflowId} not found`);
    }

    const executionId = this.generateExecutionId();
    const context: WorkflowContext = {
      workflowId,
      executionId,
      variables: { ...workflow.variables, ...variables },
      stepResults: new Map(),
      startTime: new Date(),
    };

    const result: WorkflowExecutionResult = {
      workflowId,
      executionId,
      status: 'running',
      startTime: new Date(),
      stepResults: new Map(),
      variables: context.variables,
    };

    this.executions.set(executionId, result);
    this.runningExecutions.add(executionId);
    this.emitEvent('workflow-started', { workflowId, executionId });

    try {
      await this.executeSteps(workflow, context, result);
      result.status = 'completed';
      result.endTime = new Date();
      result.duration = result.endTime.getTime() - result.startTime.getTime();
      this.emitEvent('workflow-completed', { workflowId, executionId, result });
    } catch (error) {
      result.status = 'failed';
      result.error = error instanceof Error ? error : new Error(String(error));
      result.endTime = new Date();
      result.duration = result.endTime.getTime() - result.startTime.getTime();
      this.emitEvent('workflow-failed', { workflowId, executionId, error });
    } finally {
      this.runningExecutions.delete(executionId);
    }

    return result;
  }

  /**
   * 执行工作流步骤
   */
  private async executeSteps(
    workflow: WorkflowDefinition,
    context: WorkflowContext,
    result: WorkflowExecutionResult
  ): Promise<void> {
    const stepMap = new Map(workflow.steps.map((step) => [step.id, step]));
    const executed = new Set<string>();
    const executing = new Set<string>();

    // 构建依赖图
    const dependencyGraph = this.buildDependencyGraph(workflow.steps);

    // 执行步骤
    while (executed.size < workflow.steps.length) {
      const readySteps = this.getReadySteps(workflow.steps, executed, dependencyGraph);

      if (readySteps.length === 0) {
        throw new Error('Circular dependency detected in workflow');
      }

      // 并行执行就绪的步骤
      const promises = readySteps.map((step) =>
        this.executeStep(step, context, result, stepMap).then(() => {
          executed.add(step.id);
        })
      );

      await Promise.all(promises);
    }
  }

  /**
   * 执行单个步骤
   */
  private async executeStep(
    step: WorkflowStep,
    context: WorkflowContext,
    result: WorkflowExecutionResult,
    stepMap: Map<string, WorkflowStep>
  ): Promise<void> {
    const stepResult: StepExecutionResult = {
      stepId: step.id,
      skillId: step.skillId,
      status: 'pending',
      startTime: new Date(),
      retries: 0,
    };

    result.stepResults.set(step.id, stepResult);

    // 检查条件
    if (step.condition && !step.condition(context)) {
      stepResult.status = 'skipped';
      this.emitEvent('step-skipped', { stepId: step.id, workflowId: context.workflowId });
      return;
    }

    // 获取依赖的步骤结果
    const inputs = this.resolveInputs(step, context, result);

    // 执行步骤，支持重试
    const maxRetries = step.retryPolicy?.maxRetries ?? 0;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        stepResult.status = 'running';
        context.currentStep = step.id;
        this.emitEvent('step-started', { stepId: step.id, workflowId: context.workflowId });

        const executor = this.skillExecutors.get(step.skillId);
        if (!executor) {
          throw new Error(`Skill executor for ${step.skillId} not found`);
        }

        const stepStartTime = Date.now();
        stepResult.result = await this.executeWithTimeout(
          executor(inputs, context),
          step.timeout
        );
        stepResult.duration = Date.now() - stepStartTime;

        stepResult.status = 'completed';
        this.emitEvent('step-completed', {
          stepId: step.id,
          workflowId: context.workflowId,
          result: stepResult.result,
        });

        // 更新上下文变量
        context.variables[step.id] = stepResult.result;
        return;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        stepResult.retries = attempt + 1;

        if (attempt < maxRetries) {
          const delay = step.retryPolicy?.delayMs ?? 1000;
          const backoff = step.retryPolicy?.backoffMultiplier ?? 1;
          const waitTime = delay * Math.pow(backoff, attempt);

          this.emitEvent('step-retrying', {
            stepId: step.id,
            workflowId: context.workflowId,
            attempt: attempt + 1,
            maxRetries,
            waitTime,
          });

          await this.sleep(waitTime);
        }
      }
    }

    // 所有重试都失败了
    stepResult.status = 'failed';
    stepResult.error = lastError;
    this.emitEvent('step-failed', {
      stepId: step.id,
      workflowId: context.workflowId,
      error: lastError,
    });

    throw lastError;
  }

  /**
   * 构建依赖图
   */
  private buildDependencyGraph(steps: WorkflowStep[]): Map<string, Set<string>> {
    const graph = new Map<string, Set<string>>();

    for (const step of steps) {
      if (!graph.has(step.id)) {
        graph.set(step.id, new Set());
      }

      if (step.dependsOn) {
        for (const depId of step.dependsOn) {
          if (!graph.has(depId)) {
            graph.set(depId, new Set());
          }
          graph.get(depId)!.add(step.id);
        }
      }
    }

    return graph;
  }

  /**
   * 获取就绪的步骤（所有依赖都已完成）
   */
  private getReadySteps(
    steps: WorkflowStep[],
    executed: Set<string>,
    dependencyGraph: Map<string, Set<string>>
  ): WorkflowStep[] {
    return steps.filter((step) => {
      if (executed.has(step.id)) {
        return false;
      }

      if (!step.dependsOn || step.dependsOn.length === 0) {
        return true;
      }

      return step.dependsOn.every((depId) => executed.has(depId));
    });
  }

  /**
   * 解析步骤输入
   */
  private resolveInputs(
    step: WorkflowStep,
    context: WorkflowContext,
    result: WorkflowExecutionResult
  ): Record<string, any> {
    const inputs = { ...step.inputs };

    // 替换变量引用
    for (const [key, value] of Object.entries(inputs)) {
      if (typeof value === 'string' && value.startsWith('$')) {
        const varName = value.substring(1);
        inputs[key] = context.variables[varName];
      }
    }

    return inputs;
  }

  /**
   * 带超时的执行
   */
  private executeWithTimeout<T>(promise: Promise<T>, timeoutMs?: number): Promise<T> {
    if (!timeoutMs) {
      return promise;
    }

    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error('Step execution timeout')), timeoutMs)
      ),
    ]);
  }

  /**
   * 获取执行结果
   */
  public getExecutionResult(executionId: string): WorkflowExecutionResult | undefined {
    return this.executions.get(executionId);
  }

  /**
   * 取消工作流执行
   */
  public cancelExecution(executionId: string): void {
    const result = this.executions.get(executionId);
    if (result && result.status === 'running') {
      result.status = 'cancelled';
      result.endTime = new Date();
      result.duration = result.endTime.getTime() - result.startTime.getTime();
      this.runningExecutions.delete(executionId);
      this.emitEvent('workflow-cancelled', { executionId });
    }
  }

  /**
   * 获取所有工作流
   */
  public getAllWorkflows(): WorkflowDefinition[] {
    return Array.from(this.workflows.values());
  }

  /**
   * 获取所有执行
   */
  public getAllExecutions(): WorkflowExecutionResult[] {
    return Array.from(this.executions.values());
  }

  /**
   * 获取统计信息
   */
  public getStats(): {
    totalWorkflows: number;
    totalExecutions: number;
    runningExecutions: number;
    completedExecutions: number;
    failedExecutions: number;
  } {
    const executions = Array.from(this.executions.values());
    return {
      totalWorkflows: this.workflows.size,
      totalExecutions: executions.length,
      runningExecutions: this.runningExecutions.size,
      completedExecutions: executions.filter((e) => e.status === 'completed').length,
      failedExecutions: executions.filter((e) => e.status === 'failed').length,
    };
  }

  /**
   * 生成执行 ID
   */
  private generateExecutionId(): string {
    return `exec-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 睡眠函数
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
