/**
 * AI 监控分析器
 * 分析 AI 的行为、决策和思考过程，生成洞察和建议
 */

import {
  AIBehaviorTracker,
  AIActionRecord,
  AIDecisionRecord,
  AIThinkingRecord,
  AIActionType,
  ActionPriority,
} from './ai-behavior-tracker.js';

/** getSessionStats() 返回类型 */
interface SessionStats {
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
}

/**
 * 操作分析结果
 */
export interface ActionAnalysis {
  actionId: string;
  type: AIActionType;
  description: string;
  success: boolean;
  duration: number;
  reasoning?: string;
  efficiency: number; // 0-100
  impact: 'high' | 'medium' | 'low';
  insights: string[];
}

/**
 * 决策分析结果
 */
export interface DecisionAnalysis {
  decisionId: string;
  question: string;
  selectedOption: string;
  confidence: number;
  reasoning: string;
  alternatives: string[];
  riskLevel: 'low' | 'medium' | 'high';
  insights: string[];
}

/**
 * 思考分析结果
 */
export interface ThinkingAnalysis {
  thinkingId: string;
  topic: string;
  conclusion: string;
  confidence: number;
  stepCount: number;
  clarity: number; // 0-100
  insights: string[];
}

/**
 * 会话分析报告
 */
export interface SessionAnalysisReport {
  sessionId: string;
  duration: number;
  
  // 操作分析
  totalActions: number;
  successRate: number;
  averageActionDuration: number;
  actionsByType: Record<AIActionType, number>;
  actionsByPriority: Record<ActionPriority, number>;
  topActions: ActionAnalysis[];
  failedActions: ActionAnalysis[];
  
  // 决策分析
  totalDecisions: number;
  averageConfidence: number;
  riskAssessment: {
    highRisk: number;
    mediumRisk: number;
    lowRisk: number;
  };
  topDecisions: DecisionAnalysis[];
  
  // 思考分析
  totalThinkings: number;
  averageClarity: number;
  topThinkings: ThinkingAnalysis[];
  
  // 整体评估
  overallEfficiency: number; // 0-100
  overallQuality: number; // 0-100
  insights: string[];
  recommendations: string[];
}

/**
 * AI 监控分析器类
 */
export class AIMonitorAnalyzer {
  constructor(private tracker: AIBehaviorTracker) {}

  /**
   * 分析单个操作
   */
  public analyzeAction(action: AIActionRecord): ActionAnalysis {
    const insights: string[] = [];
    let efficiency = 75;
    let impact: 'high' | 'medium' | 'low' = 'medium';

    // 分析成功率
    if (!action.success) {
      insights.push(`操作失败: ${action.error || '未知错误'}`);
      efficiency -= 35;
    } else {
      insights.push('操作成功完成');
    }

    // 分析执行时间
    if (action.duration > 5000) {
      insights.push(`执行时间较长 (${action.duration}ms)，可能需要优化`);
      efficiency -= 10;
    } else if (action.duration < 100 && action.success) {
      insights.push('执行速度很快');
      efficiency += 5;
    }

    // 分析优先级和影响
    if (action.priority === ActionPriority.CRITICAL) {
      impact = 'high';
      if (action.success) {
        insights.push('关键操作成功执行');
      } else {
        insights.push('关键操作失败，需要立即处理');
      }
    }

    // 分析影响范围
    const affectedCount = (action.affectedFiles?.length || 0) + (action.affectedTools?.length || 0);
    if (affectedCount >= 3) {
      impact = 'high';
      insights.push(`影响范围广 (${affectedCount} 个资源)`);
    }

    // 分析推理过程
    if (action.reasoning) {
      insights.push('有清晰的推理过程');
      efficiency += 5;
    }

    efficiency = Math.max(0, Math.min(100, efficiency));

    return {
      actionId: action.id,
      type: action.type,
      description: action.description,
      success: action.success,
      duration: action.duration,
      reasoning: action.reasoning,
      efficiency,
      impact,
      insights,
    };
  }

