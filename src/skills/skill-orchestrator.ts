/* eslint-disable no-console */
/**
 * Skill 组合编排系统
 *
 * 支持 Skill 工作流定义、条件执行、并行执行和错误处理。
 * 提供内置工作流模板和 Zod Schema 验证。
 */

import { EventEmitter } from 'events';
import { z } from 'zod';
import { getLogger } from '../core/structured-logger.js';

/**
 * 工作流步骤接口
 */
export interface WorkflowStep {
  id: string;
  skillId: string;
  name: string;
  description?: string;
  inputs?: Record<string, unknown>;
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
  variables?: Record<string, unknown>;
  timeout?: number;
  maxConcurrency?: number;
}

/**
 * 工作流执行上下文
 */
export interface WorkflowContext {
  workflowId: string;
  executionId: string;
  variables: Record<string, unknown>;
  stepResults: Map<string, unknown>;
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
  result?: unknown;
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
  variables: Record<string, unknown>;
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
export type OrchestratorEventCallback = (event: OrchestratorEventType, data: unknown) => void;

/**
 * Skill 执行函数类型
 */
export type SkillExecutor = (inputs: Record<string, unknown>, context: WorkflowContext) => Promise<unknown>;

// ── Zod Schema 验证 ─────────────────────────────────────────────

/** 重试策略 Schema */
const RetryPolicySchema = z.object({
  maxRetries: z.number().int().min(0).max(10),
  delayMs: z.number().int().min(100).max(60_000),
  backoffMultiplier: z.number().min(1).max(5).optional(),
});

/** 工作流步骤 Schema */
const WorkflowStepSchema = z.object({
  id: z.string().min(1, '步骤 ID 不能为空'),
  skillId: z.string().min(1, 'Skill ID 不能为空'),
  name: z.string().min(1, '步骤名称不能为空'),
  description: z.string().optional(),
  inputs: z.record(z.string(), z.unknown()).optional(),
  retryPolicy: RetryPolicySchema.optional(),
  timeout: z.number().int().min(1000).max(600_000).optional(),
  parallel: z.boolean().optional(),
  dependsOn: z.array(z.string()).optional(),
});

/** 工作流定义 Schema */
const WorkflowDefinitionSchema = z.object({
  id: z.string().min(1, '工作流 ID 不能为空'),
  name: z.string().min(1, '工作流名称不能为空'),
  description: z.string().optional(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, '版本号格式应为 x.y.z'),
  steps: z.array(WorkflowStepSchema).min(1, '工作流至少需要一个步骤'),
  variables: z.record(z.string(), z.unknown()).optional(),
  timeout: z.number().int().min(1000).optional(),
  maxConcurrency: z.number().int().min(1).max(20).optional(),
});

/** 工作流验证错误 */
export class WorkflowValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: z.ZodIssue[],
  ) {
    super(message);
    this.name = 'WorkflowValidationError';
  }
}

// ── 内置工作流模板 ───────────────────────────────────────────────

/**
 * 内置工作流模板工厂
 *
 * 提供常见开发场景的预定义工作流模板，降低使用门槛。
 */
export class WorkflowTemplates {
  /**
   * 代码审查工作流模板
   *
   * 步骤：读取文件 → 分析代码 → 生成审查报告
   */
  static codeReview(options: {
    targetPath: string;
    reviewFocus?: string[];
  }): WorkflowDefinition {
    return {
      id: `code-review-${Date.now()}`,
      name: '代码审查工作流',
      description: `对 ${options.targetPath} 进行代码审查`,
      version: '1.0.0',
      steps: [
        {
          id: 'read-files',
          skillId: 'file-analysis',
          name: '读取目标文件',
          inputs: { path: options.targetPath },
        },
        {
          id: 'analyze-code',
          skillId: 'code-review',
          name: '代码分析',
          dependsOn: ['read-files'],
          inputs: {
            content: '$read-files',
            focus: options.reviewFocus ?? ['quality', 'security', 'performance'],
          },
        },
        {
          id: 'generate-report',
          skillId: 'report-generator',
          name: '生成审查报告',
          dependsOn: ['analyze-code'],
          inputs: { analysis: '$analyze-code' },
        },
      ],
    };
  }

