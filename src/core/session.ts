/**
 * 会话管理器
 *
 * 负责将对话历史持久化到磁盘，支持保存、恢复、搜索和管理会话。
 * 会话存储在 ~/.my-agent/sessions/ 目录下，每个会话一个 JSON 文件。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import type { Message } from './types.js';
import { getTextContent } from './types.js';
import { getLogger } from './structured-logger.js';

/** 会话元数据 */
export interface SessionMeta {
  /** 会话 ID */
  id: string;
  /** 创建时间 */
  createdAt: string;
  /** 最后更新时间 */
  updatedAt: string;
  /** 工作目录 */
  workingDir: string;
  /** 使用的模型 */
  model: string;
  /** 消息数量 */
  messageCount: number;
  /** 会话标题（来自第一条用户消息） */
  title: string;
}

/** 完整会话数据 */
export interface SessionData extends SessionMeta {
  /** 对话消息历史 */
  messages: Message[];
  /** System Prompt */
  systemPrompt: string;
}

/** 会话搜索选项 */
export interface SessionSearchOptions {
  /** 搜索关键词（在标题和消息内容中搜索） */
  query: string;
  /** 最大返回数量，默认 20 */
  limit?: number;
  /** 按工作目录过滤 */
  workingDir?: string;
  /** 按模型名称过滤 */
  model?: string;
  /** 按时间范围过滤：起始时间（ISO 字符串或 Date） */
  since?: string | Date;
  /** 按时间范围过滤：结束时间（ISO 字符串或 Date） */
  until?: string | Date;
}

/** 搜索结果条目 */
export interface SessionSearchResult extends SessionMeta {
  /** 匹配的消息片段（用于搜索结果预览） */
  matchSnippets: string[];
  /** 匹配分数（越高越相关） */
  score: number;
}

/** 会话统计信息 */
export interface SessionStats {
  /** 会话总数 */
  totalSessions: number;
  /** 总消息数 */
  totalMessages: number;
  /** 使用的模型分布 */
  modelUsage: Record<string, number>;
  /** 最早会话时间 */
  earliest: string | null;
  /** 最近会话时间 */
  latest: string | null;
  /** 磁盘占用（字节） */
  diskUsageBytes: number;
}

/** 默认会话存储目录 */
const DEFAULT_SESSIONS_DIR = path.join(os.homedir(), '.my-agent', 'sessions');

/**
 * 会话管理器
 */
export class SessionManager {
  private sessionsDir: string;
  private logger = getLogger('SessionManager');

  constructor(sessionsDir?: string) {
    this.sessionsDir = sessionsDir ?? DEFAULT_SESSIONS_DIR;
  }

  /** 确保存储目录存在 */
  private async ensureDir(): Promise<void> {
    await fs.mkdir(this.sessionsDir, { recursive: true });
  }