  /**
   * 分析单个决策
   */
  public analyzeDecision(decision: AIDecisionRecord): DecisionAnalysis {
    const insights: string[] = [];
    let riskLevel: 'low' | 'medium' | 'high' = 'medium';

    // 分析置信度（优先级最高）
    if (decision.confidence >= 80) {
      insights.push('高置信度决策');
      riskLevel = 'low';
    } else if (decision.confidence < 50) {
      insights.push('低置信度决策，可能需要重新评估');
      riskLevel = 'high';
    }

    // 分析选项数量（仅在置信度不是 low 时才覆盖）
    if (decision.options.length < 2 && riskLevel !== 'low') {
      insights.push('选项较少，可能没有充分考虑替代方案');
      riskLevel = 'high';
    } else if (decision.options.length > 5) {
      insights.push('选项众多，决策过程可能过于复杂');
    }

    // 分析选项评分（仅在置信度不是 low 时才覆盖）
    const selectedOptionScore = decision.options.find(o => o.id === decision.selectedOption)?.score || 0;
    const maxScore = Math.max(...decision.options.map(o => o.score));
    if (selectedOptionScore < maxScore - 10 && riskLevel !== 'low') {
      insights.push('选择的选项评分不是最高的，可能有更好的选择');
      riskLevel = 'high';
    }

    // 分析替代方案
    const alternatives = decision.options
      .filter(o => o.id !== decision.selectedOption)
      .map(o => o.description);

    return {
      decisionId: decision.id,
      question: decision.question,
      selectedOption: decision.selectedOption,
      confidence: decision.confidence,
      reasoning: decision.reasoning,
      alternatives,
      riskLevel,
      insights,
    };
  }

  /**
   * 分析单个思考过程
   */
  public analyzeThinking(thinking: AIThinkingRecord): ThinkingAnalysis {
    const insights: string[] = [];
    let clarity = 75;

    // 分析步骤数
    if (thinking.steps.length < 2) {
      insights.push('思考步骤较少，可能分析不够深入');
      clarity -= 15;
    } else if (thinking.steps.length > 10) {
      insights.push('思考步骤众多，逻辑可能过于复杂');
      clarity -= 10;
    } else {
      insights.push('思考步骤适中');
    }

    // 分析置信度
    if (thinking.confidence >= 80) {
      insights.push('高置信度结论');
      clarity += 10;
    } else if (thinking.confidence < 50) {
      insights.push('低置信度结论，可能需要进一步验证');
      clarity -= 15;
    }

    // 分析步骤完整性
    const stepsWithConclusion = thinking.steps.filter(s => s.conclusion).length;
    if (stepsWithConclusion === thinking.steps.length) {
      insights.push('每个步骤都有明确的结论');
      clarity += 10;
    }

    clarity = Math.max(0, Math.min(100, clarity));

    return {
      thinkingId: thinking.id,
      topic: thinking.topic,
      conclusion: thinking.conclusion,
      confidence: thinking.confidence,
      stepCount: thinking.steps.length,
      clarity,
      insights,
    };
  }

  /**
   * 生成会话分析报告
   */
  public generateSessionReport(): SessionAnalysisReport {
    const stats = this.tracker.getSessionStats();
    const actions = this.tracker.getActions();
    const decisions = this.tracker.getDecisions();
    const thinkings = this.tracker.getThinkings();

    // 分析所有操作
    const actionAnalyses = actions.map(a => this.analyzeAction(a));
    const topActions = actionAnalyses
      .sort((a, b) => b.efficiency - a.efficiency)
      .slice(0, 5);
    const failedActions = actionAnalyses.filter(a => !a.success);

    // 分析所有决策
    const decisionAnalyses = decisions.map(d => this.analyzeDecision(d));
    const topDecisions = decisionAnalyses
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 5);

    // 分析所有思考过程
    const thinkingAnalyses = thinkings.map(t => this.analyzeThinking(t));
    const topThinkings = thinkingAnalyses
      .sort((a, b) => b.clarity - a.clarity)
      .slice(0, 5);

    // 计算整体指标
    const successRate = stats.totalActions > 0 
      ? (stats.successfulActions / stats.totalActions) * 100 
      : 0;
    const averageActionDuration = stats.totalActions > 0
      ? actions.reduce((sum, a) => sum + a.duration, 0) / stats.totalActions
      : 0;
    const averageConfidence = decisions.length > 0
      ? decisions.reduce((sum, d) => sum + d.confidence, 0) / decisions.length
      : 0;
    const averageClarity = thinkings.length > 0
      ? thinkingAnalyses.reduce((sum, t) => sum + t.clarity, 0) / thinkings.length
      : 0;

    // 计算风险评估
    const riskAssessment = {
      highRisk: decisionAnalyses.filter(d => d.riskLevel === 'high').length,
      mediumRisk: decisionAnalyses.filter(d => d.riskLevel === 'medium').length,
      lowRisk: decisionAnalyses.filter(d => d.riskLevel === 'low').length,
    };

    // 计算整体效率和质量
    const overallEfficiency = actionAnalyses.length > 0
      ? actionAnalyses.reduce((sum, a) => sum + a.efficiency, 0) / actionAnalyses.length
      : 0;
    const overallQuality = (successRate + averageConfidence + averageClarity) / 3;

    // 生成洞察和建议
    const insights = this.generateInsights(
      stats,
      actionAnalyses,
      decisionAnalyses,
      thinkingAnalyses
    );
    const recommendations = this.generateRecommendations(
      stats,
      actionAnalyses,
      decisionAnalyses,
      failedActions
    );