  /**
   * Git 工作流模板
   *
   * 步骤：检查状态 → 暂存变更 → 提交
   */
  static gitCommitFlow(options: {
    message: string;
    files?: string[];
  }): WorkflowDefinition {
    return {
      id: `git-commit-${Date.now()}`,
      name: 'Git 提交工作流',
      description: `提交变更: ${options.message}`,
      version: '1.0.0',
      steps: [
        {
          id: 'check-status',
          skillId: 'git-workflow',
          name: '检查 Git 状态',
          inputs: { action: 'status' },
        },
        {
          id: 'stage-files',
          skillId: 'git-workflow',
          name: '暂存文件',
          dependsOn: ['check-status'],
          inputs: {
            action: 'add',
            files: options.files ?? ['.'],
          },
        },
        {
          id: 'commit',
          skillId: 'git-workflow',
          name: '创建提交',
          dependsOn: ['stage-files'],
          inputs: {
            action: 'commit',
            message: options.message,
          },
        },
      ],
    };
  }

  /**
   * 文件批量处理工作流模板
   *
   * 步骤：扫描文件 → 并行处理 → 汇总结果
   */
  static batchFileProcess(options: {
    pattern: string;
    processorSkillId: string;
    processorInputs?: Record<string, unknown>;
  }): WorkflowDefinition {
    return {
      id: `batch-process-${Date.now()}`,
      name: '批量文件处理工作流',
      description: `批量处理匹配 ${options.pattern} 的文件`,
      version: '1.0.0',
      steps: [
        {
          id: 'scan-files',
          skillId: 'file-analysis',
          name: '扫描目标文件',
          inputs: { pattern: options.pattern },
        },
        {
          id: 'process-files',
          skillId: options.processorSkillId,
          name: '处理文件',
          dependsOn: ['scan-files'],
          parallel: true,
          inputs: {
            files: '$scan-files',
            ...options.processorInputs,
          },
        },
        {
          id: 'summarize',
          skillId: 'report-generator',
          name: '汇总结果',
          dependsOn: ['process-files'],
          inputs: { results: '$process-files' },
        },
      ],
      maxConcurrency: 5,
    };
  }

  /** 列出所有可用的模板 */
  static list(): Array<{ name: string; description: string }> {
    return [
      { name: 'codeReview', description: '代码审查工作流：读取文件 → 分析代码 → 生成报告' },
      { name: 'gitCommitFlow', description: 'Git 提交工作流：检查状态 → 暂存 → 提交' },
      { name: 'batchFileProcess', description: '批量文件处理：扫描 → 并行处理 → 汇总' },
    ];
  }
}

/**
 * Skill 组合编排类
 */
export class SkillOrchestrator extends EventEmitter {
  private workflows: Map<string, WorkflowDefinition> = new Map();
  private executions: Map<string, WorkflowExecutionResult> = new Map();
  private skillExecutors: Map<string, SkillExecutor> = new Map();
  private eventCallbacks: OrchestratorEventCallback[] = [];
  private runningExecutions: Set<string> = new Set();
  private logger = getLogger('SkillOrchestrator');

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
   * 注册编排事件回调
   */
  public onEvent(callback: OrchestratorEventCallback): void {
    this.eventCallbacks.push(callback);
  }

  /**
   * 移除编排事件回调
   */
  public offEvent(callback: OrchestratorEventCallback): void {
    const index = this.eventCallbacks.indexOf(callback);
    if (index > -1) {
      this.eventCallbacks.splice(index, 1);
    }
  }

  /**
   * 触发事件
   */
  private emitEvent(event: OrchestratorEventType, data: unknown): void {
    this.eventCallbacks.forEach((callback) => {
      try {
        callback(event, data);
      } catch (error) {
        console.error(`Error in event callback for ${event}:`, error);
      }
    });
  }

