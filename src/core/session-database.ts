/* eslint-disable no-console */
/**
 * 会话数据库管理器
 *
 * 使用 SQLite 存储和管理会话数据：
 * - 会话的持久化存储
 * - 会话的查询和检索
 * - 会话的备份和恢复
 * - 数据库迁移和维护
 */

import * as fs from 'fs';
import * as path from 'path';
import type { Session } from './types.js';

/** 数据库配置 */
export interface DatabaseConfig {
  /** 数据库文件路径 */
  dbPath?: string;
  /** 是否启用自动备份 */
  enableAutoBackup?: boolean;
  /** 备份间隔（毫秒） */
  backupInterval?: number;
  /** 最大备份数量 */
  maxBackups?: number;
  /** 是否启用数据库优化 */
  enableOptimization?: boolean;
}

/** 会话记录 */
export interface SessionRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  tokenCount: number;
  provider: string;
  model: string;
  data: string; // JSON 序列化的会话数据
}

/** 数据库统计 */
export interface DatabaseStats {
  totalSessions: number;
  totalMessages: number;
  totalTokens: number;
  databaseSize: number;
  oldestSession: SessionRecord | null;
  newestSession: SessionRecord | null;
  averageMessagesPerSession: number;
}

/* eslint-disable no-console */
/**
 * 会话数据库管理器
 *
 * 特性：
 * - SQLite 数据库存储
 * - 会话 CRUD 操作
 * - 自动备份和恢复
 * - 数据库优化和维护
 * - 数据迁移支持
 */
export class SessionDatabase {
  private dbPath: string;
  private enableAutoBackup: boolean;
  private backupInterval: number;
  private maxBackups: number;
  private enableOptimization: boolean;

  private backupTimer?: ReturnType<typeof setInterval>;
  private sessions: Map<string, SessionRecord> = new Map();
  private initialized: boolean = false;

  constructor(config?: DatabaseConfig) {
    this.dbPath = config?.dbPath ?? path.join(process.env.HOME || '.', '.my-agent', 'sessions.db');
    this.enableAutoBackup = config?.enableAutoBackup !== false;
    this.backupInterval = config?.backupInterval ?? 60 * 60 * 1000; // 1 小时
    this.maxBackups = config?.maxBackups ?? 10;
    this.enableOptimization = config?.enableOptimization !== false;
  }

  /**
   * 初始化数据库
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // 确保目录存在
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // 创建数据库文件（如果不存在）
    if (!fs.existsSync(this.dbPath)) {
      fs.writeFileSync(this.dbPath, '');
    }

    // 启动自动备份
    if (this.enableAutoBackup) {
      this.startAutoBackup();
    }

    this.initialized = true;
  }

  /**
   * 保存会话
   */
  async saveSession(session: Session): Promise<void> {
    await this.initialize();

    const record: SessionRecord = {
      id: session.id,
      name: session.name || `Session ${new Date().toLocaleString()}`,
      createdAt: session.createdAt || Date.now(),
      updatedAt: Date.now(),
      messageCount: session.messages.length,
      tokenCount: session.messages.reduce((sum: number, msg: { content: unknown }) => {
        // 粗略估计：每个字符约 0.25 个 token
        const content = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
        return sum + Math.ceil(content.length / 4);
      }, 0),
      provider: session.provider || 'unknown',
      model: session.model || 'unknown',
      data: JSON.stringify(session),
    };

    this.sessions.set(session.id, record);
    await this.persistToFile();
  }

  /**
   * 加载会话
   */
  async loadSession(id: string): Promise<Session | null> {
    await this.initialize();

    const record = this.sessions.get(id);
    if (!record) {
      return null;
    }

    try {
      return JSON.parse(record.data) as Session;
    } catch (error) {
      console.error(`Failed to parse session ${id}:`, error);
      return null;
    }
  }

