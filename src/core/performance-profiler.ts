/**
 * 性能 Profiler
 *
 * 追踪和分析 Agent 运行过程中的各项性能指标：
 * - 工具执行耗时统计（每工具的 P50/P95/avg）
 * - LLM 调用延迟和 token 吞吐量
 * - 整体 Agent 循环耗时
 *
 * 通过 /perf 命令展示性能报告。
 */

import chalk from 'chalk';

/** 单次性能记录 */
interface PerfRecord {
  /** 记录类型 */
  type: 'tool' | 'llm' | 'loop';
  /** 名称（工具名 / 模型名 / 'agent-loop'） */
  name: string;
  /** 耗时（毫秒） */
  durationMs: number;
  /** 时间戳 */
  timestamp: number;
  /** 额外元数据 */
  metadata?: Record<string, unknown>;
}

/** 统计摘要 */
export interface PerfStats {
  count: number;
  totalMs: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p50Ms: number;
  p95Ms: number;
}

/**
 * 计算百分位数
 */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil(sorted.length * p / 100) - 1;
  return sorted[Math.max(0, idx)];
}

/**
 * 性能 Profiler
 */
export class PerformanceProfiler {
  private records: PerfRecord[] = [];
  private maxRecords: number;

  constructor(options?: { maxRecords?: number }) {
    this.maxRecords = options?.maxRecords ?? 5000;
  }

  /**
   * 记录工具执行耗时
   */
  recordToolExecution(toolName: string, durationMs: number, metadata?: Record<string, unknown>): void {
    this.addRecord({ type: 'tool', name: toolName, durationMs, timestamp: Date.now(), metadata });
  }

  /**
   * 记录 LLM 调用耗时
   */
  recordLLMCall(model: string, durationMs: number, metadata?: Record<string, unknown>): void {
    this.addRecord({ type: 'llm', name: model, durationMs, timestamp: Date.now(), metadata });
  }

  /**
   * 记录 Agent Loop 单轮耗时
   */
  recordLoopIteration(durationMs: number, metadata?: Record<string, unknown>): void {
    this.addRecord({ type: 'loop', name: 'agent-loop', durationMs, timestamp: Date.now(), metadata });
  }

  /**
   * 获取指定类型和名称的统计摘要
   */
  getStats(type?: 'tool' | 'llm' | 'loop', name?: string): PerfStats {
    let filtered = this.records;
    if (type) filtered = filtered.filter((r) => r.type === type);
    if (name) filtered = filtered.filter((r) => r.name === name);

    if (filtered.length === 0) {
      return { count: 0, totalMs: 0, avgMs: 0, minMs: 0, maxMs: 0, p50Ms: 0, p95Ms: 0 };
    }

    const durations = filtered.map((r) => r.durationMs).sort((a, b) => a - b);
    const totalMs = durations.reduce((sum, d) => sum + d, 0);

    return {
      count: durations.length,
      totalMs,
      avgMs: Math.round(totalMs / durations.length),
      minMs: durations[0],
      maxMs: durations[durations.length - 1],
      p50Ms: percentile(durations, 50),
      p95Ms: percentile(durations, 95),
    };
  }

  /**
   * 获取所有工具的统计摘要
   */
  getToolStats(): Map<string, PerfStats> {
    const toolNames = new Set(
      this.records.filter((r) => r.type === 'tool').map((r) => r.name),
    );
    const result = new Map<string, PerfStats>();
    for (const name of toolNames) {
      result.set(name, this.getStats('tool', name));
    }
    return result;
  }

  /**
   * 获取所有 LLM 模型的统计摘要
   */
  getLLMStats(): Map<string, PerfStats> {
    const models = new Set(
      this.records.filter((r) => r.type === 'llm').map((r) => r.name),
    );
    const result = new Map<string, PerfStats>();
    for (const name of models) {
      result.set(name, this.getStats('llm', name));
    }
    return result;
  }

