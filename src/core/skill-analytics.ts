/**
 * Skill 分析和监控模块
 * 提供执行统计、性能分析和使用趋势分析
 */

/**
 * 执行统计接口
 */
export interface ExecutionStats {
  skillId: string;
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  successRate: number;
  averageDuration: number;
  minDuration: number;
  maxDuration: number;
  lastExecutedAt?: Date;
}

/**
 * 性能指标接口
 */
export interface PerformanceMetrics {
  skillId: string;
  p50: number; // 中位数
  p95: number; // 95 百分位
  p99: number; // 99 百分位
  throughput: number; // 每秒执行数
  errorRate: number; // 错误率
}

/**
 * 使用趋势接口
 */
export interface UsageTrend {
  timestamp: Date;
  skillId: string;
  executionCount: number;
  successCount: number;
  failureCount: number;
  averageDuration: number;
}

/**
 * 执行记录接口
 */
export interface ExecutionRecord {
  id: string;
  skillId: string;
  startTime: Date;
  endTime: Date;
  duration: number;
  status: 'success' | 'failure';
  error?: string;
  inputs?: Record<string, unknown>;
  output?: unknown;
}

/**
 * Skill 分析类
 */
export class SkillAnalytics {
  private executions: ExecutionRecord[] = [];
  private trends: UsageTrend[] = [];
  private maxRecords: number;
  private trendInterval: number; // 毫秒

  constructor(maxRecords: number = 10000, trendInterval: number = 60000) {
    this.maxRecords = maxRecords;
    this.trendInterval = trendInterval;
  }

  /**
   * 记录执行
   */
  public recordExecution(record: ExecutionRecord): void {
    this.executions.push(record);

    // 保持最大记录数
    if (this.executions.length > this.maxRecords) {
      this.executions.shift();
    }

    // 更新趋势
    this.updateTrends();
  }

  /**
   * 获取执行统计
   */
  public getExecutionStats(skillId: string): ExecutionStats {
    const records = this.executions.filter((r) => r.skillId === skillId);

    if (records.length === 0) {
      return {
        skillId,
        totalExecutions: 0,
        successfulExecutions: 0,
        failedExecutions: 0,
        successRate: 0,
        averageDuration: 0,
        minDuration: 0,
        maxDuration: 0,
      };
    }

    const successful = records.filter((r) => r.status === 'success');
    const durations = records.map((r) => r.duration);

    return {
      skillId,
      totalExecutions: records.length,
      successfulExecutions: successful.length,
      failedExecutions: records.length - successful.length,
      successRate: successful.length / records.length,
      averageDuration: durations.reduce((a, b) => a + b, 0) / durations.length,
      minDuration: Math.min(...durations),
      maxDuration: Math.max(...durations),
      lastExecutedAt: records[records.length - 1].endTime,
    };
  }

  /**
   * 获取性能指标
   */
  public getPerformanceMetrics(skillId: string, timeWindowMs?: number): PerformanceMetrics {
    let records = this.executions.filter((r) => r.skillId === skillId);

    // 如果指定了时间窗口，只考虑该窗口内的记录
    if (timeWindowMs) {
      const cutoffTime = Date.now() - timeWindowMs;
      records = records.filter((r) => r.startTime.getTime() > cutoffTime);
    }

    if (records.length === 0) {
      return {
        skillId,
        p50: 0,
        p95: 0,
        p99: 0,
        throughput: 0,
        errorRate: 0,
      };
    }

    const durations = records.map((r) => r.duration).sort((a, b) => a - b);
    const errorCount = records.filter((r) => r.status === 'failure').length;

    // 计算百分位数
    const p50 = durations[Math.floor(durations.length * 0.5)];
    const p95 = durations[Math.floor(durations.length * 0.95)];
    const p99 = durations[Math.floor(durations.length * 0.99)];

    // 计算吞吐量（每秒执行数）
    const timeSpan = records[records.length - 1].endTime.getTime() - records[0].startTime.getTime();
    const throughput = timeSpan > 0 ? (records.length / timeSpan) * 1000 : 0;

    return {
      skillId,
      p50,
      p95,
      p99,
      throughput,
      errorRate: errorCount / records.length,
    };
  }

  /**
   * 获取使用趋势
   */
  public getUsageTrends(skillId: string): UsageTrend[] {
    return this.trends.filter((t) => t.skillId === skillId);
  }

  /**
   * 获取所有 Skill 的统计
   */
  public getAllStats(): ExecutionStats[] {
    const skillIds = new Set(this.executions.map((r) => r.skillId));
    return Array.from(skillIds).map((skillId) => this.getExecutionStats(skillId));
  }

