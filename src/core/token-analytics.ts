/**
 * Token 使用分析器 (Token Analytics)
 *
 * 在 CostTracker 基础上提供更丰富的分析维度：
 *   1. 按消息角色统计（user / assistant / system / tool）
 *   2. 按工具统计 token 消耗（哪个工具返回最多内容）
 *   3. 使用趋势分析（token 消耗是否增长）
 *   4. 上下文窗口利用率
 *   5. 会话 token 预算预警
 *
 * 设计原则：纯追踪与分析，不修改任何运行状态。
 */

import { getLogger, type StructuredLogger } from './structured-logger.js';

// ── 类型 ──────────────────────────────────────────────────────

/** 消息角色 */
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

/** 单条消息的 token 记录 */
export interface MessageTokenRecord {
  /** 消息角色 */
  role: MessageRole;
  /** token 数量 */
  tokens: number;
  /** 时间戳 */
  timestamp: number;
  /** 关联的工具名称（role=tool 时有效） */
  toolName?: string;
  /** 关联的模型名称 */
  model?: string;
}

/** API 调用记录 */
export interface ApiCallRecord {
  /** 时间戳 */
  timestamp: number;
  /** 模型名称 */
  model: string;
  /** Prompt tokens */
  promptTokens: number;
  /** Completion tokens */
  completionTokens: number;
  /** 总 tokens */
  totalTokens: number;
  /** 是否包含工具调用 */
  hasToolCalls: boolean;
}

/** 按角色统计 */
export interface RoleStats {
  role: MessageRole;
  totalTokens: number;
  messageCount: number;
  avgTokensPerMessage: number;
  /** 占总 token 的百分比 */
  percentage: number;
}

/** 按工具统计 */
export interface ToolTokenStats {
  toolName: string;
  totalTokens: number;
  callCount: number;
  avgTokensPerCall: number;
  /** 占工具总 token 的百分比 */
  percentage: number;
}

/** 按模型统计 */
export interface ModelStats {
  model: string;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  callCount: number;
  avgTokensPerCall: number;
}

/** 趋势数据点 */
export interface TrendPoint {
  /** 时间窗口标识（如 "第1轮", "第2轮"） */
  label: string;
  /** 该轮的 prompt tokens */
  promptTokens: number;
  /** 该轮的 completion tokens */
  completionTokens: number;
  /** 该轮的总 tokens */
  totalTokens: number;
  /** 累计 tokens */
  cumulativeTokens: number;
}

/** 预算状态 */
export interface BudgetStatus {
  /** 已使用 token 数 */
  used: number;
  /** 预算总量 */
  budget: number;
  /** 使用百分比 */
  percentage: number;
  /** 预警级别 */
  level: 'normal' | 'warning' | 'critical' | 'exceeded';
  /** 预警消息（如有） */
  message?: string;
}

/** 完整分析报告 */
export interface TokenAnalyticsReport {
  /** 汇总信息 */
  summary: {
    totalTokens: number;
    totalPromptTokens: number;
    totalCompletionTokens: number;
    totalApiCalls: number;
    totalMessages: number;
    sessionDurationMs: number;
    tokensPerMinute: number;
  };
  /** 按角色统计 */
  byRole: RoleStats[];
  /** 按工具统计 (top 10) */
  byTool: ToolTokenStats[];
  /** 按模型统计 */
  byModel: ModelStats[];
  /** 使用趋势 */
  trend: TrendPoint[];
  /** 预算状态 */
  budget?: BudgetStatus;
}

// ── Token 分析器 ─────────────────────────────────────────────

export class TokenAnalytics {
  /** 消息级别记录 */
  private messageRecords: MessageTokenRecord[] = [];
  /** API 调用级别记录 */
  private apiCallRecords: ApiCallRecord[] = [];
  /** 会话起始时间 */
  private sessionStartTime: number = Date.now();
  /** token 预算（可选） */
  private tokenBudget: number | null = null;
  /** 预警阈值 */
  private warningThreshold = 0.75;
  private criticalThreshold = 0.90;
  /** 日志 */
  private logger: StructuredLogger;

