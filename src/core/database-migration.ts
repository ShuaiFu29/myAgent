/**
 * 数据库迁移管理器
 *
 * 管理数据库版本和迁移：
 * - 版本管理
 * - 数据迁移
 * - 向后兼容性
 * - 迁移历史记录
 */

import * as fs from 'fs';
import * as path from 'path';

/** 迁移定义 */
export interface Migration {
  version: number;
  name: string;
  description: string;
  up: (data: any) => Promise<any>;
  down: (data: any) => Promise<any>;
}

/** 迁移历史 */
export interface MigrationHistory {
  version: number;
  name: string;
  appliedAt: number;
  duration: number;
}

/** 迁移配置 */
export interface MigrationConfig {
  /** 迁移历史文件路径 */
  historyPath?: string;
  /** 是否自动迁移 */
  autoMigrate?: boolean;
}

/**
 * 数据库迁移管理器
 *
 * 特性：
 * - 版本管理
 * - 数据迁移
 * - 向后兼容性
 * - 迁移历史记录
 */
export class DatabaseMigration {
  private migrations: Map<number, Migration> = new Map();
  private historyPath: string;
  private autoMigrate: boolean;
  private history: MigrationHistory[] = [];

  constructor(config?: MigrationConfig) {
    this.historyPath = config?.historyPath ?? path.join(process.env.HOME || '.', '.my-claude-code', 'migrations.json');
    this.autoMigrate = config?.autoMigrate !== false;
    this.loadHistory();
  }

  /**
   * 注册迁移
   */
  registerMigration(migration: Migration): void {
    if (this.migrations.has(migration.version)) {
      throw new Error(`Migration version ${migration.version} already registered`);
    }
    this.migrations.set(migration.version, migration);
  }

  /**
   * 获取当前版本
   */
  getCurrentVersion(): number {
    if (this.history.length === 0) {
      return 0;
    }
    return this.history[this.history.length - 1].version;
  }

  /**
   * 获取最新版本
   */
  getLatestVersion(): number {
    let latest = 0;
    for (const version of this.migrations.keys()) {
      if (version > latest) {
        latest = version;
      }
    }
    return latest;
  }

  /**
   * 执行迁移
   */
  async migrate(data: any, targetVersion?: number): Promise<any> {
    const currentVersion = this.getCurrentVersion();
    const latestVersion = targetVersion ?? this.getLatestVersion();

    if (currentVersion === latestVersion) {
      return data;
    }

    if (currentVersion > latestVersion) {
      // 回滚
      return this.rollback(data, latestVersion);
    }

    // 升级
    let result = data;
    for (let version = currentVersion + 1; version <= latestVersion; version++) {
      const migration = this.migrations.get(version);
      if (!migration) {
        throw new Error(`Migration version ${version} not found`);
      }

      const startTime = Date.now();
      try {
        result = await migration.up(result);
        const duration = Date.now() - startTime;

        this.history.push({
          version,
          name: migration.name,
          appliedAt: Date.now(),
          duration,
        });

        await this.saveHistory();
      } catch (error) {
        throw new Error(`Migration ${version} failed: ${(error as Error).message}`);
      }
    }

    return result;
  }

  /**
   * 回滚迁移
   */
  async rollback(data: any, targetVersion: number): Promise<any> {
    const currentVersion = this.getCurrentVersion();

    if (currentVersion <= targetVersion) {
      return data;
    }

    let result = data;
    for (let version = currentVersion; version > targetVersion; version--) {
      const migration = this.migrations.get(version);
      if (!migration) {
        throw new Error(`Migration version ${version} not found`);
      }

      const startTime = Date.now();
      try {
        result = await migration.down(result);
        const duration = Date.now() - startTime;

        // 从历史中移除
        this.history = this.history.filter((h) => h.version !== version);
        await this.saveHistory();
      } catch (error) {
        throw new Error(`Rollback ${version} failed: ${(error as Error).message}`);
      }
    }

    return result;
  }

  /**
   * 获取迁移历史
   */
  getHistory(): MigrationHistory[] {
    return [...this.history];
  }

  /**
   * 获取迁移统计
   */
  getStats(): {
    totalMigrations: number;
    currentVersion: number;
    latestVersion: number;
    totalDuration: number;
    averageDuration: number;
  } {
    const totalDuration = this.history.reduce((sum, h) => sum + h.duration, 0);
    return {
      totalMigrations: this.history.length,
      currentVersion: this.getCurrentVersion(),
      latestVersion: this.getLatestVersion(),
      totalDuration,
      averageDuration: this.history.length > 0 ? totalDuration / this.history.length : 0,
    };
  }

  /**
   * 保存历史
   */
  private async saveHistory(): Promise<void> {
    try {
      const dir = path.dirname(this.historyPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(this.historyPath, JSON.stringify(this.history, null, 2), 'utf-8');
    } catch (error) {
      console.error('Failed to save migration history:', error);
    }
  }

  /**
   * 加载历史
   */
  private loadHistory(): void {
    try {
      if (fs.existsSync(this.historyPath)) {
        const data = fs.readFileSync(this.historyPath, 'utf-8');
        this.history = JSON.parse(data);
      }
    } catch (error) {
      console.error('Failed to load migration history:', error);
      this.history = [];
    }
  }
}

/**
 * 预定义的迁移
 */
export const predefinedMigrations = {
  /**
   * 迁移 v1：初始化会话数据库
   */
  v1_initializeDatabase: {
    version: 1,
    name: 'Initialize Database',
    description: 'Create initial database schema',
    up: async (data: any) => {
      return {
        version: 1,
        timestamp: Date.now(),
        sessions: data.sessions || [],
      };
    },
    down: async (data: any) => {
      return {
        sessions: data.sessions || [],
      };
    },
  } as Migration,

  /**
   * 迁移 v2：添加会话元数据
   */
  v2_addSessionMetadata: {
    version: 2,
    name: 'Add Session Metadata',
    description: 'Add metadata fields to sessions',
    up: async (data: any) => {
      const sessions = (data.sessions || []).map((session: any) => ({
        ...session,
        tags: session.tags || [],
        archived: session.archived || false,
        starred: session.starred || false,
      }));

      return {
        ...data,
        sessions,
      };
    },
    down: async (data: any) => {
      const sessions = (data.sessions || []).map((session: any) => {
        const { tags, archived, starred, ...rest } = session;
        return rest;
      });

      return {
        ...data,
        sessions,
      };
    },
  } as Migration,

  /**
   * 迁移 v3：添加会话统计
   */
  v3_addSessionStats: {
    version: 3,
    name: 'Add Session Statistics',
    description: 'Add statistics to sessions',
    up: async (data: any) => {
      const sessions = (data.sessions || []).map((session: any) => ({
        ...session,
        stats: session.stats || {
          messageCount: 0,
          tokenCount: 0,
          duration: 0,
        },
      }));

      return {
        ...data,
        sessions,
      };
    },
    down: async (data: any) => {
      const sessions = (data.sessions || []).map((session: any) => {
        const { stats, ...rest } = session;
        return rest;
      });

      return {
        ...data,
        sessions,
      };
    },
  } as Migration,
};