  /** 获取会话文件路径 */
  private getSessionPath(sessionId: string): string {
    // 只允许安全的文件名字符
    const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.sessionsDir, `${safeId}.json`);
  }

  /** 生成新的会话 ID */
  generateId(): string {
    const now = new Date();
    const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const random = Math.random().toString(36).slice(2, 8);
    return `session-${timestamp}-${random}`;
  }

  /**
   * 保存会话
   */
  async save(data: SessionData): Promise<string> {
    await this.ensureDir();

    const filePath = this.getSessionPath(data.id);

    // 更新元数据
    const sessionData: SessionData = {
      ...data,
      updatedAt: new Date().toISOString(),
      messageCount: data.messages.length,
      title: data.title || this.extractTitle(data.messages),
    };

    await fs.writeFile(filePath, JSON.stringify(sessionData, null, 2), 'utf-8');
    this.logger.info('Session saved', { id: data.id, messageCount: sessionData.messageCount });
    return filePath;
  }

  /**
   * 加载会话
   */
  async load(sessionId: string): Promise<SessionData | null> {
    const filePath = this.getSessionPath(sessionId);

    try {
      const content = await fs.readFile(filePath, 'utf-8');
      this.logger.info('Session loaded', { id: sessionId });
      return JSON.parse(content) as SessionData;
    } catch (error) {
      this.logger.warn('Session load failed', { id: sessionId }, error instanceof Error ? error : undefined);
      return null;
    }
  }

  /**
   * 列出所有会话（按更新时间倒序）
   */
  async list(limit = 20): Promise<SessionMeta[]> {
    await this.ensureDir();

    try {
      const files = await fs.readdir(this.sessionsDir);
      const jsonFiles = files.filter(f => f.endsWith('.json'));

      const sessions: SessionMeta[] = [];

      for (const file of jsonFiles) {
        try {
          const filePath = path.join(this.sessionsDir, file);
          const content = await fs.readFile(filePath, 'utf-8');
          const data = JSON.parse(content) as SessionData;

          // 只提取元数据
          sessions.push({
            id: data.id,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            workingDir: data.workingDir,
            model: data.model,
            messageCount: data.messageCount,
            title: data.title,
          });
        } catch {
          // 跳过无法解析的文件
        }
      }

      // 按更新时间倒序
      sessions.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

      return sessions.slice(0, limit);
    } catch {
      return [];
    }
  }

  /**
   * 搜索会话
   *
   * 在会话标题和消息内容中搜索关键词，支持按时间、模型、工作目录过滤。
   * 返回按相关性排序的搜索结果，包含匹配的消息片段预览。
   */
  async search(options: SessionSearchOptions): Promise<SessionSearchResult[]> {
    await this.ensureDir();

    const { query, limit = 20, workingDir, model, since, until } = options;
    const keywords = query.toLowerCase().split(/\s+/).filter(Boolean);

    if (keywords.length === 0) {
      return [];
    }

    const sinceTime = since ? new Date(since).getTime() : 0;
    const untilTime = until ? new Date(until).getTime() : Infinity;

    try {
      const files = await fs.readdir(this.sessionsDir);
      const jsonFiles = files.filter(f => f.endsWith('.json'));

      const results: SessionSearchResult[] = [];

      for (const file of jsonFiles) {
        try {
          const filePath = path.join(this.sessionsDir, file);
          const content = await fs.readFile(filePath, 'utf-8');
          const data = JSON.parse(content) as SessionData;

          // 应用过滤条件
          if (workingDir && data.workingDir !== workingDir) continue;
          if (model && data.model !== model) continue;

          const updatedTime = new Date(data.updatedAt).getTime();
          if (updatedTime < sinceTime || updatedTime > untilTime) continue;

          // 计算匹配分数和收集匹配片段
          const { score, snippets } = this.scoreSession(data, keywords);

          if (score > 0) {
            results.push({
              id: data.id,
              createdAt: data.createdAt,
              updatedAt: data.updatedAt,
              workingDir: data.workingDir,
              model: data.model,
              messageCount: data.messageCount,
              title: data.title,
              matchSnippets: snippets.slice(0, 3), // 最多 3 个片段
              score,
            });
          }
        } catch {
          // 跳过无法解析的文件
        }
      }

      // 按分数倒序排列
      results.sort((a, b) => b.score - a.score);

      return results.slice(0, limit);
    } catch {
      return [];
    }
  }

  /**
   * 获取会话统计信息
   */
  async getStats(): Promise<SessionStats> {
    await this.ensureDir();

    const stats: SessionStats = {
      totalSessions: 0,
      totalMessages: 0,
      modelUsage: {},
      earliest: null,
      latest: null,
      diskUsageBytes: 0,
    };

    try {
      const files = await fs.readdir(this.sessionsDir);
      const jsonFiles = files.filter(f => f.endsWith('.json'));

      for (const file of jsonFiles) {
        try {
          const filePath = path.join(this.sessionsDir, file);
          const fileStat = await fs.stat(filePath);
          stats.diskUsageBytes += fileStat.size;

          const content = await fs.readFile(filePath, 'utf-8');
          const data = JSON.parse(content) as SessionData;

          stats.totalSessions++;
          stats.totalMessages += data.messageCount;

          // 模型使用分布
          stats.modelUsage[data.model] = (stats.modelUsage[data.model] ?? 0) + 1;

          // 时间范围
          if (!stats.earliest || data.createdAt < stats.earliest) {
            stats.earliest = data.createdAt;
          }
          if (!stats.latest || data.updatedAt > stats.latest) {
            stats.latest = data.updatedAt;
          }
        } catch {
          // 跳过损坏文件
        }
      }
    } catch {
      // 目录读取失败
    }

    return stats;
  }

  /**
   * 批量删除会话
   * @returns 成功删除的数量
   */
  async deleteMany(sessionIds: string[]): Promise<number> {
    let deleted = 0;
    for (const id of sessionIds) {
      if (await this.delete(id)) {
        deleted++;
      }
    }
    return deleted;
  }

  /**
   * 清理旧会话（按时间或数量）
   *
   * @param options.keepCount 保留最近 N 个会话（按更新时间）
   * @param options.olderThan 删除早于此时间的会话
   * @returns 删除的会话数量
   */
  async cleanup(options: { keepCount?: number; olderThan?: string | Date }): Promise<number> {
    const sessions = await this.list(Number.MAX_SAFE_INTEGER);

    let toDelete: SessionMeta[] = [];

    if (options.keepCount !== undefined) {
      // 只保留最近 N 个
      toDelete = sessions.slice(options.keepCount);
    }

    if (options.olderThan !== undefined) {
      const threshold = new Date(options.olderThan).getTime();
      const oldSessions = sessions.filter(
        s => new Date(s.updatedAt).getTime() < threshold,
      );
      // 合并两个删除列表（去重）
      const deleteIds = new Set(toDelete.map(s => s.id));
      for (const s of oldSessions) {
        if (!deleteIds.has(s.id)) {
          toDelete.push(s);
        }
      }
    }

    return this.deleteMany(toDelete.map(s => s.id));
  }

  /**
   * 删除会话
   */
  async delete(sessionId: string): Promise<boolean> {
    const filePath = this.getSessionPath(sessionId);

    try {
      await fs.unlink(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取最近一次会话的 ID
   */
  async getLastSessionId(): Promise<string | null> {
    const sessions = await this.list(1);
    return sessions.length > 0 ? sessions[0].id : null;
  }

  /**
   * 从消息中提取会话标题
   */
  private extractTitle(messages: Message[]): string {
    const firstUserMsg = messages.find(m => m.role === 'user');
    if (!firstUserMsg?.content) return '(无标题)';

    const textContent = getTextContent(firstUserMsg.content);
    if (!textContent) return '(无标题)';
    const title = textContent.slice(0, 60);
    return title.length < textContent.length ? title + '...' : title;
  }

  /**
   * 计算会话与搜索关键词的匹配分数
   *
   * 评分规则：
   * - 标题匹配：每个关键词 +10 分
   * - 用户消息匹配：每个关键词首次匹配 +5 分
   * - 助手消息匹配：每个关键词首次匹配 +3 分
   * - 多关键词全部命中奖励：+20 分
   */
  private scoreSession(
    data: SessionData,
    keywords: string[],
  ): { score: number; snippets: string[] } {
    let score = 0;
    const snippets: string[] = [];
    const matchedKeywords = new Set<string>();

    const titleLower = (data.title ?? '').toLowerCase();

    // 标题匹配
    for (const kw of keywords) {
      if (titleLower.includes(kw)) {
        score += 10;
        matchedKeywords.add(kw);
      }
    }

    // 消息内容匹配
    for (const msg of data.messages) {
      if (msg.role === 'system') continue; // 跳过 system prompt

      const text = getTextContent(msg.content).toLowerCase();
      if (!text) continue;

      for (const kw of keywords) {
        const idx = text.indexOf(kw);
        if (idx >= 0) {
          const weight = msg.role === 'user' ? 5 : 3;
          // 只在首次匹配该关键词在该角色下加分
          score += weight;
          matchedKeywords.add(kw);

          // 提取匹配片段（关键词前后各 40 字符）
          if (snippets.length < 3) {
            const originalText = getTextContent(msg.content);
            const origIdx = originalText.toLowerCase().indexOf(kw);
            if (origIdx >= 0) {
              const start = Math.max(0, origIdx - 40);
              const end = Math.min(originalText.length, origIdx + kw.length + 40);
              let snippet = originalText.slice(start, end);
              if (start > 0) snippet = '...' + snippet;
              if (end < originalText.length) snippet = snippet + '...';
              snippets.push(snippet);
            }
          }
        }
      }
    }

    // 全部关键词都命中的奖励
    if (keywords.length > 1 && matchedKeywords.size === keywords.length) {
      score += 20;
    }

    return { score, snippets };
  }
}