  constructor(options?: {
    tokenBudget?: number;
    warningThreshold?: number;
    criticalThreshold?: number;
  }) {
    this.tokenBudget = options?.tokenBudget ?? null;
    if (options?.warningThreshold) this.warningThreshold = options.warningThreshold;
    if (options?.criticalThreshold) this.criticalThreshold = options.criticalThreshold;
    this.logger = getLogger('TokenAnalytics');
  }

  // ── 记录 API ────────────────────────────────────────────────

  /** 记录一条消息的 token 数 */
  recordMessage(role: MessageRole, tokens: number, toolName?: string, model?: string): void {
    this.messageRecords.push({
      role,
      tokens,
      timestamp: Date.now(),
      toolName,
      model,
    });
  }

  /** 记录一次 API 调用 */
  recordApiCall(
    model: string,
    promptTokens: number,
    completionTokens: number,
    hasToolCalls = false,
  ): void {
    this.apiCallRecords.push({
      timestamp: Date.now(),
      model,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      hasToolCalls,
    });

    // 检查预算预警
    this.checkBudget();
  }

  /** 设置 token 预算 */
  setBudget(budget: number): void {
    this.tokenBudget = budget;
  }

  // ── 查询 API ────────────────────────────────────────────────

  /** 按角色统计 */
  getStatsByRole(): RoleStats[] {
    const roleMap = new Map<MessageRole, { tokens: number; count: number }>();

    for (const record of this.messageRecords) {
      const existing = roleMap.get(record.role) ?? { tokens: 0, count: 0 };
      existing.tokens += record.tokens;
      existing.count += 1;
      roleMap.set(record.role, existing);
    }

    const totalTokens = Array.from(roleMap.values()).reduce((sum, v) => sum + v.tokens, 0);

    return Array.from(roleMap.entries()).map(([role, data]) => ({
      role,
      totalTokens: data.tokens,
      messageCount: data.count,
      avgTokensPerMessage: data.count > 0 ? Math.round(data.tokens / data.count) : 0,
      percentage: totalTokens > 0 ? Math.round((data.tokens / totalTokens) * 10000) / 100 : 0,
    })).sort((a, b) => b.totalTokens - a.totalTokens);
  }

