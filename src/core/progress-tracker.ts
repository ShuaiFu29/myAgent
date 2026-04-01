/* eslint-disable no-console */
/**
 * 进度追踪和显示管理器
 *
 * 为长时间操作提供进度显示：
 * - 进度条显示
 * - 进度百分比计算
 * - 预计完成时间
 * - 进度事件回调
 */

/** 进度配置 */
export interface ProgressConfig {
  /** 总工作量 */
  total: number;
  /** 进度条宽度 */
  barWidth?: number;
  /** 是否显示百分比 */
  showPercentage?: boolean;
  /** 是否显示预计时间 */
  showETA?: boolean;
  /** 是否显示速度 */
  showSpeed?: boolean;
}

/** 进度信息 */
export interface ProgressInfo {
  current: number;
  total: number;
  percentage: number;
  bar: string;
  eta?: string;
  speed?: string;
  elapsedMs: number;
  remainingMs?: number;
}

/** 进度事件 */
export interface ProgressEvent {
  type: 'start' | 'progress' | 'complete' | 'error';
  progress: ProgressInfo;
  error?: Error;
}

/**
 * 进度追踪器
 *
 * 特性：
 * - 进度条显示
 * - 进度百分比计算
 * - 预计完成时间
 * - 进度事件回调
 */
export class ProgressTracker {
  private total: number;
  private current: number = 0;
  private startTime: number = 0;
  private barWidth: number;
  private showPercentage: boolean;
  private showETA: boolean;
  private showSpeed: boolean;

  private callbacks: Array<(event: ProgressEvent) => void> = [];
  private lastUpdateTime: number = 0;
  private updateInterval: number = 100; // 最少 100ms 更新一次

  constructor(config: ProgressConfig) {
    this.total = config.total;
    this.barWidth = config.barWidth ?? 30;
    this.showPercentage = config.showPercentage !== false;
    this.showETA = config.showETA !== false;
    this.showSpeed = config.showSpeed !== false;
  }

  /**
   * 开始进度追踪
   */
  start(): void {
    this.startTime = Date.now();
    this.current = 0;
    this.lastUpdateTime = this.startTime;

    this.emit({
      type: 'start',
      progress: this.getProgress(),
    });
  }

  /**
   * 更新进度
   */
  update(current: number): void {
    this.current = Math.min(current, this.total);

    const now = Date.now();
    if (now - this.lastUpdateTime >= this.updateInterval) {
      this.lastUpdateTime = now;

      this.emit({
        type: 'progress',
        progress: this.getProgress(),
      });
    }
  }

  /**
   * 增加进度
   */
  increment(delta: number = 1): void {
    this.update(this.current + delta);
  }

  /**
   * 完成进度
   */
  complete(): void {
    this.current = this.total;

    this.emit({
      type: 'complete',
      progress: this.getProgress(),
    });
  }

  /**
   * 报告错误
   */
  error(error: Error): void {
    this.emit({
      type: 'error',
      progress: this.getProgress(),
      error,
    });
  }

  /**
   * 获取进度信息
   */
  getProgress(): ProgressInfo {
    const elapsedMs = this.startTime === 0 ? 0 : Date.now() - this.startTime;
    const percentage = (this.current / this.total) * 100;

    // 计算进度条
    const filledWidth = Math.round((this.current / this.total) * this.barWidth);
    const emptyWidth = this.barWidth - filledWidth;
    const bar = `[${'='.repeat(filledWidth)}${' '.repeat(emptyWidth)}]`;

    const progress: ProgressInfo = {
      current: this.current,
      total: this.total,
      percentage,
      bar,
      elapsedMs,
    };

    // 计算预计完成时间
    if (this.showETA && this.current > 0) {
      const rate = this.current / elapsedMs;
      const remainingMs = (this.total - this.current) / rate;
      progress.remainingMs = Math.round(remainingMs);
      progress.eta = this.formatTime(remainingMs);
    }

    // 计算速度
    if (this.showSpeed && elapsedMs > 0) {
      const speed = this.current / (elapsedMs / 1000);
      progress.speed = `${speed.toFixed(2)} items/s`;
    }

    return progress;
  }

