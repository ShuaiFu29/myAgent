/**
 * 并发控制管理器 - 用于限制并发执行的任务数量
 */

export interface ConcurrencyStats {
  active: number;
  queued: number;
  completed: number;
  failed: number;
}

interface QueuedTask<T> {
  id: string;
  fn: () => Promise<T>;
  resolve: (value: T) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  reject: (reason?: any) => void;
}

export class ConcurrencyManager {
  private maxConcurrent: number;
  private activeTasks: Set<string> = new Set();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private queue: QueuedTask<any>[] = [];
  private completed = 0;
  private failed = 0;
  private taskId = 0;

  constructor(maxConcurrent: number = 5) {
    this.maxConcurrent = maxConcurrent;
  }

  /**
   * 执行任务，如果达到并发限制则排队
   */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = `task-${++this.taskId}`;
      const task: QueuedTask<T> = { id, fn, resolve, reject };

      if (this.activeTasks.size < this.maxConcurrent) {
        this.executeTask(task);
      } else {
        this.queue.push(task);
      }
    });
  }

  /**
   * 执行单个任务
   */
  private async executeTask<T>(task: QueuedTask<T>): Promise<void> {
    this.activeTasks.add(task.id);

    try {
      const result = await task.fn();
      task.resolve(result);
      this.completed++;
    } catch (error) {
      task.reject(error);
      this.failed++;
    } finally {
      this.activeTasks.delete(task.id);
      this.processQueue();
    }
  }

  /**
   * 处理队列中的下一个任务
   */
  private processQueue(): void {
    if (this.queue.length > 0 && this.activeTasks.size < this.maxConcurrent) {
      const task = this.queue.shift();
      if (task) {
        this.executeTask(task);
      }
    }
  }

  /**
   * 批量执行任务
   */
  async runBatch<T>(fns: Array<() => Promise<T>>): Promise<T[]> {
    return Promise.all(fns.map(fn => this.run(fn)));
  }

  /**
   * 设置最大并发数
   */
  setMaxConcurrent(max: number): void {
    this.maxConcurrent = Math.max(1, max);
    // 处理可能新增的并发槽位
    for (let i = 0; i < Math.min(this.queue.length, this.maxConcurrent - this.activeTasks.size); i++) {
      this.processQueue();
    }
  }

  /**
   * 获取统计信息
   */
  getStats(): ConcurrencyStats {
    return {
      active: this.activeTasks.size,
      queued: this.queue.length,
      completed: this.completed,
      failed: this.failed
    };
  }

  /**
   * 获取当前活跃任务数
   */
  getActiveCount(): number {
    return this.activeTasks.size;
  }

  /**
   * 获取队列中的任务数
   */
  getQueuedCount(): number {
    return this.queue.length;
  }

  /**
   * 等待所有任务完成
   */
  async waitAll(): Promise<void> {
    while (this.activeTasks.size > 0 || this.queue.length > 0) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  /**
   * 重置统计信息
   */
  reset(): void {
    this.completed = 0;
    this.failed = 0;
    this.taskId = 0;
  }
}

// 全局并发管理器实例
export const globalConcurrency = new ConcurrencyManager();
