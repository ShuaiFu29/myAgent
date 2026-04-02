/**
 * 审计日志系统
 *
 * 记录所有工具操作、LLM 调用、权限决策等关键事件，
 * 支持持久化到 ~/.my-agent/audit.log。
 *
 * 用途：
 * - 安全审计：回溯所有文件修改、命令执行操作
 * - 问题排查：追踪 Agent 决策链路
 * - 合规记录：记录权限授予和拒绝
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import chalk from 'chalk';

/** 审计事件类型 */
export type AuditEventType =
  | 'tool_execute'
  | 'tool_error'
  | 'tool_fallback'
  | 'llm_call'
  | 'permission_grant'
  | 'permission_deny'
  | 'session_start'
  | 'session_end'
  | 'config_change';

/** 审计事件 */
export interface AuditEvent {
  /** 事件时间戳 */
  timestamp: string;
  /** 事件类型 */
  type: AuditEventType;
  /** 事件描述 */
  description: string;
  /** 额外数据 */
  metadata?: Record<string, unknown>;
}

/** 审计日志配置 */
export interface AuditLoggerConfig {
  /** 日志文件路径（默认 ~/.my-agent/audit.log） */
  logFile?: string;
  /** 最大日志文件大小（字节，默认 5MB） */
  maxFileSize?: number;
  /** 是否启用持久化（默认 true） */
  persist?: boolean;
  /** 内存中保留的最大事件数（默认 1000） */
  maxMemoryEvents?: number;
}

/**
 * 审计日志管理器
 */
export class AuditLogger {
  private events: AuditEvent[] = [];
  private logFile: string;
  private maxFileSize: number;
  private persist: boolean;
  private maxMemoryEvents: number;
  private writeStream: fs.WriteStream | null = null;

  constructor(config?: AuditLoggerConfig) {
    const configDir = path.join(os.homedir(), '.my-agent');
    this.logFile = config?.logFile ?? path.join(configDir, 'audit.log');
    this.maxFileSize = config?.maxFileSize ?? 5 * 1024 * 1024; // 5MB
    this.persist = config?.persist ?? true;
    this.maxMemoryEvents = config?.maxMemoryEvents ?? 1000;

    if (this.persist) {
      try {
        const dir = path.dirname(this.logFile);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        // 检查文件大小，超过则轮转
        this.rotateIfNeeded();
        this.writeStream = fs.createWriteStream(this.logFile, { flags: 'a' });
      } catch {
        // 初始化失败不阻塞
        this.persist = false;
      }
    }
  }

  /**
   * 记录审计事件
   */
  log(type: AuditEventType, description: string, metadata?: Record<string, unknown>): void {
    const event: AuditEvent = {
      timestamp: new Date().toISOString(),
      type,
      description,
      metadata,
    };

    // 内存存储
    this.events.push(event);
    if (this.events.length > this.maxMemoryEvents) {
      this.events = this.events.slice(-this.maxMemoryEvents);
    }

    // 持久化
    if (this.persist && this.writeStream) {
      const line = JSON.stringify(event) + '\n';
      this.writeStream.write(line);
    }
  }

  /**
   * 记录工具执行
   */
  logToolExecution(toolName: string, params: Record<string, unknown>, durationMs: number, success: boolean): void {
    this.log('tool_execute', `${toolName} (${durationMs}ms, ${success ? '成功' : '失败'})`, {
      tool: toolName,
      durationMs,
      success,
      // 只记录关键参数，不记录大内容
      params: this.sanitizeParams(params),
    });
  }

  /**
   * 记录 LLM 调用
   */
  logLLMCall(model: string, promptTokens: number, completionTokens: number, durationMs: number): void {
    this.log('llm_call', `${model} (${promptTokens}+${completionTokens} tokens, ${durationMs}ms)`, {
      model,
      promptTokens,
      completionTokens,
      durationMs,
    });
  }

  /**
   * 记录权限决策
   */
  logPermission(toolName: string, granted: boolean, reason?: string): void {
    this.log(
      granted ? 'permission_grant' : 'permission_deny',
      `${toolName}: ${granted ? '已授权' : '已拒绝'}${reason ? ' - ' + reason : ''}`,
      { tool: toolName, granted },
    );
  }

  /**
   * 获取最近的审计事件
   */
  getRecentEvents(count: number = 50, type?: AuditEventType): AuditEvent[] {
    let filtered = this.events;
    if (type) filtered = filtered.filter((e) => e.type === type);
    return filtered.slice(-count);
  }

  /**
   * 获取事件统计
   */
  getStats(): Record<AuditEventType, number> {
    const stats = {} as Record<AuditEventType, number>;
    for (const event of this.events) {
      stats[event.type] = (stats[event.type] ?? 0) + 1;
    }
    return stats;
  }

  /**
   * 格式化审计报告
   */
  formatReport(count: number = 20): string {
    const lines: string[] = [];
    lines.push(chalk.bold('\n  📋 审计日志\n'));

    // 统计摘要
    const stats = this.getStats();
    const statEntries = Object.entries(stats);
    if (statEntries.length > 0) {
      lines.push(chalk.bold.cyan('  事件统计:'));
      for (const [type, cnt] of statEntries) {
        lines.push(`    ${chalk.dim(type.padEnd(20))} ${cnt}`);
      }
      lines.push('');
    }

    // 最近事件
    const recent = this.getRecentEvents(count);
    if (recent.length > 0) {
      lines.push(chalk.bold.cyan(`  最近 ${recent.length} 条事件:`));
      for (const event of recent) {
        const time = event.timestamp.slice(11, 19); // HH:MM:SS
        const icon = this.getEventIcon(event.type);
        lines.push(`    ${chalk.dim(time)} ${icon} ${event.description}`);
      }
    } else {
      lines.push(chalk.dim('  暂无审计事件'));
    }
    lines.push('');

    return lines.join('\n');
  }

  /**
   * 关闭日志流
   */
  close(): void {
    this.writeStream?.end();
    this.writeStream = null;
  }

  /** 清除内存中的事件 */
  clear(): void {
    this.events = [];
  }

  /** 获取事件图标 */
  private getEventIcon(type: AuditEventType): string {
    const icons: Record<AuditEventType, string> = {
      tool_execute: '🔧',
      tool_error: '❌',
      tool_fallback: '🔄',
      llm_call: '🤖',
      permission_grant: '✅',
      permission_deny: '🚫',
      session_start: '▶️',
      session_end: '⏹️',
      config_change: '⚙️',
    };
    return icons[type] ?? '•';
  }

  /** 净化参数（避免记录大内容） */
  private sanitizeParams(params: Record<string, unknown>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string' && value.length > 200) {
        sanitized[key] = value.slice(0, 200) + '...(truncated)';
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  }

  /** 日志轮转 */
  private rotateIfNeeded(): void {
    try {
      if (fs.existsSync(this.logFile)) {
        const stat = fs.statSync(this.logFile);
        if (stat.size > this.maxFileSize) {
          const backupFile = this.logFile + '.1';
          // 只保留一个备份
          if (fs.existsSync(backupFile)) {
            fs.unlinkSync(backupFile);
          }
          fs.renameSync(this.logFile, backupFile);
        }
      }
    } catch {
      // 轮转失败不阻塞
    }
  }
}
