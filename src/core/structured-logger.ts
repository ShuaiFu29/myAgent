/* eslint-disable no-console */
/**
 * 结构化日志系统
 *
 * 提供统一的日志记录接口，支持多个日志级别和输出目标。
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/** 日志级别 */
export enum LogLevel {
  DEBUG = 'DEBUG',
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR',
}

/** 日志条目 */
export interface LogEntry {
  timestamp: number;
  level: LogLevel;
  module: string;
  message: string;
  data?: Record<string, unknown>;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

/** 日志输出目标 */
export interface LogTarget {
  write(entry: LogEntry): void;
}

/**
 * 控制台日志输出
 */
export class ConsoleLogTarget implements LogTarget {
  private colors = {
    [LogLevel.DEBUG]: '\x1b[36m', // 青色
    [LogLevel.INFO]: '\x1b[32m', // 绿色
    [LogLevel.WARN]: '\x1b[33m', // 黄色
    [LogLevel.ERROR]: '\x1b[31m', // 红色
  };
  private reset = '\x1b[0m';

  write(entry: LogEntry): void {
    const color = this.colors[entry.level];
    const timestamp = new Date(entry.timestamp).toISOString();
    const prefix = `${color}[${timestamp}] [${entry.level}] [${entry.module}]${this.reset}`;

    let output = `${prefix} ${entry.message}`;

    if (entry.data && Object.keys(entry.data).length > 0) {
      output += ` ${JSON.stringify(entry.data)}`;
    }

    if (entry.error) {
      output += `\n  Error: ${entry.error.name}: ${entry.error.message}`;
      if (entry.error.stack) {
        output += `\n${entry.error.stack}`;
      }
    }

    if (entry.level === LogLevel.ERROR) {
      console.error(output);
    } else if (entry.level === LogLevel.WARN) {
      console.warn(output);
    } else {
      console.log(output);
    }
  }
}

/**
 * 文件日志输出
 */
export class FileLogTarget implements LogTarget {
  private filePath: string;
  private maxFileSize: number;
  private maxBackups: number;

  constructor(filePath: string, options?: {
    maxFileSize?: number; // 默认 10MB
    maxBackups?: number; // 默认 5 个备份
  }) {
    this.filePath = filePath;
    this.maxFileSize = options?.maxFileSize ?? 10 * 1024 * 1024;
    this.maxBackups = options?.maxBackups ?? 5;

    // 确保目录存在
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  write(entry: LogEntry): void {
    const line = this.formatEntry(entry);

    try {
      // 检查文件大小，如果超过限制则轮转
      if (fs.existsSync(this.filePath)) {
        const stats = fs.statSync(this.filePath);
        if (stats.size > this.maxFileSize) {
          this.rotateFile();
        }
      }

      fs.appendFileSync(this.filePath, line + '\n', 'utf-8');
    } catch (error) {
      console.error(`Failed to write log file: ${(error as Error).message}`);
    }
  }

  private formatEntry(entry: LogEntry): string {
    const timestamp = new Date(entry.timestamp).toISOString();
    let line = `[${timestamp}] [${entry.level}] [${entry.module}] ${entry.message}`;

    if (entry.data && Object.keys(entry.data).length > 0) {
      line += ` ${JSON.stringify(entry.data)}`;
    }

    if (entry.error) {
      line += ` | Error: ${entry.error.name}: ${entry.error.message}`;
      if (entry.error.stack) {
        line += `\n${entry.error.stack}`;
      }
    }

    return line;
  }

  private rotateFile(): void {
    const dir = path.dirname(this.filePath);
    const basename = path.basename(this.filePath);
    const ext = path.extname(basename);
    const name = path.basename(basename, ext);

    // 删除最旧的备份
    const oldestBackup = path.join(dir, `${name}.${this.maxBackups}${ext}`);
    if (fs.existsSync(oldestBackup)) {
      fs.unlinkSync(oldestBackup);
    }

    // 轮转备份文件
    for (let i = this.maxBackups - 1; i >= 1; i--) {
      const oldPath = path.join(dir, `${name}.${i}${ext}`);
      const newPath = path.join(dir, `${name}.${i + 1}${ext}`);
      if (fs.existsSync(oldPath)) {
        fs.renameSync(oldPath, newPath);
      }
    }

    // 重命名当前文件
    const backupPath = path.join(dir, `${name}.1${ext}`);
    fs.renameSync(this.filePath, backupPath);
  }
}

/**
 * 内存日志输出（用于测试）
 */
export class MemoryLogTarget implements LogTarget {
  private entries: LogEntry[] = [];
  private maxSize: number;

  constructor(maxSize: number = 1000) {
    this.maxSize = maxSize;
  }

  write(entry: LogEntry): void {
    this.entries.push(entry);
    if (this.entries.length > this.maxSize) {
      this.entries.shift();
    }
  }

  getEntries(): LogEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries = [];
  }
}

/**
 * 结构化日志记录器
 *
 * 特性：
 * - 多个日志级别
 * - 多个输出目标
 * - 结构化数据支持
 * - 错误堆栈追踪
 * - 模块标识
 */
export class StructuredLogger {
  private targets: LogTarget[] = [];
  private minLevel: LogLevel = LogLevel.DEBUG;
  private module: string;