    return {
      sessionId: stats.sessionId,
      duration: stats.duration,
      totalActions: stats.totalActions,
      successRate,
      averageActionDuration,
      actionsByType: stats.actionsByType as Record<AIActionType, number>,
      actionsByPriority: stats.actionsByPriority as Record<ActionPriority, number>,
      topActions,
      failedActions,
      totalDecisions: stats.totalDecisions,
      averageConfidence,
      riskAssessment,
      topDecisions,
      totalThinkings: stats.totalThinkings,
      averageClarity,
      topThinkings,
      overallEfficiency,
      overallQuality,
      insights,
      recommendations,
    };
  }

  /**
   * 生成洞察
   */
  private generateInsights(
    stats: SessionStats,
    actionAnalyses: ActionAnalysis[],
    decisionAnalyses: DecisionAnalysis[],
    thinkingAnalyses: ThinkingAnalysis[]
  ): string[] {
    const insights: string[] = [];

    // 操作相关洞察
    if (stats.successfulActions === stats.totalActions) {
      insights.push('✅ 所有操作都成功执行');
    } else if (stats.failedActions > 0) {
      insights.push(`⚠️ 有 ${stats.failedActions} 个操作失败，需要检查`);
    }

    // 决策相关洞察
    if (decisionAnalyses.length > 0) {
      const avgConfidence = decisionAnalyses.reduce((sum, d) => sum + d.confidence, 0) / decisionAnalyses.length;
      if (avgConfidence >= 80) {
        insights.push('✅ 决策置信度高，判断准确');
      } else if (avgConfidence < 60) {
        insights.push('⚠️ 决策置信度较低，可能需要更多信息');
      }
    }

    // 思考相关洞察
    if (thinkingAnalyses.length > 0) {
      const avgClarity = thinkingAnalyses.reduce((sum, t) => sum + t.clarity, 0) / thinkingAnalyses.length;
      if (avgClarity >= 80) {
        insights.push('✅ 思考过程清晰，逻辑严密');
      }
    }

    // 效率相关洞察
    const avgDuration = actionAnalyses.length > 0
      ? actionAnalyses.reduce((sum, a) => sum + a.duration, 0) / actionAnalyses.length
      : 0;
    if (avgDuration > 2000) {
      insights.push(`⏱️ 平均操作耗时 ${Math.round(avgDuration)}ms，可能需要优化`);
    }

    return insights;
  }

  /**
   * 生成建议
   */
  private generateRecommendations(
    stats: SessionStats,
    actionAnalyses: ActionAnalysis[],
    decisionAnalyses: DecisionAnalysis[],
    failedActions: ActionAnalysis[]
  ): string[] {
    const recommendations: string[] = [];

    // 基于失败操作的建议
    if (failedActions.length > 0) {
      recommendations.push(`修复 ${failedActions.length} 个失败的操作`);
      failedActions.forEach(action => {
        recommendations.push(`  - ${action.description}: ${action.insights[0]}`);
      });
    }

    // 基于低效率操作的建议
    const lowEfficiencyActions = actionAnalyses.filter(a => a.efficiency < 50);
    if (lowEfficiencyActions.length > 0) {
      recommendations.push(`优化 ${lowEfficiencyActions.length} 个低效率操作`);
    }

    // 基于高风险决策的建议
    const highRiskDecisions = decisionAnalyses.filter(d => d.riskLevel === 'high');
    if (highRiskDecisions.length > 0) {
      recommendations.push(`重新评估 ${highRiskDecisions.length} 个高风险决策`);
    }

    // 基于操作类型的建议
    if (stats.actionsByType[AIActionType.TOOL_CALL] > 10) {
      recommendations.push('工具调用频繁，考虑优化工具使用策略');
    }

    return recommendations;
  }

  /**
   * 获取操作时间线
   */
  public getActionTimeline(): Array<{
    timestamp: number;
    actionId: string;
    type: AIActionType;
    description: string;
    success: boolean;
  }> {
    const actions = this.tracker.getActions();
    return actions
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(a => ({
        timestamp: a.timestamp,
        actionId: a.id,
        type: a.type,
        description: a.description,
        success: a.success,
      }));
  }

  /**
   * 获取操作依赖关系
   */
  public getActionDependencies(): Map<string, string[]> {
    const actions = this.tracker.getActions();
    const dependencies = new Map<string, string[]>();

    for (const action of actions) {
      const deps: string[] = [];
      if (action.parentActionId) {
        deps.push(action.parentActionId);
      }
      if (action.relatedActionIds) {
        deps.push(...action.relatedActionIds);
      }
      if (deps.length > 0) {
        dependencies.set(action.id, deps);
      }
    }

    return dependencies;
  }
}