  /**
   * 定义工作流（自动进行 Schema 验证）
   *
   * @throws WorkflowValidationError 当工作流定义不合法时
   */
  public defineWorkflow(workflow: WorkflowDefinition): void {
    // Zod 验证
    const result = WorkflowDefinitionSchema.safeParse(workflow);
    if (!result.success) {
      throw new WorkflowValidationError(
        `工作流 "${workflow.id || '(unnamed)'}" 定义不合法`,
        result.error.issues,
      );
    }

    // 依赖关系验证：确保 dependsOn 引用的步骤存在
    const stepIds = new Set(workflow.steps.map((s) => s.id));
    for (const step of workflow.steps) {
      if (step.dependsOn) {
        for (const depId of step.dependsOn) {
          if (!stepIds.has(depId)) {
            throw new WorkflowValidationError(
              `步骤 "${step.id}" 依赖的步骤 "${depId}" 不存在`,
              [{ code: 'custom', path: ['steps', step.id, 'dependsOn'], message: `依赖 "${depId}" 未定义` }],
            );
          }
        }
      }
    }

    // 步骤 ID 唯一性检查
    if (stepIds.size !== workflow.steps.length) {
      throw new WorkflowValidationError(
        `工作流 "${workflow.id}" 中存在重复的步骤 ID`,
        [{ code: 'custom', path: ['steps'], message: '步骤 ID 必须唯一' }],
      );
    }

    this.logger.info('Workflow defined', { id: workflow.id, name: workflow.name, stepCount: workflow.steps.length });
    this.workflows.set(workflow.id, workflow);
  }

  /**
   * 从模板创建并注册工作流
   *
   * @param templateName - 模板名称（codeReview / gitCommitFlow / batchFileProcess）
   * @param options - 模板参数
   * @returns 创建的工作流定义
   */
  public defineWorkflowFromTemplate(
    templateName: string,
    options: Record<string, unknown>,
  ): WorkflowDefinition {
    let workflow: WorkflowDefinition;

    switch (templateName) {
      case 'codeReview':
        workflow = WorkflowTemplates.codeReview(options as { targetPath: string; reviewFocus?: string[] });
        break;
      case 'gitCommitFlow':
        workflow = WorkflowTemplates.gitCommitFlow(options as { message: string; files?: string[] });
        break;
      case 'batchFileProcess':
        workflow = WorkflowTemplates.batchFileProcess(options as { pattern: string; processorSkillId: string; processorInputs?: Record<string, unknown> });
        break;
      default:
        throw new Error(
          `未知的工作流模板 "${templateName}"。可用模板：${WorkflowTemplates.list().map((t) => t.name).join(', ')}`,
        );
    }

    this.defineWorkflow(workflow);
    return workflow;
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
    variables?: Record<string, unknown>
  ): Promise<WorkflowExecutionResult> {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error(
        `工作流 "${workflowId}" 未找到。\n` +
        `已注册的工作流：${this.workflows.size > 0 ? Array.from(this.workflows.keys()).join(', ') : '(无)'}`,
      );
    }
    this.logger.info('Workflow execution starting', { workflowId, stepCount: workflow.steps.length });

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
      this.logger.info('Workflow completed', { workflowId, executionId, durationMs: result.duration });
      this.emitEvent('workflow-completed', { workflowId, executionId, result });
    } catch (error) {
      result.status = 'failed';
      result.error = error instanceof Error ? error : new Error(String(error));
      result.endTime = new Date();
      result.duration = result.endTime.getTime() - result.startTime.getTime();
      this.logger.error('Workflow failed', result.error, { workflowId, executionId });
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
    const executed = new Set<string>();

    // 构建依赖图
    const depGraph = this.buildDependencyGraph(workflow.steps);

    // 执行步骤
    while (executed.size < workflow.steps.length) {
      const readySteps = this.getReadySteps(workflow.steps, executed, depGraph);

      if (readySteps.length === 0) {
        throw new Error('Circular dependency detected in workflow');
      }

      // 并行执行就绪的步骤
      const promises = readySteps.map((step) =>
        this.executeStep(step, context, result).then(() => {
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
          throw new Error(
            `步骤 "${step.name}" 需要的 Skill "${step.skillId}" 未注册。\n` +
            `请先通过 orchestrator.registerSkillExecutor('${step.skillId}', executor) 注册。`,
          );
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
    _dependencyGraph: Map<string, Set<string>>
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
    _result: WorkflowExecutionResult
  ): Record<string, unknown> {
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