  constructor(module: string, targets?: LogTarget[]) {
    this.module = module;
    if (targets) {
      this.targets = targets;
    }
  }

  /**
   * 添加日志输出目标
   */
  addTarget(target: LogTarget): void {
    this.targets.push(target);
  }

  /**
   * 移除日志输出目标
   */
  removeTarget(target: LogTarget): void {
    const index = this.targets.indexOf(target);
    if (index > -1) {
      this.targets.splice(index, 1);
    }
  }

  /**
   * 设置最小日志级别
   */
  setMinLevel(level: LogLevel): void {
    this.minLevel = level;
  }

  /**
   * 记录日志
   */
  private log(
    level: LogLevel,
    message: string,
    data?: Record<string, unknown>,
    error?: Error,
  ): void {
    // 检查日志级别
    const levels = [LogLevel.DEBUG, LogLevel.INFO, LogLevel.WARN, LogLevel.ERROR];
    if (levels.indexOf(level) < levels.indexOf(this.minLevel)) {
      return;
    }

    const entry: LogEntry = {
      timestamp: Date.now(),
      level,
      module: this.module,
      message,
      data,
      error: error ? {
        name: error.name,
        message: error.message,
        stack: error.stack,
      } : undefined,
    };

    for (const target of this.targets) {
      try {
        target.write(entry);
      } catch (err) {
        console.error(`Failed to write log: ${(err as Error).message}`);
      }
    }
  }

  /**
   * 调试日志
   */
  debug(message: string, data?: Record<string, unknown>): void {
    this.log(LogLevel.DEBUG, message, data);
  }

  /**
   * 信息日志
   */
  info(message: string, data?: Record<string, unknown>): void {
    this.log(LogLevel.INFO, message, data);
  }

  /**
   * 警告日志
   */
  warn(message: string, data?: Record<string, unknown>, error?: Error): void {
    this.log(LogLevel.WARN, message, data, error);
  }

  /**
   * 错误日志
   */
  error(message: string, error?: Error, data?: Record<string, unknown>): void {
    this.log(LogLevel.ERROR, message, data, error);
  }

  /**
   * 创建子日志记录器
   */
  createChild(submodule: string): StructuredLogger {
    const child = new StructuredLogger(`${this.module}:${submodule}`, this.targets);
    child.setMinLevel(this.minLevel);
    return child;
  }
}

/**
 * 全局日志管理器
 */
export class LogManager {
  private static instance: LogManager;
  private loggers: Map<string, StructuredLogger> = new Map();
  private targets: LogTarget[] = [];

  private constructor() {}

  /**
   * 获取全局日志管理器实例
   */
  static getInstance(): LogManager {
    if (!LogManager.instance) {
      LogManager.instance = new LogManager();
    }
    return LogManager.instance;
  }

  /**
   * 添加全局日志输出目标
   */
  addTarget(target: LogTarget): void {
    this.targets.push(target);
    // 更新所有已创建的日志记录器
    for (const logger of this.loggers.values()) {
      logger.addTarget(target);
    }
  }

  /**
   * 获取或创建日志记录器
   */
  getLogger(module: string): StructuredLogger {
    if (!this.loggers.has(module)) {
      const logger = new StructuredLogger(module, [...this.targets]);
      this.loggers.set(module, logger);
    }
    return this.loggers.get(module)!;
  }

  /**
   * 设置全局最小日志级别
   */
  setMinLevel(level: LogLevel): void {
    for (const logger of this.loggers.values()) {
      logger.setMinLevel(level);
    }
  }

  /**
   * 初始化全局日志系统
   *
   * 在应用启动时调用一次，配置日志输出目标和级别。
   * 默认将日志写入 ~/.my-agent/logs/agent.log。
   *
   * @param options.level - 最小日志级别，默认 INFO
   * @param options.enableConsole - 是否同时输出到控制台（调试用），默认 false
   * @param options.logDir - 日志目录，默认 ~/.my-agent/logs
   */
  initialize(options?: {
    level?: LogLevel;
    enableConsole?: boolean;
    logDir?: string;
  }): void {
    const logDir = options?.logDir ?? path.join(os.homedir(), '.my-agent', 'logs');
    const logFile = path.join(logDir, 'agent.log');

    // 文件日志（始终启用）
    this.addTarget(new FileLogTarget(logFile, {
      maxFileSize: 5 * 1024 * 1024, // 5MB
      maxBackups: 3,
    }));

    // 控制台日志（可选，仅调试时启用）
    if (options?.enableConsole) {
      this.addTarget(new ConsoleLogTarget());
    }

    // 设置全局日志级别
    if (options?.level) {
      this.setMinLevel(options.level);
    }
  }
}

/**
 * 便捷函数：获取指定模块的 Logger 实例
 *
 * @example
 * ```ts
 * import { getLogger } from './structured-logger.js';
 * const logger = getLogger('AgentLoop');
 * logger.info('Agent loop started', { model: 'gpt-4o' });
 * ```
 */
export function getLogger(module: string): StructuredLogger {
  return LogManager.getInstance().getLogger(module);
}
