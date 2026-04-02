/**
 * 输入历史管理
 *
 * 管理 REPL 的输入历史记录，支持：
 * - 上下方向键浏览历史（通过 readline history 选项）
 * - 跨会话持久化（保存到 ~/.my-agent/history）
 * - 自动去重（连续重复不记录）
 * - 容量限制（最多保留 500 条）
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

/** 默认配置 */
const CONFIG_DIR = path.join(os.homedir(), '.my-agent');
const HISTORY_FILE = path.join(CONFIG_DIR, 'history');
const MAX_HISTORY = 500;

export interface InputHistoryOptions {
  /** 历史文件路径（默认 ~/.my-agent/history） */
  historyFile?: string;
  /** 最大历史条数（默认 500） */
  maxEntries?: number;
}

export class InputHistory {
  private entries: string[] = [];
  private historyFile: string;
  private maxEntries: number;

  constructor(options?: InputHistoryOptions) {
    this.historyFile = options?.historyFile ?? HISTORY_FILE;
    this.maxEntries = options?.maxEntries ?? MAX_HISTORY;
  }

  /**
   * 从磁盘加载历史记录
   * 加载失败不抛错（静默降级）
   */
  load(): void {
    try {
      if (fs.existsSync(this.historyFile)) {
        const content = fs.readFileSync(this.historyFile, 'utf-8');
        this.entries = content
          .split('\n')
          .filter((line) => line.trim().length > 0);
        // 确保不超过最大条数
        if (this.entries.length > this.maxEntries) {
          this.entries = this.entries.slice(-this.maxEntries);
        }
      }
    } catch {
      // 加载失败不阻塞
      this.entries = [];
    }
  }

  /**
   * 保存历史记录到磁盘
   * 保存失败不抛错（静默降级）
   */
  save(): void {
    try {
      const dir = path.dirname(this.historyFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.historyFile, this.entries.join('\n') + '\n', 'utf-8');
    } catch {
      // 保存失败不阻塞
    }
  }

  /**
   * 添加一条历史记录
   * - 自动去除首尾空白
   * - 连续重复不添加
   * - 超过容量限制时移除最早的记录
   */
  add(input: string): void {
    const trimmed = input.trim();
    if (!trimmed) return;

    // 连续重复不记录
    if (this.entries.length > 0 && this.entries[this.entries.length - 1] === trimmed) {
      return;
    }

    this.entries.push(trimmed);

    // 超限裁剪
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
    }
  }

  /**
   * 获取历史记录列表（从旧到新）
   * readline 的 history 选项需要从新到旧的顺序，用 getReversed()
   */
  getEntries(): string[] {
    return [...this.entries];
  }

  /**
   * 获取反序历史记录（从新到旧）
   * 用于传给 readline 的 history 选项
   */
  getReversed(): string[] {
    return [...this.entries].reverse();
  }

  /**
   * 搜索历史记录（模糊匹配，大小写不敏感）
   *
   * @param query 搜索关键词
   * @param limit 最多返回几条（默认 20）
   * @returns 匹配的历史记录（从新到旧）
   */
  search(query: string, limit: number = 20): string[] {
    if (!query.trim()) return [];
    const lowerQuery = query.toLowerCase();
    const results: string[] = [];

    // 从最新到最旧遍历
    for (let i = this.entries.length - 1; i >= 0 && results.length < limit; i--) {
      if (this.entries[i].toLowerCase().includes(lowerQuery)) {
        results.push(this.entries[i]);
      }
    }

    return results;
  }

  /** 获取历史记录数量 */
  get count(): number {
    return this.entries.length;
  }

  /** 清空历史 */
  clear(): void {
    this.entries = [];
  }
}
