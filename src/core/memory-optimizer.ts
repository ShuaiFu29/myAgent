/**
 * 内存优化管理器
 *
 * 优化内存使用，特别是在处理大文件时：
 * - 流式处理大文件
 * - 分块读取和处理
 * - 内存使用监控
 * - 垃圾回收优化
 */

import * as fs from 'fs';

/** 内存配置 */
export interface MemoryConfig {
  /** 最大内存使用（字节） */
  maxMemoryUsage?: number;
  /** 大文件阈值（字节） */
  largeFileThreshold?: number;
  /** 分块大小（字节） */
  chunkSize?: number;
  /** 是否启用内存监控 */
  enableMonitoring?: boolean;
  /** 内存警告阈值（百分比） */
  warningThreshold?: number;
}

/** 内存统计 */
export interface MemoryStats {
  heapUsed: number;
  heapTotal: number;
  external: number;
  rss: number;
  usagePercent: number;
  timestamp: number;
}

/** 文件处理统计 */
export interface FileProcessingStats {
  filePath: string;
  fileSize: number;
  chunksProcessed: number;
  totalDurationMs: number;
  peakMemoryUsage: number;
  averageChunkDurationMs: number;
}

/**
 * 内存优化管理器
 *
 * 特性：
 * - 流式处理大文件
 * - 分块读取和处理
 * - 内存使用监控
 * - 垃圾回收优化
 */
export class MemoryOptimizer {
  private maxMemoryUsage: number;
  private largeFileThreshold: number;
  private chunkSize: number;
  private enableMonitoring: boolean;
  private warningThreshold: number;

  private memoryHistory: MemoryStats[] = [];
  private fileStats: Map<string, FileProcessingStats> = new Map();
  private maxHistorySize: number = 100;

  constructor(config?: MemoryConfig) {
    this.maxMemoryUsage = config?.maxMemoryUsage ?? 1024 * 1024 * 1024; // 1GB
    this.largeFileThreshold = config?.largeFileThreshold ?? 10 * 1024 * 1024; // 10MB
    this.chunkSize = config?.chunkSize ?? 1024 * 1024; // 1MB
    this.enableMonitoring = config?.enableMonitoring !== false;
    this.warningThreshold = config?.warningThreshold ?? 80; // 80%
  }

  /**
   * 获取当前内存统计
   */
  getMemoryStats(): MemoryStats {
    const memUsage = process.memoryUsage();
    const stats: MemoryStats = {
      heapUsed: memUsage.heapUsed,
      heapTotal: memUsage.heapTotal,
      external: memUsage.external,
      rss: memUsage.rss,
      usagePercent: (memUsage.heapUsed / memUsage.heapTotal) * 100,
      timestamp: Date.now(),
    };

    // 记录历史
    if (this.enableMonitoring) {
      this.memoryHistory.push(stats);
      if (this.memoryHistory.length > this.maxHistorySize) {
        this.memoryHistory.shift();
      }
    }

    return stats;
  }

  /**
   * 检查内存是否充足
   */
  hasEnoughMemory(requiredBytes: number = this.chunkSize): boolean {
    const stats = this.getMemoryStats();
    return stats.heapUsed + requiredBytes < this.maxMemoryUsage;
  }

  /**
   * 获取内存使用百分比
   */
  getMemoryUsagePercent(): number {
    const stats = this.getMemoryStats();
    return stats.usagePercent;
  }

  /**
   * 检查是否需要垃圾回收
   */
  shouldGarbageCollect(): boolean {
    const usagePercent = this.getMemoryUsagePercent();
    return usagePercent > this.warningThreshold;
  }

  /**
   * 强制垃圾回收
   */
  forceGarbageCollection(): void {
    if (global.gc) {
      global.gc();
    }
  }