  /**
   * 获取进度条字符串
   */
  getProgressBar(): string {
    const progress = this.getProgress();
    let bar = progress.bar;

    if (this.showPercentage) {
      bar += ` ${progress.percentage.toFixed(1)}%`;
    }

    if (progress.eta) {
      bar += ` ETA: ${progress.eta}`;
    }

    if (progress.speed) {
      bar += ` (${progress.speed})`;
    }

    return bar;
  }

  /**
   * 注册进度事件回调
   */
  on(callback: (event: ProgressEvent) => void): () => void {
    this.callbacks.push(callback);

    // 返回取消注册函数
    return () => {
      const index = this.callbacks.indexOf(callback);
      if (index > -1) {
        this.callbacks.splice(index, 1);
      }
    };
  }

  /**
   * 发送进度事件
   */
  private emit(event: ProgressEvent): void {
    for (const callback of this.callbacks) {
      try {
        callback(event);
      } catch (error) {
        console.error('Progress callback error:', error);
      }
    }
  }

  /**
   * 格式化时间
   */
  private formatTime(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
      return `${hours}h ${minutes % 60}m`;
    }

    if (minutes > 0) {
      return `${minutes}m ${seconds % 60}s`;
    }

    return `${seconds}s`;
  }

  /**
   * 重置进度
   */
  reset(): void {
    this.current = 0;
    this.startTime = 0;
    this.lastUpdateTime = 0;
  }
}

/**
 * 多进度追踪器
 *
 * 用于追踪多个并发任务的进度
 */
export class MultiProgressTracker {
  private trackers: Map<string, ProgressTracker> = new Map();
  private callbacks: Array<(trackers: Map<string, ProgressTracker>) => void> = [];

  /**
   * 创建新的进度追踪器
   */
  create(id: string, config: ProgressConfig): ProgressTracker {
    const tracker = new ProgressTracker(config);

    // 监听进度变化
    tracker.on(() => {
      this.notifyUpdate();
    });

    this.trackers.set(id, tracker);
    return tracker;
  }

  /**
   * 获取进度追踪器
   */
  get(id: string): ProgressTracker | null {
    return this.trackers.get(id) ?? null;
  }

  /**
   * 移除进度追踪器
   */
  remove(id: string): void {
    this.trackers.delete(id);
    this.notifyUpdate();
  }

  /**
   * 获取所有进度追踪器
   */
  getAll(): Map<string, ProgressTracker> {
    return new Map(this.trackers);
  }

  /**
   * 获取总体进度
   */
  getOverallProgress(): {
    totalCurrent: number;
    totalTarget: number;
    percentage: number;
    activeTrackers: number;
  } {
    let totalCurrent = 0;
    let totalTarget = 0;

    for (const tracker of this.trackers.values()) {
      const progress = tracker.getProgress();
      totalCurrent += progress.current;
      totalTarget += progress.total;
    }

    return {
      totalCurrent,
      totalTarget,
      percentage: totalTarget > 0 ? (totalCurrent / totalTarget) * 100 : 0,
      activeTrackers: this.trackers.size,
    };
  }

  /**
   * 注册更新回调
   */
  on(callback: (trackers: Map<string, ProgressTracker>) => void): () => void {
    this.callbacks.push(callback);

    return () => {
      const index = this.callbacks.indexOf(callback);
      if (index > -1) {
        this.callbacks.splice(index, 1);
      }
    };
  }

  /**
   * 通知更新
   */
  private notifyUpdate(): void {
    for (const callback of this.callbacks) {
      try {
        callback(this.trackers);
      } catch (error) {
        console.error('Multi-progress callback error:', error);
      }
    }
  }

  /**
   * 清空所有追踪器
   */
  clear(): void {
    this.trackers.clear();
    this.notifyUpdate();
  }
}