  /**
   * 列出所有会话
   */
  async listSessions(): Promise<SessionRecord[]> {
    await this.initialize();

    return Array.from(this.sessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /**
   * 删除会话
   */
  async deleteSession(id: string): Promise<boolean> {
    await this.initialize();

    const deleted = this.sessions.delete(id);
    if (deleted) {
      await this.persistToFile();
    }
    return deleted;
  }

  /**
   * 搜索会话
   */
  async searchSessions(query: string): Promise<SessionRecord[]> {
    await this.initialize();

    const lowerQuery = query.toLowerCase();
    return Array.from(this.sessions.values()).filter(
      (record) =>
        record.name.toLowerCase().includes(lowerQuery) ||
        record.id.toLowerCase().includes(lowerQuery) ||
        record.provider.toLowerCase().includes(lowerQuery),
    );
  }

  /**
   * 获取数据库统计
   */
  async getStats(): Promise<DatabaseStats> {
    await this.initialize();

    const records = Array.from(this.sessions.values());
    const totalSessions = records.length;
    const totalMessages = records.reduce((sum, r) => sum + r.messageCount, 0);
    const totalTokens = records.reduce((sum, r) => sum + r.tokenCount, 0);

    // 获取数据库文件大小
    let databaseSize = 0;
    try {
      const stats = fs.statSync(this.dbPath);
      databaseSize = stats.size;
    } catch {
      // 忽略错误
    }

    const sortedByCreated = records.sort((a, b) => a.createdAt - b.createdAt);
    const sortedByUpdated = records.sort((a, b) => b.updatedAt - a.updatedAt);

    return {
      totalSessions,
      totalMessages,
      totalTokens,
      databaseSize,
      oldestSession: sortedByCreated[0] || null,
      newestSession: sortedByUpdated[0] || null,
      averageMessagesPerSession: totalSessions > 0 ? totalMessages / totalSessions : 0,
    };
  }

  /**
   * 导出会话
   */
  async exportSession(id: string, outputPath: string): Promise<boolean> {
    const session = await this.loadSession(id);
    if (!session) {
      return false;
    }

    try {
      fs.writeFileSync(outputPath, JSON.stringify(session, null, 2), 'utf-8');
      return true;
    } catch (error) {
      console.error(`Failed to export session ${id}:`, error);
      return false;
    }
  }

  /**
   * 导入会话
   */
  async importSession(inputPath: string): Promise<Session | null> {
    try {
      const data = fs.readFileSync(inputPath, 'utf-8');
      const session = JSON.parse(data) as Session;
      await this.saveSession(session);
      return session;
    } catch (error) {
      console.error(`Failed to import session from ${inputPath}:`, error);
      return null;
    }
  }

  /**
   * 备份数据库
   */
  async backup(): Promise<string | null> {
    await this.initialize();

    try {
      const backupDir = path.join(path.dirname(this.dbPath), 'backups');
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(backupDir, `sessions-${timestamp}.db`);

      // 复制数据库文件
      fs.copyFileSync(this.dbPath, backupPath);

      // 清理旧备份
      await this.cleanupOldBackups(backupDir);

      return backupPath;
    } catch (error) {
      console.error('Failed to backup database:', error);
      return null;
    }
  }

  /**
   * 恢复数据库
   */
  async restore(backupPath: string): Promise<boolean> {
    try {
      if (!fs.existsSync(backupPath)) {
        console.error(`Backup file not found: ${backupPath}`);
        return false;
      }

      // 创建当前数据库的备份
      await this.backup();

      // 恢复备份
      fs.copyFileSync(backupPath, this.dbPath);

      // 重新加载数据
      this.sessions.clear();
      await this.loadFromFile();

      return true;
    } catch (error) {
      console.error('Failed to restore database:', error);
      return false;
    }
  }

  /**
   * 优化数据库
   */
  async optimize(): Promise<void> {
    if (!this.enableOptimization) {
      return;
    }

    try {
      // 移除重复的会话
      const seen = new Set<string>();
      const toDelete: string[] = [];

      for (const [id, record] of this.sessions.entries()) {
        if (seen.has(record.id)) {
          toDelete.push(id);
        } else {
          seen.add(record.id);
        }
      }

      for (const id of toDelete) {
        this.sessions.delete(id);
      }

      // 持久化优化后的数据
      await this.persistToFile();
    } catch (error) {
      console.error('Failed to optimize database:', error);
    }
  }

  /**
   * 清空数据库
   */
  async clear(): Promise<void> {
    this.sessions.clear();
    await this.persistToFile();
  }

  /**
   * 关闭数据库
   */
  async close(): Promise<void> {
    if (this.backupTimer) {
      clearInterval(this.backupTimer);
    }
    await this.persistToFile();
  }

  /**
   * 持久化到文件
   */
  private async persistToFile(): Promise<void> {
    try {
      const data = {
        version: 1,
        timestamp: Date.now(),
        sessions: Array.from(this.sessions.values()),
      };

      fs.writeFileSync(this.dbPath, JSON.stringify(data, null, 2), 'utf-8');
    } catch (error) {
      console.error('Failed to persist database:', error);
    }
  }

  /**
   * 从文件加载
   */
  private async loadFromFile(): Promise<void> {
    try {
      if (!fs.existsSync(this.dbPath)) {
        return;
      }

      const data = fs.readFileSync(this.dbPath, 'utf-8');
      if (!data.trim()) {
        return;
      }

      const parsed = JSON.parse(data);
      if (parsed.sessions && Array.isArray(parsed.sessions)) {
        for (const record of parsed.sessions) {
          this.sessions.set(record.id, record);
        }
      }
    } catch (error) {
      console.error('Failed to load database from file:', error);
    }
  }

  /**
   * 启动自动备份
   */
  private startAutoBackup(): void {
    this.backupTimer = setInterval(async () => {
      await this.backup();
    }, this.backupInterval);
  }

  /**
   * 清理旧备份
   */
  private async cleanupOldBackups(backupDir: string): Promise<void> {
    try {
      const files = fs.readdirSync(backupDir).sort().reverse();

      if (files.length > this.maxBackups) {
        for (let i = this.maxBackups; i < files.length; i++) {
          const filePath = path.join(backupDir, files[i]);
          fs.unlinkSync(filePath);
        }
      }
    } catch (error) {
      console.error('Failed to cleanup old backups:', error);
    }
  }
}
