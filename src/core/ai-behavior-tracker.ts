/* eslint-disable no-console */
/**
 * AI 行为追踪器
 * 记录和追踪 AI 在对话中的所有行为、决策和操作
 */

/**
 * AI 操作类型
 */
export enum AIActionType {
  // 思考和分析
  THINKING = 'thinking',
  ANALYSIS = 'analysis',
  PLANNING = 'planning',
  
  // 工具调用
  TOOL_CALL = 'tool_call',
  TOOL_RESULT = 'tool_result',
  
  // 代码操作
  CODE_EDIT = 'code_edit',
  CODE_REVIEW = 'code_review',
  CODE_GENERATION = 'code_generation',
  
  // 文件操作
  FILE_READ = 'file_read',
  FILE_WRITE = 'file_write',
  FILE_DELETE = 'file_delete',
  
  // Git 操作
  GIT_OPERATION = 'git_operation',
  
  // Skill 操作
  SKILL_EXECUTION = 'skill_execution',
  
  // 决策
  DECISION = 'decision',
  
  // 其他
  OTHER = 'other',
}

/**
 * AI 操作优先级
 */
export enum ActionPriority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical',
}

/**
 * AI 操作记录接口
 */
export interface AIActionRecord {
  // 基本信息
  id: string;
  type: AIActionType;
  priority: ActionPriority;
  timestamp: number;
  duration: number; // 毫秒
  
  // 操作内容
  description: string;
  details: Record<string, unknown>;
  
  // 思考过程
  reasoning?: string; // AI 的推理过程
  alternatives?: string[]; // 考虑的其他选项
  
  // 结果
  success: boolean;
  result?: unknown;
  error?: string;
  
  // 影响
  affectedFiles?: string[];
  affectedTools?: string[];
  
  // 关联信息
  parentActionId?: string; // 父操作 ID
  relatedActionIds?: string[]; // 相关操作 ID
}

/**
 * AI 决策记录接口
 */
export interface AIDecisionRecord {
  id: string;
  timestamp: number;
  
  // 决策内容
  question: string; // 需要做出决策的问题
  options: Array<{
    id: string;
    description: string;
    pros: string[]; // 优点
    cons: string[]; // 缺点
    score: number; // 评分 0-100
  }>;
  
  // 决策结果
  selectedOption: string;
  reasoning: string; // 为什么选择这个选项
  confidence: number; // 置信度 0-100
  
  // 影响
  impact: string; // 这个决策的影响
  relatedActions: string[]; // 由这个决策触发的操作
}

/**
 * AI 思考过程记录接口
 */
export interface AIThinkingRecord {
  id: string;
  timestamp: number;
  
  // 思考内容
  topic: string; // 思考的主题
  steps: Array<{
    step: number;
    description: string;
    conclusion?: string;
  }>;
  
  // 思考结果
  conclusion: string;
  confidence: number; // 置信度 0-100
  
  // 相关信息
  relatedActions: string[]; // 这个思考过程相关的操作
}

/**
 * AI 行为追踪器类
 */
export class AIBehaviorTracker {
  private actions: Map<string, AIActionRecord> = new Map();
  private decisions: Map<string, AIDecisionRecord> = new Map();
  private thinkings: Map<string, AIThinkingRecord> = new Map();
  
  private actionSequence: string[] = []; // 操作序列
  private currentSessionId: string;
  private sessionStartTime: number;

  constructor(sessionId: string = this.generateSessionId()) {
    this.currentSessionId = sessionId;
    this.sessionStartTime = Date.now();
  }

