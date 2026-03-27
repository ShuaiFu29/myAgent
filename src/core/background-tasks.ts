/**
 * 后台任务管理器
 *
 * 支持将长时间运行的 shell 命令放到后台执行，
 * 完成后通过回调通知结果。用户可随时查看任务状态。
 */

import { exec, type ChildProcess } from 'node:child_process';

/** 任务状态 */
export type TaskStatus = 'running' | 'completed' | 'failed' | 'timeout';

/** 后台任务 */
export interface BackgroundTask {
  id: number;
  command: string;
  cwd: string;
  status: TaskStatus;
  /** 提交时间 */
  startedAt: Date;
  /** 完成时间 */
  completedAt?: Date;
  /** 命令输出 */
  output?: string;
  /** 退出码 */
  exitCode?: number | null;
  /** 子进程引用（运行中） */
  process?: ChildProcess;
}

/** 任务完成时的回调 */
export type TaskCompleteCallback = (task: BackgroundTask) => void;

/** 最大输出长度 */
const MAX_OUTPUT_LENGTH = 50_000;

export class BackgroundTaskManager {
  private tasks = new Map<number, BackgroundTask>();
  private nextId = 1;
  private onComplete?: TaskCompleteCallback;

  /**
   * 设置任务完成回调
   * 当后台任务完成（成功或失败）时调用
   */
  setOnComplete(callback: TaskCompleteCallback): void {
    this.onComplete = callback;
  }

  /**
   * 提交一个后台命令
   *
   * @returns 任务 ID
   */
  submit(command: string, cwd: string, timeout: number = 300_000): number {
    const id = this.nextId++;
    const task: BackgroundTask = {
      id,
      command,
      cwd,
      status: 'running',
      startedAt: new Date(),
    };

    const childProcess = exec(
      command,
      {
        cwd,
        timeout,
        maxBuffer: 10 * 1024 * 1024,
        env: { ...process.env, FORCE_COLOR: '0' },
      },
      (error, stdout, stderr) => {
        let output = '';
        if (stdout) output += stdout;
        if (stderr) {
          if (output) output += '\n--- stderr ---\n';
          output += stderr;
        }

        // 截断过长输出
        if (output.length > MAX_OUTPUT_LENGTH) {
          output =
            output.slice(0, MAX_OUTPUT_LENGTH) +
            `\n\n... (输出已截断，总长度 ${output.length} 字符)`;
        }

        task.completedAt = new Date();
        task.output = output;
        delete task.process; // 清除子进程引用

        if (error) {
          if (error.killed) {
            task.status = 'timeout';
            task.exitCode = null;
            task.output = `命令执行超时 (${timeout}ms): ${command}\n${output}`.trim();
          } else {
            task.status = 'failed';
            task.exitCode = error.code ?? 1;
            task.output = output || `命令执行失败 (退出码 ${task.exitCode}): ${error.message}`;
          }
        } else {
          task.status = 'completed';
          task.exitCode = 0;
          task.output = output || '(命令执行成功，无输出)';
        }

        // 通知回调
        this.onComplete?.(task);
      },
    );

    childProcess.stdin?.end();
    task.process = childProcess;
    this.tasks.set(id, task);

    return id;
  }

  /** 获取所有任务 */
  getAll(): BackgroundTask[] {
    return [...this.tasks.values()];
  }

  /** 获取指定任务 */
  get(id: number): BackgroundTask | undefined {
    return this.tasks.get(id);
  }

  /** 获取运行中的任务 */
  getRunning(): BackgroundTask[] {
    return this.getAll().filter((t) => t.status === 'running');
  }

  /** 获取已完成的任务 */
  getFinished(): BackgroundTask[] {
    return this.getAll().filter((t) => t.status !== 'running');
  }

  /** 任务数量 */
  get count(): number {
    return this.tasks.size;
  }

  /** 运行中的任务数量 */
  get runningCount(): number {
    return this.getRunning().length;
  }

  /**
   * 取消指定任务
   * @returns 是否成功取消
   */
  cancel(id: number): boolean {
    const task = this.tasks.get(id);
    if (!task || task.status !== 'running') return false;

    task.process?.kill('SIGTERM');
    task.status = 'failed';
    task.completedAt = new Date();
    task.output = '(任务被用户取消)';
    task.exitCode = null;
    delete task.process;

    return true;
  }

  /** 清除已完成的任务记录 */
  clearFinished(): number {
    const finished = this.getFinished();
    for (const task of finished) {
      this.tasks.delete(task.id);
    }
    return finished.length;
  }

  /**
   * 格式化任务状态为可读字符串
   */
  static formatStatus(status: TaskStatus): string {
    switch (status) {
      case 'running':
        return '⏳ 运行中';
      case 'completed':
        return '✅ 完成';
      case 'failed':
        return '❌ 失败';
      case 'timeout':
        return '⏰ 超时';
    }
  }

  /**
   * 格式化耗时
   */
  static formatDuration(start: Date, end?: Date): string {
    const ms = (end ?? new Date()).getTime() - start.getTime();
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.round((ms % 60_000) / 1000);
    return `${minutes}m${seconds}s`;
  }
}
