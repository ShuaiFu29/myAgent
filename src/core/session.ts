/**
 * 会话管理器
 *
 * 负责将对话历史持久化到磁盘，支持保存和恢复会话。
 * 会话存储在 ~/.my-claude-code/sessions/ 目录下，每个会话一个 JSON 文件。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import type { Message } from './types.js';
import { getTextContent } from './types.js';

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

/** 默认会话存储目录 */
const DEFAULT_SESSIONS_DIR = path.join(os.homedir(), '.my-claude-code', 'sessions');

/**
 * 会话管理器
 */
export class SessionManager {
  private sessionsDir: string;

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
    return filePath;
  }

  /**
   * 加载会话
   */
  async load(sessionId: string): Promise<SessionData | null> {
    const filePath = this.getSessionPath(sessionId);

    try {
      const content = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(content) as SessionData;
    } catch {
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
}