  /**
   * 生成会话 ID
   */
  private generateSessionId(): string {
    return `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 生成操作 ID
   */
  private generateActionId(): string {
    return `action-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 生成决策 ID
   */
  private generateDecisionId(): string {
    return `decision-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 生成思考 ID
   */
  private generateThinkingId(): string {
    return `thinking-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 记录 AI 操作
   */
  public recordAction(
    type: AIActionType,
    description: string,
    details: Record<string, unknown>,
    priority: ActionPriority = ActionPriority.MEDIUM
  ): string {
    const actionId = this.generateActionId();
    const action: AIActionRecord = {
      id: actionId,
      type,
      priority,
      timestamp: Date.now(),
      duration: 0,
      description,
      details,
      success: false,
    };

    this.actions.set(actionId, action);
    this.actionSequence.push(actionId);

    return actionId;
  }

  /**
   * 更新操作结果
   */
  public updateActionResult(
    actionId: string,
    success: boolean,
    result?: unknown,
    error?: string,
    duration?: number
  ): void {
    const action = this.actions.get(actionId);
    if (!action) {
      console.warn(`Action ${actionId} not found`);
      return;
    }

    action.success = success;
    action.result = result;
    action.error = error;
    if (duration !== undefined) {
      action.duration = duration;
    }
  }

  /**
   * 添加操作的推理过程
   */
  public addActionReasoning(
    actionId: string,
    reasoning: string,
    alternatives?: string[]
  ): void {
    const action = this.actions.get(actionId);
    if (!action) {
      console.warn(`Action ${actionId} not found`);
      return;
    }

    action.reasoning = reasoning;
    action.alternatives = alternatives;
  }

  /**
   * 记录 AI 决策
   */
  public recordDecision(
    question: string,
    options: Array<{
      id: string;
      description: string;
      pros: string[];
      cons: string[];
      score: number;
    }>,
    selectedOption: string,
    reasoning: string,
    confidence: number = 75
  ): string {
    const decisionId = this.generateDecisionId();
    const decision: AIDecisionRecord = {
      id: decisionId,
      timestamp: Date.now(),
      question,
      options,
      selectedOption,
      reasoning,
      confidence,
      impact: '',
      relatedActions: [],
    };

    this.decisions.set(decisionId, decision);

    return decisionId;
  }

  /**
   * 更新决策的影响
   */
  public updateDecisionImpact(
    decisionId: string,
    impact: string,
    relatedActions: string[]
  ): void {
    const decision = this.decisions.get(decisionId);
    if (!decision) {
      console.warn(`Decision ${decisionId} not found`);
      return;
    }

    decision.impact = impact;
    decision.relatedActions = relatedActions;
  }

  /**
   * 记录 AI 思考过程
   */
  public recordThinking(
    topic: string,
    steps: Array<{
      step: number;
      description: string;
      conclusion?: string;
    }>,
    conclusion: string,
    confidence: number = 75
  ): string {
    const thinkingId = this.generateThinkingId();
    const thinking: AIThinkingRecord = {
      id: thinkingId,
      timestamp: Date.now(),
      topic,
      steps,
      conclusion,
      confidence,
      relatedActions: [],
    };

    this.thinkings.set(thinkingId, thinking);

    return thinkingId;
  }

  /**
   * 更新思考过程的相关操作
   */
  public updateThinkingRelatedActions(
    thinkingId: string,
    relatedActions: string[]
  ): void {
    const thinking = this.thinkings.get(thinkingId);
    if (!thinking) {
      console.warn(`Thinking ${thinkingId} not found`);
      return;
    }

    thinking.relatedActions = relatedActions;
  }

  /**
   * 获取所有操作
   */
  public getActions(): AIActionRecord[] {
    return Array.from(this.actions.values());
  }

  /**
   * 获取所有决策
   */
  public getDecisions(): AIDecisionRecord[] {
    return Array.from(this.decisions.values());
  }

  /**
   * 获取所有思考过程
   */
  public getThinkings(): AIThinkingRecord[] {
    return Array.from(this.thinkings.values());
  }

  /**
   * 获取操作序列
   */
  public getActionSequence(): string[] {
    return [...this.actionSequence];
  }

  /**
   * 获取特定类型的操作
   */
  public getActionsByType(type: AIActionType): AIActionRecord[] {
    return Array.from(this.actions.values()).filter(a => a.type === type);
  }

  /**
   * 获取特定优先级的操作
   */
  public getActionsByPriority(priority: ActionPriority): AIActionRecord[] {
    return Array.from(this.actions.values()).filter(a => a.priority === priority);
  }

  /**
   * 获取失败的操作
   */
  public getFailedActions(): AIActionRecord[] {
    return Array.from(this.actions.values()).filter(a => !a.success);
  }

  /**
   * 获取成功的操作
   */
  public getSuccessfulActions(): AIActionRecord[] {
    return Array.from(this.actions.values()).filter(a => a.success);
  }

  /**
   * 获取会话统计
   */
  public getSessionStats(): {
    sessionId: string;
    startTime: number;
    duration: number;
    totalActions: number;
    successfulActions: number;
    failedActions: number;
    totalDecisions: number;
    totalThinkings: number;
    actionsByType: Record<string, number>;
    actionsByPriority: Record<string, number>;
  } {
    const actions = Array.from(this.actions.values());
    const actionsByType: Record<string, number> = {};
    const actionsByPriority: Record<string, number> = {};

    for (const action of actions) {
      actionsByType[action.type] = (actionsByType[action.type] || 0) + 1;
      actionsByPriority[action.priority] = (actionsByPriority[action.priority] || 0) + 1;
    }

    return {
      sessionId: this.currentSessionId,
      startTime: this.sessionStartTime,
      duration: Date.now() - this.sessionStartTime,
      totalActions: actions.length,
      successfulActions: actions.filter(a => a.success).length,
      failedActions: actions.filter(a => !a.success).length,
      totalDecisions: this.decisions.size,
      totalThinkings: this.thinkings.size,
      actionsByType,
      actionsByPriority,
    };
  }

  /**
   * 获取会话 ID
   */
  public getSessionId(): string {
    return this.currentSessionId;
  }

  /**
   * 清空所有记录
   */
  public clear(): void {
    this.actions.clear();
    this.decisions.clear();
    this.thinkings.clear();
    this.actionSequence = [];
  }

  /**
   * 导出会话数据
   */
  public exportSessionData(): {
    sessionId: string;
    startTime: number;
    duration: number;
    actions: AIActionRecord[];
    decisions: AIDecisionRecord[];
    thinkings: AIThinkingRecord[];
    actionSequence: string[];
  } {
    return {
      sessionId: this.currentSessionId,
      startTime: this.sessionStartTime,
      duration: Date.now() - this.sessionStartTime,
      actions: Array.from(this.actions.values()),
      decisions: Array.from(this.decisions.values()),
      thinkings: Array.from(this.thinkings.values()),
      actionSequence: [...this.actionSequence],
    };
  }
}
