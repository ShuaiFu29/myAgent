/**
 * 数据库迁移单元测试
 */

import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { DatabaseMigration, predefinedMigrations } from '../../src/core/database-migration.js';

// 使用临时目录避免污染真实的 ~/.my-agent/migrations.json
const tmpDir = path.join(os.tmpdir(), `migration-test-${Date.now()}`);

describe('DatabaseMigration', () => {
  let migration: DatabaseMigration;

  beforeEach(() => {
    // 每个测试使用独立的历史文件，确保测试间隔离
    const historyPath = path.join(tmpDir, `migrations-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    migration = new DatabaseMigration({ historyPath });
  });

  afterAll(() => {
    // 清理临时目录
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  describe('迁移注册', () => {
    it('应该注册迁移', () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);

      expect(migration.getLatestVersion()).toBe(1);
    });

    it('应该防止重复注册', () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);

      expect(() => {
        migration.registerMigration(predefinedMigrations.v1_initializeDatabase);
      }).toThrow();
    });
  });

  describe('版本管理', () => {
    it('应该获取当前版本', () => {
      const currentVersion = migration.getCurrentVersion();
      expect(currentVersion).toBe(0);
    });

    it('应该获取最新版本', () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);
      migration.registerMigration(predefinedMigrations.v2_addSessionMetadata);

      expect(migration.getLatestVersion()).toBe(2);
    });
  });

  describe('迁移执行', () => {
    it('应该执行迁移', async () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);

      const data = { sessions: [] };
      const result = await migration.migrate(data);

      expect(result.version).toBe(1);
      expect(migration.getCurrentVersion()).toBe(1);
    });

    it('应该执行多个迁移', async () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);
      migration.registerMigration(predefinedMigrations.v2_addSessionMetadata);

      const data = { sessions: [{ id: 'test-session', name: 'Test' }] };
      const result = await migration.migrate(data);

      expect(migration.getCurrentVersion()).toBe(2);
      expect(result.sessions[0]?.tags).toBeDefined();
    });

    it('应该支持目标版本迁移', async () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);
      migration.registerMigration(predefinedMigrations.v2_addSessionMetadata);
      migration.registerMigration(predefinedMigrations.v3_addSessionStats);

      const data = { sessions: [] };
      await migration.migrate(data, 2);

      expect(migration.getCurrentVersion()).toBe(2);
    });
  });

  describe('迁移回滚', () => {
    it('应该回滚迁移', async () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);
      migration.registerMigration(predefinedMigrations.v2_addSessionMetadata);

      const data = { sessions: [] };
      await migration.migrate(data);

      await migration.rollback(data, 1);
      expect(migration.getCurrentVersion()).toBe(1);
    });
  });

  describe('迁移历史', () => {
    it('应该记录迁移历史', async () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);

      const data = { sessions: [] };
      await migration.migrate(data);

      const history = migration.getHistory();
      expect(history).toHaveLength(1);
      expect(history[0].version).toBe(1);
    });

    it('应该获取迁移统计', async () => {
      migration.registerMigration(predefinedMigrations.v1_initializeDatabase);

      const data = { sessions: [] };
      await migration.migrate(data);

      const stats = migration.getStats();
      expect(stats.totalMigrations).toBe(1);
      expect(stats.currentVersion).toBe(1);
      expect(stats.latestVersion).toBe(1);
    });
  });

  describe('预定义迁移', () => {
    it('v1 迁移应该初始化数据库', async () => {
      const data = { sessions: [] };
      const result = await predefinedMigrations.v1_initializeDatabase.up(data);

      expect(result.version).toBe(1);
      expect(result.timestamp).toBeDefined();
    });

    it('v2 迁移应该添加会话元数据', async () => {
      const data = {
        version: 1,
        sessions: [{ id: '1', name: 'Test' }],
      };

      const result = await predefinedMigrations.v2_addSessionMetadata.up(data);

      expect(result.sessions[0].tags).toBeDefined();
      expect(result.sessions[0].archived).toBe(false);
      expect(result.sessions[0].starred).toBe(false);
    });

    it('v3 迁移应该添加会话统计', async () => {
      const data = {
        version: 2,
        sessions: [{ id: '1', name: 'Test' }],
      };

      const result = await predefinedMigrations.v3_addSessionStats.up(data);

      expect(result.sessions[0].stats).toBeDefined();
      expect(result.sessions[0].stats.messageCount).toBe(0);
    });
  });
});