  /**
   * 流式读取文件
   */
  async readFileStream(
    filePath: string,
    onChunk: (chunk: Buffer, offset: number) => Promise<void>,
  ): Promise<FileProcessingStats> {
    const startTime = Date.now();
    const fileSize = fs.statSync(filePath).size;

    let chunksProcessed = 0;
    let peakMemoryUsage = 0;
    let offset = 0;

    const stream = fs.createReadStream(filePath, {
      highWaterMark: this.chunkSize,
    });

    return new Promise((resolve, reject) => {
      stream.on('data', (chunk: string | Buffer) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        // 暂停流，处理当前块
        stream.pause();

        // 使用 void 包装异步处理，避免类型不兼容
        void (async () => {
          try {
            // 检查内存
            if (this.shouldGarbageCollect()) {
              this.forceGarbageCollection();
            }

            // 处理块
            await onChunk(buf, offset);

            chunksProcessed++;
            offset += buf.length;

            // 更新峰值内存使用
            const currentMemory = this.getMemoryStats().heapUsed;
            peakMemoryUsage = Math.max(peakMemoryUsage, currentMemory);

            // 继续读取
            stream.resume();
          } catch (error) {
            stream.destroy();
            reject(error);
          }
        })();
      });

      stream.on('end', () => {
        const totalDurationMs = Date.now() - startTime;
        const stats: FileProcessingStats = {
          filePath,
          fileSize,
          chunksProcessed,
          totalDurationMs,
          peakMemoryUsage,
          averageChunkDurationMs: totalDurationMs / chunksProcessed,
        };

        this.fileStats.set(filePath, stats);
        resolve(stats);
      });

      stream.on('error', reject);
    });
  }

  /**
   * 分块读取文件内容
   */
  async readFileInChunks(
    filePath: string,
    onChunk: (chunk: string, chunkIndex: number) => Promise<void>,
  ): Promise<FileProcessingStats> {
    let chunksProcessed = 0;
    let peakMemoryUsage = 0;

    return this.readFileStream(filePath, async (chunk, _offset) => {
      const chunkText = chunk.toString('utf-8');
      await onChunk(chunkText, chunksProcessed);
      chunksProcessed++;

      const currentMemory = this.getMemoryStats().heapUsed;
      peakMemoryUsage = Math.max(peakMemoryUsage, currentMemory);
    });
  }

  /**
   * 分块处理大文件
   */
  async processLargeFile(
    filePath: string,
    processor: (content: string) => Promise<string>,
  ): Promise<string> {
    const fileSize = fs.statSync(filePath).size;

    // 如果文件较小，直接读取
    if (fileSize < this.largeFileThreshold) {
      const content = fs.readFileSync(filePath, 'utf-8');
      return processor(content);
    }

    // 大文件：分块处理
    const chunks: string[] = [];

    await this.readFileInChunks(filePath, async (chunk, chunkIndex) => {
      const processed = await processor(chunk);
      chunks.push(processed);

      // 定期清理内存
      if (chunkIndex % 10 === 0) {
        this.forceGarbageCollection();
      }
    });

    return chunks.join('');
  }

  /**
   * 获取文件处理统计
   */
  getFileStats(filePath: string): FileProcessingStats | null {
    return this.fileStats.get(filePath) ?? null;
  }

  /**
   * 获取所有文件处理统计
   */
  getAllFileStats(): FileProcessingStats[] {
    return Array.from(this.fileStats.values());
  }

  /**
   * 获取内存历史
   */
  getMemoryHistory(): MemoryStats[] {
    return [...this.memoryHistory];
  }

  /**
   * 获取内存趋势
   */
  getMemoryTrend(): {
    current: number;
    peak: number;
    average: number;
    trend: 'increasing' | 'decreasing' | 'stable';
  } {
    if (this.memoryHistory.length === 0) {
      const current = this.getMemoryStats().heapUsed;
      return {
        current,
        peak: current,
        average: current,
        trend: 'stable',
      };
    }

    const current = this.memoryHistory[this.memoryHistory.length - 1].heapUsed;
    const peak = Math.max(...this.memoryHistory.map((s) => s.heapUsed));
    const average =
      this.memoryHistory.reduce((sum, s) => sum + s.heapUsed, 0) /
      this.memoryHistory.length;

    // 判断趋势
    let trend: 'increasing' | 'decreasing' | 'stable' = 'stable';
    if (this.memoryHistory.length >= 2) {
      const recent = this.memoryHistory.slice(-5);
      const oldAvg = recent.slice(0, 2).reduce((sum, s) => sum + s.heapUsed, 0) / 2;
      const newAvg = recent.slice(-2).reduce((sum, s) => sum + s.heapUsed, 0) / 2;

      if (newAvg > oldAvg * 1.1) {
        trend = 'increasing';
      } else if (newAvg < oldAvg * 0.9) {
        trend = 'decreasing';
      }
    }

    return { current, peak, average, trend };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.memoryHistory = [];
    this.fileStats.clear();
  }

  /**
   * 获取内存报告
   */
  getMemoryReport(): {
    current: MemoryStats;
    trend: { current: number; peak: number; average: number; trend: 'increasing' | 'decreasing' | 'stable' };
    fileStats: FileProcessingStats[];
    recommendations: string[];
  } {
    const current = this.getMemoryStats();
    const trend = this.getMemoryTrend();
    const fileStats = this.getAllFileStats();
    const recommendations: string[] = [];

    // 生成建议
    if (current.usagePercent > 90) {
      recommendations.push('内存使用过高，建议增加可用内存或优化代码');
    }

    if (trend.trend === 'increasing') {
      recommendations.push('内存使用呈上升趋势，可能存在内存泄漏');
    }

    if (fileStats.length > 0) {
      const largeFiles = fileStats.filter((s) => s.fileSize > this.largeFileThreshold);
      if (largeFiles.length > 0) {
        recommendations.push(`检测到 ${largeFiles.length} 个大文件，已使用流式处理`);
      }
    }

    return {
      current,
      trend,
      fileStats,
      recommendations,
    };
  }
}