  /**
   * 格式化性能报告
   */
  formatReport(): string {
    const lines: string[] = [];
    lines.push(chalk.bold('\n  ⚡ 性能分析报告\n'));

    // ── LLM 调用统计 ──
    const llmStats = this.getLLMStats();
    if (llmStats.size > 0) {
      lines.push(chalk.bold.cyan('  LLM 调用:'));
      for (const [model, stats] of llmStats) {
        lines.push(
          `    ${chalk.cyan(model.padEnd(25))} ` +
          `${chalk.dim('调用:')} ${String(stats.count).padStart(3)} ` +
          `${chalk.dim('avg:')} ${this.fmtMs(stats.avgMs)} ` +
          `${chalk.dim('P50:')} ${this.fmtMs(stats.p50Ms)} ` +
          `${chalk.dim('P95:')} ${this.fmtMs(stats.p95Ms)} ` +
          `${chalk.dim('max:')} ${this.fmtMs(stats.maxMs)}`,
        );
      }
      lines.push('');
    }

    // ── 工具执行统计 ──
    const toolStats = this.getToolStats();
    if (toolStats.size > 0) {
      lines.push(chalk.bold.cyan('  工具执行:'));
      // 按平均耗时降序排列
      const sorted = [...toolStats.entries()].sort((a, b) => b[1].avgMs - a[1].avgMs);
      for (const [toolName, stats] of sorted) {
        const bar = this.miniBar(stats.avgMs, 5000); // 5秒为满
        lines.push(
          `    ${chalk.cyan(toolName.padEnd(25))} ` +
          `${chalk.dim('调用:')} ${String(stats.count).padStart(3)} ` +
          `${chalk.dim('avg:')} ${this.fmtMs(stats.avgMs)} ` +
          `${bar} ` +
          `${chalk.dim('P95:')} ${this.fmtMs(stats.p95Ms)}`,
        );
      }
      lines.push('');
    }

    // ── Agent Loop 统计 ──
    const loopStats = this.getStats('loop');
    if (loopStats.count > 0) {
      lines.push(chalk.bold.cyan('  Agent Loop:'));
      lines.push(
        `    ${chalk.dim('总轮次:')} ${loopStats.count}  ` +
        `${chalk.dim('平均耗时:')} ${this.fmtMs(loopStats.avgMs)}  ` +
        `${chalk.dim('总耗时:')} ${this.fmtMs(loopStats.totalMs)}`,
      );
      lines.push('');
    }

    if (llmStats.size === 0 && toolStats.size === 0 && loopStats.count === 0) {
      lines.push(chalk.dim('  暂无性能数据（开始对话后会自动记录）'));
      lines.push('');
    }

    return lines.join('\n');
  }

  /** 清空所有记录 */
  clear(): void {
    this.records = [];
  }

  /** 获取记录数量 */
  get recordCount(): number {
    return this.records.length;
  }

  /** 添加记录（带容量限制） */
  private addRecord(record: PerfRecord): void {
    this.records.push(record);
    if (this.records.length > this.maxRecords) {
      this.records = this.records.slice(-this.maxRecords);
    }
  }

  /** 格式化毫秒 */
  private fmtMs(ms: number): string {
    if (ms < 1000) return `${ms}ms`.padStart(7);
    return `${(ms / 1000).toFixed(1)}s`.padStart(7);
  }

  /** 迷你柱状图 */
  private miniBar(value: number, max: number): string {
    const width = 8;
    const filled = Math.round(Math.min(value / max, 1) * width);
    const bar = '█'.repeat(filled) + '░'.repeat(width - filled);
    // 颜色：绿 < 50%，黄 < 80%，红 >= 80%
    const ratio = value / max;
    if (ratio < 0.5) return chalk.green(bar);
    if (ratio < 0.8) return chalk.yellow(bar);
    return chalk.red(bar);
  }
}
