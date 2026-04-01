/* eslint-disable no-console */
/**
 * 会话持久化管理器 - 用于保存和恢复对话历史
 */

import fs from 'fs';
import path from 'path';
import { homedir } from 'os';
import { Message } from './types';

export interface SessionMetadata {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  projectPath?: string;
}

export interface PersistedSession {
  metadata: SessionMetadata;
  messages: Message[];
}

export class SessionPersistence {
  private sessionsDir: string;
  private maxSessions: number;

  constructor(maxSessions: number = 50, customSessionsDir?: string) {
    this.sessionsDir = customSessionsDir || path.join(homedir(), '.my-agent', 'sessions');
    this.maxSessions = maxSessions;
    this.ensureSessionsDir();
  }

  /**
   * 确保会话目录存在
   */
  private ensureSessionsDir(): void {
    if (!fs.existsSync(this.sessionsDir)) {
      fs.mkdirSync(this.sessionsDir, { recursive: true });
    }
  }

  /**
   * 生成会话 ID
   */
  private generateSessionId(): string {
    return `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 获取会话文件路径
   */
  private getSessionPath(sessionId: string): string {
    return path.join(this.sessionsDir, `${sessionId}.json`);
  }

  /**
   * 保存会话
   */
  saveSession(
    messages: Message[],
    sessionName?: string,
    projectPath?: string,
    sessionId?: string
  ): string {
    const id = sessionId || this.generateSessionId();
    const now = Date.now();
    
    const metadata: SessionMetadata = {
      id,
      name: sessionName || `Session ${new Date(now).toLocaleString()}`,
      createdAt: sessionId ? this.getSessionMetadata(id)?.createdAt || now : now,
      updatedAt: now,
      messageCount: messages.length,
      projectPath
    };

    const session: PersistedSession = {
      metadata,
      messages
    };

    const sessionPath = this.getSessionPath(id);
    fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2));

    // 清理过期会话
    this.cleanupOldSessions();

    return id;
  }

  /**
   * 加载会话
   */
  loadSession(sessionId: string): PersistedSession | null {
    const sessionPath = this.getSessionPath(sessionId);
    
    if (!fs.existsSync(sessionPath)) {
      return null;
    }

    try {
      const content = fs.readFileSync(sessionPath, 'utf-8');
      return JSON.parse(content);
    } catch (error) {
      console.error(`Failed to load session ${sessionId}:`, error);
      return null;
    }
  }

  /**
   * 获取会话元数据
   */
  getSessionMetadata(sessionId: string): SessionMetadata | null {
    const session = this.loadSession(sessionId);
    return session?.metadata || null;
  }

  /**
   * 列出所有会话
   */
  listSessions(): SessionMetadata[] {
    if (!fs.existsSync(this.sessionsDir)) {
      return [];
    }

    const files = fs.readdirSync(this.sessionsDir);
    const sessions: SessionMetadata[] = [];

    for (const file of files) {
      if (!file.endsWith('.json')) continue;

      const sessionId = file.replace('.json', '');
      const metadata = this.getSessionMetadata(sessionId);
      
      if (metadata) {
        sessions.push(metadata);
      }
    }

    // 按更新时间倒序排列
    return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /**
   * 删除会话
   */
  deleteSession(sessionId: string): boolean {
    const sessionPath = this.getSessionPath(sessionId);
    
    if (!fs.existsSync(sessionPath)) {
      return false;
    }

    try {
      fs.unlinkSync(sessionPath);
      return true;
    } catch (error) {
      console.error(`Failed to delete session ${sessionId}:`, error);
      return false;
    }
  }

  /**
   * 清理过期会话（保留最近的 N 个）
   */
  private cleanupOldSessions(): void {
    const sessions = this.listSessions();
    
    if (sessions.length > this.maxSessions) {
      const toDelete = sessions.slice(this.maxSessions);
      for (const session of toDelete) {
        this.deleteSession(session.id);
      }
    }
  }

  /**
   * 获取最近的会话
   */
  getLatestSession(): PersistedSession | null {
    const sessions = this.listSessions();
    if (sessions.length === 0) {
      return null;
    }
    return this.loadSession(sessions[0].id);
  }

  /**
   * 搜索会话
   */
  searchSessions(query: string): SessionMetadata[] {
    const sessions = this.listSessions();
    const lowerQuery = query.toLowerCase();
    
    return sessions.filter(session => 
      session.name.toLowerCase().includes(lowerQuery) ||
      session.id.toLowerCase().includes(lowerQuery) ||
      (session.projectPath?.toLowerCase().includes(lowerQuery) ?? false)
    );
  }

  /**
   * 导出会话为 JSON
   */
  exportSession(sessionId: string): string | null {
    const session = this.loadSession(sessionId);
    if (!session) {
      return null;
    }
    return JSON.stringify(session, null, 2);
  }

  /**
   * 导入会话
   */
  importSession(sessionJson: string, newSessionId?: string): string | null {
    try {
      const session = JSON.parse(sessionJson) as PersistedSession;
      
      // 验证会话格式
      if (!session.metadata || !Array.isArray(session.messages)) {
        return null;
      }

      const sessionId = newSessionId || this.generateSessionId();
      const sessionPath = this.getSessionPath(sessionId);
      
      fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2));
      return sessionId;
    } catch (error) {
      console.error('Failed to import session:', error);
      return null;
    }
  }

  /**
   * 获取会话统计信息
   */
  getStats(): {
    totalSessions: number;
    totalMessages: number;
    oldestSession: SessionMetadata | null;
    newestSession: SessionMetadata | null;
  } {
    const sessions = this.listSessions();
    
    return {
      totalSessions: sessions.length,
      totalMessages: sessions.reduce((sum, s) => sum + s.messageCount, 0),
      oldestSession: sessions.length > 0 ? sessions[sessions.length - 1] : null,
      newestSession: sessions.length > 0 ? sessions[0] : null
    };
  }

  /**
   * 清空所有会话
   */
  clearAllSessions(): number {
    const sessions = this.listSessions();
    let count = 0;
    
    for (const session of sessions) {
      if (this.deleteSession(session.id)) {
        count++;
      }
    }
    
    return count;
  }
}

// 全局会话持久化实例
export const globalSessionPersistence = new SessionPersistence();