  /** 按工具统计（仅 role=tool 的记录） */
  getStatsByTool(): ToolTokenStats[] {
    const toolMap = new Map<string, { tokens: number; count: number }>();

    for (const record of this.messageRecords) {
      if (record.role !== 'tool' || !record.toolName) continue;
      const existing = toolMap.get(record.toolName) ?? { tokens: 0, count: 0 };
      existing.tokens += record.tokens;
      existing.count += 1;
      toolMap.set(record.toolName, existing);
    }

    const totalToolTokens = Array.from(toolMap.values()).reduce((sum, v) => sum + v.tokens, 0);

    return Array.from(toolMap.entries())
      .map(([toolName, data]) => ({
        toolName,
        totalTokens: data.tokens,
        callCount: data.count,
        avgTokensPerCall: data.count > 0 ? Math.round(data.tokens / data.count) : 0,
        percentage: totalToolTokens > 0
          ? Math.round((data.tokens / totalToolTokens) * 10000) / 100
          : 0,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens)
      .slice(0, 10);
  }

  /** 按模型统计 */
  getStatsByModel(): ModelStats[] {
    const modelMap = new Map<string, {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      count: number;
    }>();

    for (const record of this.apiCallRecords) {
      const existing = modelMap.get(record.model) ?? {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        count: 0,
      };
      existing.promptTokens += record.promptTokens;
      existing.completionTokens += record.completionTokens;
      existing.totalTokens += record.totalTokens;
      existing.count += 1;
      modelMap.set(record.model, existing);
    }

    return Array.from(modelMap.entries()).map(([model, data]) => ({
      model,
      totalPromptTokens: data.promptTokens,
      totalCompletionTokens: data.completionTokens,
      totalTokens: data.totalTokens,
      callCount: data.count,
      avgTokensPerCall: data.count > 0 ? Math.round(data.totalTokens / data.count) : 0,
    })).sort((a, b) => b.totalTokens - a.totalTokens);
  }

  /**
   * 获取使用趋势
   *
   * 将 API 调用按时间分组（每 N 次调用为一轮），展示 token 消耗变化。
   */
  getTrend(groupSize = 5): TrendPoint[] {
    if (this.apiCallRecords.length === 0) return [];

    const points: TrendPoint[] = [];
    let cumulative = 0;

    for (let i = 0; i < this.apiCallRecords.length; i += groupSize) {
      const group = this.apiCallRecords.slice(i, i + groupSize);
      const promptTokens = group.reduce((sum, r) => sum + r.promptTokens, 0);
      const completionTokens = group.reduce((sum, r) => sum + r.completionTokens, 0);
      const totalTokens = promptTokens + completionTokens;
      cumulative += totalTokens;

      const roundNumber = Math.floor(i / groupSize) + 1;
      points.push({
        label: `第${roundNumber}轮`,
        promptTokens,
        completionTokens,
        totalTokens,
        cumulativeTokens: cumulative,
      });
    }

    return points;
  }

  /** 获取预算状态 */
  getBudgetStatus(): BudgetStatus | null {
    if (this.tokenBudget === null) return null;

    const used = this.apiCallRecords.reduce((sum, r) => sum + r.totalTokens, 0);
    const percentage = used / this.tokenBudget;

    let level: BudgetStatus['level'] = 'normal';
    let message: string | undefined;

    if (percentage >= 1.0) {
      level = 'exceeded';
      message = `已超出 token 预算 (${this.formatTokens(used)} / ${this.formatTokens(this.tokenBudget)})`;
    } else if (percentage >= this.criticalThreshold) {
      level = 'critical';
      message = `token 使用接近上限 (${Math.round(percentage * 100)}%)，剩余约 ${this.formatTokens(this.tokenBudget - used)}`;
    } else if (percentage >= this.warningThreshold) {
      level = 'warning';
      message = `token 使用已达 ${Math.round(percentage * 100)}%`;
    }

    return {
      used,
      budget: this.tokenBudget,
      percentage: Math.round(percentage * 10000) / 100,
      level,
      message,
    };
  }

  /** 生成完整分析报告 */
  generateReport(): TokenAnalyticsReport {
    const totalPromptTokens = this.apiCallRecords.reduce((sum, r) => sum + r.promptTokens, 0);
    const totalCompletionTokens = this.apiCallRecords.reduce((sum, r) => sum + r.completionTokens, 0);
    const totalTokens = totalPromptTokens + totalCompletionTokens;
    const sessionDurationMs = Date.now() - this.sessionStartTime;
    const minutes = sessionDurationMs / 60_000;

    return {
      summary: {
        totalTokens,
        totalPromptTokens,
        totalCompletionTokens,
        totalApiCalls: this.apiCallRecords.length,
        totalMessages: this.messageRecords.length,
        sessionDurationMs,
        tokensPerMinute: minutes > 0 ? Math.round(totalTokens / minutes) : 0,
      },
      byRole: this.getStatsByRole(),
      byTool: this.getStatsByTool(),
      byModel: this.getStatsByModel(),
      trend: this.getTrend(),
      budget: this.getBudgetStatus() ?? undefined,
    };
  }

  /**
   * 格式化分析报告为 Markdown
   */
  formatReport(): string {
    const report = this.generateReport();
    const lines: string[] = [];

    // ── 汇总 ──
    lines.push('## Token 使用分析');
    lines.push('');
    lines.push('### 汇总');
    lines.push(`- **总 Token**: ${this.formatTokens(report.summary.totalTokens)}`);
    lines.push(`  - Prompt: ${this.formatTokens(report.summary.totalPromptTokens)} (${this.pct(report.summary.totalPromptTokens, report.summary.totalTokens)})`);
    lines.push(`  - Completion: ${this.formatTokens(report.summary.totalCompletionTokens)} (${this.pct(report.summary.totalCompletionTokens, report.summary.totalTokens)})`);
    lines.push(`- **API 调用**: ${report.summary.totalApiCalls} 次`);
    lines.push(`- **消息数**: ${report.summary.totalMessages} 条`);
    lines.push(`- **会话时长**: ${this.formatDuration(report.summary.sessionDurationMs)}`);
    lines.push(`- **速率**: ${this.formatTokens(report.summary.tokensPerMinute)} tokens/分钟`);
    lines.push('');

    // ── 按角色 ──
    if (report.byRole.length > 0) {
      lines.push('### 按角色分布');
      lines.push('| 角色 | Token 数 | 消息数 | 平均/条 | 占比 |');
      lines.push('|------|----------|--------|---------|------|');
      for (const r of report.byRole) {
        const roleLabel = this.roleLabel(r.role);
        lines.push(`| ${roleLabel} | ${this.formatTokens(r.totalTokens)} | ${r.messageCount} | ${this.formatTokens(r.avgTokensPerMessage)} | ${r.percentage}% |`);
      }
      lines.push('');
    }

    // ── 按工具 ──
    if (report.byTool.length > 0) {
      lines.push('### 工具 Token 消耗 Top 10');
      lines.push('| 工具 | Token 数 | 调用次数 | 平均/次 | 占比 |');
      lines.push('|------|----------|----------|---------|------|');
      for (const t of report.byTool) {
        lines.push(`| ${t.toolName} | ${this.formatTokens(t.totalTokens)} | ${t.callCount} | ${this.formatTokens(t.avgTokensPerCall)} | ${t.percentage}% |`);
      }
      lines.push('');
    }

    // ── 按模型 ──
    if (report.byModel.length > 0) {
      lines.push('### 按模型分布');
      lines.push('| 模型 | Prompt | Completion | 总计 | 调用次数 |');
      lines.push('|------|--------|------------|------|----------|');
      for (const m of report.byModel) {
        lines.push(`| ${m.model} | ${this.formatTokens(m.totalPromptTokens)} | ${this.formatTokens(m.totalCompletionTokens)} | ${this.formatTokens(m.totalTokens)} | ${m.callCount} |`);
      }
      lines.push('');
    }

    // ── 趋势 ──
    if (report.trend.length > 1) {
      lines.push('### 使用趋势');
      lines.push('| 轮次 | Prompt | Completion | 总计 | 累计 |');
      lines.push('|------|--------|------------|------|------|');
      for (const p of report.trend) {
        lines.push(`| ${p.label} | ${this.formatTokens(p.promptTokens)} | ${this.formatTokens(p.completionTokens)} | ${this.formatTokens(p.totalTokens)} | ${this.formatTokens(p.cumulativeTokens)} |`);
      }
      lines.push('');

      // 趋势分析
      if (report.trend.length >= 3) {
        const recent = report.trend.slice(-3);
        const first = recent[0].totalTokens;
        const last = recent[recent.length - 1].totalTokens;
        if (last > first * 1.5) {
          lines.push('⚠️ **Token 消耗呈上升趋势**，可能是上下文窗口增长导致。考虑使用 `/compact` 压缩上下文。');
        } else if (last < first * 0.7) {
          lines.push('✅ Token 消耗趋势平稳或下降。');
        } else {
          lines.push('📊 Token 消耗趋势平稳。');
        }
        lines.push('');
      }
    }

    // ── 预算 ──
    if (report.budget) {
      lines.push('### 预算状态');
      const icons: Record<string, string> = {
        normal: '🟢', warning: '🟡', critical: '🔴', exceeded: '⛔',
      };
      lines.push(`${icons[report.budget.level]} ${this.formatTokens(report.budget.used)} / ${this.formatTokens(report.budget.budget)} (${report.budget.percentage}%)`);
      if (report.budget.message) {
        lines.push(`> ${report.budget.message}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  /** 重置所有记录 */
  reset(): void {
    this.messageRecords = [];
    this.apiCallRecords = [];
    this.sessionStartTime = Date.now();
  }

  // ── 内部方法 ────────────────────────────────────────────────

  private checkBudget(): void {
    const status = this.getBudgetStatus();
    if (!status) return;

    if (status.level === 'exceeded') {
      this.logger.warn(`Token 预算已超出: ${status.message}`);
    } else if (status.level === 'critical') {
      this.logger.warn(`Token 预算预警: ${status.message}`);
    }
  }

  private formatTokens(n: number): string {
    return n.toLocaleString('en-US');
  }

  private formatDuration(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
  }

  private pct(part: number, total: number): string {
    if (total === 0) return '0%';
    return `${Math.round((part / total) * 100)}%`;
  }

  private roleLabel(role: MessageRole): string {
    const labels: Record<MessageRole, string> = {
      user: '👤 用户',
      assistant: '🤖 助手',
      system: '⚙️ 系统',
      tool: '🔧 工具',
    };
    return labels[role] ?? role;
  }
}