  /**
   * 获取排名前 N 的 Skill
   */
  public getTopSkills(
    limit: number = 10,
    sortBy: 'executions' | 'failures' | 'duration' = 'executions'
  ): ExecutionStats[] {
    const stats = this.getAllStats();

    stats.sort((a, b) => {
      switch (sortBy) {
        case 'executions':
          return b.totalExecutions - a.totalExecutions;
        case 'failures':
          return b.failedExecutions - a.failedExecutions;
        case 'duration':
          return b.averageDuration - a.averageDuration;
      }
    });

    return stats.slice(0, limit);
  }

  /**
   * 获取最慢的 Skill
   */
  public getSlowestSkills(limit: number = 10): ExecutionStats[] {
    return this.getTopSkills(limit, 'duration');
  }

  /**
   * 获取失败率最高的 Skill
   */
  public getMostFailedSkills(limit: number = 10): ExecutionStats[] {
    const stats = this.getAllStats();
    stats.sort((a, b) => b.failedExecutions - a.failedExecutions);
    return stats.slice(0, limit);
  }

  /**
   * 获取执行历史
   */
  public getExecutionHistory(
    skillId: string,
    limit: number = 100
  ): ExecutionRecord[] {
    return this.executions
      .filter((r) => r.skillId === skillId)
      .slice(-limit)
      .reverse();
  }

  /**
   * 获取错误日志
   */
  public getErrorLogs(skillId?: string, limit: number = 100): ExecutionRecord[] {
    let records = this.executions.filter((r) => r.status === 'failure');

    if (skillId) {
      records = records.filter((r) => r.skillId === skillId);
    }

    return records.slice(-limit).reverse();
  }

  /**
   * 清空数据
   */
  public clear(): void {
    this.executions = [];
    this.trends = [];
  }

  /**
   * 导出数据
   */
  public exportData(): {
    executions: ExecutionRecord[];
    trends: UsageTrend[];
  } {
    return {
      executions: [...this.executions],
      trends: [...this.trends],
    };
  }

  /**
   * 导入数据
   */
  public importData(data: { executions: ExecutionRecord[]; trends: UsageTrend[] }): void {
    this.executions = data.executions;
    this.trends = data.trends;
  }

  /**
   * 获取统计摘要
   */
  public getSummary(): {
    totalExecutions: number;
    totalSkills: number;
    successRate: number;
    averageDuration: number;
    topSkills: ExecutionStats[];
    slowestSkills: ExecutionStats[];
    mostFailedSkills: ExecutionStats[];
  } {
    const allStats = this.getAllStats();
    const totalExecutions = allStats.reduce((sum, s) => sum + s.totalExecutions, 0);
    const totalSuccessful = allStats.reduce((sum, s) => sum + s.successfulExecutions, 0);
    const totalDuration = allStats.reduce((sum, s) => sum + s.averageDuration * s.totalExecutions, 0);

    return {
      totalExecutions,
      totalSkills: allStats.length,
      successRate: totalExecutions > 0 ? totalSuccessful / totalExecutions : 0,
      averageDuration: totalExecutions > 0 ? totalDuration / totalExecutions : 0,
      topSkills: this.getTopSkills(5),
      slowestSkills: this.getSlowestSkills(5),
      mostFailedSkills: this.getMostFailedSkills(5),
    };
  }

  /**
   * 更新趋势
   */
  private updateTrends(): void {
    const now = new Date();
    const cutoffTime = now.getTime() - this.trendInterval;

    // 获取最近时间窗口内的执行
    const recentExecutions = this.executions.filter(
      (r) => r.startTime.getTime() > cutoffTime
    );

    // 按 Skill 分组
    const skillGroups = new Map<string, ExecutionRecord[]>();
    for (const record of recentExecutions) {
      if (!skillGroups.has(record.skillId)) {
        skillGroups.set(record.skillId, []);
      }
      skillGroups.get(record.skillId)!.push(record);
    }

    // 生成趋势数据
    for (const [skillId, records] of skillGroups) {
      const successful = records.filter((r) => r.status === 'success');
      const durations = records.map((r) => r.duration);

      const trend: UsageTrend = {
        timestamp: now,
        skillId,
        executionCount: records.length,
        successCount: successful.length,
        failureCount: records.length - successful.length,
        averageDuration: durations.reduce((a, b) => a + b, 0) / durations.length,
      };

      this.trends.push(trend);
    }

    // 保持最大趋势记录数
    if (this.trends.length > this.maxRecords) {
      this.trends.shift();
    }
  }
}
