/**
 * 会话数据库单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { SessionDatabase } from '../../src/core/session-database.js';
import type { Session } from '../../src/core/types.js';

describe('SessionDatabase', () => {
  let db: SessionDatabase;
  let testDbPath: string;

  beforeEach(async () => {
    testDbPath = path.join('/tmp', `test-sessions-${Date.now()}.db`);
    db = new SessionDatabase({ dbPath: testDbPath });
    await db.initialize();
  });

  afterEach(async () => {
    await db.close();
    // 清理测试文件
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
  });

  describe('会话 CRUD 操作', () => {
    it('应该保存和加载会话', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi there!' },
        ],
        createdAt: Date.now(),
        provider: 'test',
        model: 'test-model',
      };

      await db.saveSession(session);
      const loaded = await db.loadSession('test-1');

      expect(loaded).not.toBeNull();
      expect(loaded?.id).toBe('test-1');
      expect(loaded?.messages).toHaveLength(2);
    });

    it('应该列出所有会话', async () => {
      const session1: Session = {
        id: 'test-1',
        name: 'Session 1',
        messages: [],
        createdAt: Date.now(),
      };

      const session2: Session = {
        id: 'test-2',
        name: 'Session 2',
        messages: [],
        createdAt: Date.now(),
      };

      await db.saveSession(session1);
      await db.saveSession(session2);

      const sessions = await db.listSessions();
      expect(sessions).toHaveLength(2);
    });

    it('应该删除会话', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [],
        createdAt: Date.now(),
      };

      await db.saveSession(session);
      const deleted = await db.deleteSession('test-1');

      expect(deleted).toBe(true);

      const loaded = await db.loadSession('test-1');
      expect(loaded).toBeNull();
    });
  });

  describe('会话搜索', () => {
    it('应该按名称搜索会话', async () => {
      const session1: Session = {
        id: 'test-1',
        name: 'Python Project',
        messages: [],
        createdAt: Date.now(),
      };

      const session2: Session = {
        id: 'test-2',
        name: 'JavaScript Project',
        messages: [],
        createdAt: Date.now(),
      };

      await db.saveSession(session1);
      await db.saveSession(session2);

      const results = await db.searchSessions('Python');
      expect(results).toHaveLength(1);
      expect(results[0].name).toContain('Python');
    });
  });

  describe('数据库统计', () => {
    it('应该获取数据库统计', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi there!' },
        ],
        createdAt: Date.now(),
        provider: 'test',
        model: 'test-model',
      };

      await db.saveSession(session);

      const stats = await db.getStats();
      expect(stats.totalSessions).toBe(1);
      expect(stats.totalMessages).toBe(2);
      expect(stats.totalTokens).toBeGreaterThan(0);
    });
  });

  describe('导入导出', () => {
    it('应该导出会话', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [{ role: 'user', content: 'Hello' }],
        createdAt: Date.now(),
      };

      await db.saveSession(session);

      const exportPath = path.join('/tmp', `export-${Date.now()}.json`);
      const success = await db.exportSession('test-1', exportPath);

      expect(success).toBe(true);
      expect(fs.existsSync(exportPath)).toBe(true);

      // 清理
      fs.unlinkSync(exportPath);
    });

    it('应该导入会话', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [{ role: 'user', content: 'Hello' }],
        createdAt: Date.now(),
      };

      const importPath = path.join('/tmp', `import-${Date.now()}.json`);
      fs.writeFileSync(importPath, JSON.stringify(session), 'utf-8');

      const imported = await db.importSession(importPath);
      expect(imported).not.toBeNull();
      expect(imported?.id).toBe('test-1');

      // 清理
      fs.unlinkSync(importPath);
    });
  });

  describe('备份和恢复', () => {
    it('应该备份数据库', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [],
        createdAt: Date.now(),
      };

      await db.saveSession(session);

      const backupPath = await db.backup();
      expect(backupPath).not.toBeNull();
      expect(fs.existsSync(backupPath!)).toBe(true);

      // 清理
      if (backupPath && fs.existsSync(backupPath)) {
        fs.unlinkSync(backupPath);
      }
    });
  });

  describe('数据库优化', () => {
    it('应该优化数据库', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [],
        createdAt: Date.now(),
      };

      await db.saveSession(session);
      await db.optimize();

      const sessions = await db.listSessions();
      expect(sessions).toHaveLength(1);
    });
  });

  describe('数据库清空', () => {
    it('应该清空数据库', async () => {
      const session: Session = {
        id: 'test-1',
        name: 'Test Session',
        messages: [],
        createdAt: Date.now(),
      };

      await db.saveSession(session);
      await db.clear();

      const sessions = await db.listSessions();
      expect(sessions).toHaveLength(0);
    });
  });
});
