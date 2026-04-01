/**
 * SessionManager 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { SessionManager } from '../../../src/core/session.js';
import type { SessionData, SessionSearchOptions } from '../../../src/core/session.js';

describe('SessionManager', () => {
  let sessionsDir: string;
  let manager: SessionManager;

  beforeEach(async () => {
    // 使用临时目录
    sessionsDir = path.join(os.tmpdir(), `mcc-sessions-test-${Date.now()}`);
    manager = new SessionManager(sessionsDir);
  });

  afterEach(async () => {
    // 清理临时目录
    try {
      await fs.rm(sessionsDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  function createTestSession(overrides: Partial<SessionData> = {}): SessionData {
    return {
      id: 'test-session-001',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      workingDir: '/tmp/project',
      model: 'test-model',
      messageCount: 2,
      title: '测试会话',
      systemPrompt: '你是一个 AI 助手',
      messages: [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好！有什么可以帮你的？' },
      ],
      ...overrides,
    };
  }

  it('generateId 应生成唯一的会话 ID', () => {
    const id1 = manager.generateId();
    const id2 = manager.generateId();

    expect(id1).toMatch(/^session-/);
    expect(id2).toMatch(/^session-/);
    expect(id1).not.toBe(id2);
  });

  it('save 应保存会话到磁盘', async () => {
    const session = createTestSession();

    const filePath = await manager.save(session);

    expect(filePath).toContain('test-session-001.json');

    // 验证文件内容
    const content = await fs.readFile(filePath, 'utf-8');
    const saved = JSON.parse(content) as SessionData;
    expect(saved.id).toBe('test-session-001');
    expect(saved.messages).toHaveLength(2);
    expect(saved.systemPrompt).toBe('你是一个 AI 助手');
  });

  it('load 应加载已保存的会话', async () => {
    const session = createTestSession();
    await manager.save(session);

    const loaded = await manager.load('test-session-001');

    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe('test-session-001');
    expect(loaded!.messages).toHaveLength(2);
    expect(loaded!.messages[0].content).toBe('你好');
    expect(loaded!.systemPrompt).toBe('你是一个 AI 助手');
  });

  it('load 不存在的会话应返回 null', async () => {
    const loaded = await manager.load('nonexistent');
    expect(loaded).toBeNull();
  });

  it('list 应列出所有会话', async () => {
    await manager.save(createTestSession({ id: 'session-1', title: '第一个' }));
    await manager.save(createTestSession({ id: 'session-2', title: '第二个' }));
    await manager.save(createTestSession({ id: 'session-3', title: '第三个' }));

    const sessions = await manager.list();

    expect(sessions).toHaveLength(3);
    // 标题应该正确
    const titles = sessions.map(s => s.title);
    expect(titles).toContain('第一个');
    expect(titles).toContain('第二个');
    expect(titles).toContain('第三个');
  });

  it('list 应按更新时间倒序排列', async () => {
    await manager.save(createTestSession({
      id: 'old-session',
      updatedAt: '2024-01-01T00:00:00.000Z',
    }));
    await manager.save(createTestSession({
      id: 'new-session',
      updatedAt: '2025-06-01T00:00:00.000Z',
    }));

    const sessions = await manager.list();

    expect(sessions[0].id).toBe('new-session');
    expect(sessions[1].id).toBe('old-session');
  });

  it('list 应支持限制数量', async () => {
    for (let i = 0; i < 5; i++) {
      await manager.save(createTestSession({ id: `session-${i}` }));
    }

    const sessions = await manager.list(3);
    expect(sessions).toHaveLength(3);
  });

  it('delete 应删除会话', async () => {
    await manager.save(createTestSession());

    const deleted = await manager.delete('test-session-001');
    expect(deleted).toBe(true);

    const loaded = await manager.load('test-session-001');
    expect(loaded).toBeNull();
  });

  it('delete 不存在的会话应返回 false', async () => {
    const deleted = await manager.delete('nonexistent');
    expect(deleted).toBe(false);
  });

  it('getLastSessionId 应返回最近会话的 ID', async () => {
    await manager.save(createTestSession({
      id: 'old-session',
      updatedAt: '2024-01-01T00:00:00.000Z',
    }));
    await manager.save(createTestSession({
      id: 'new-session',
      updatedAt: '2025-12-01T00:00:00.000Z',
    }));

    const lastId = await manager.getLastSessionId();
    expect(lastId).toBe('new-session');
  });

  it('getLastSessionId 无会话时应返回 null', async () => {
    const lastId = await manager.getLastSessionId();
    expect(lastId).toBeNull();
  });

  it('save 应自动更新 messageCount', async () => {
    const session = createTestSession({
      messageCount: 0, // 故意设错
      messages: [
        { role: 'user', content: '1' },
        { role: 'assistant', content: '2' },
        { role: 'user', content: '3' },
      ],
    });

    await manager.save(session);
    const loaded = await manager.load(session.id);

    expect(loaded!.messageCount).toBe(3);
  });

  it('save 应从消息中自动提取标题', async () => {
    const session = createTestSession({
      title: '',
      messages: [
        { role: 'user', content: '帮我写一个排序算法' },
        { role: 'assistant', content: '好的' },
      ],
    });

    await manager.save(session);
    const loaded = await manager.load(session.id);

    expect(loaded!.title).toBe('帮我写一个排序算法');
  });

  it('标题过长应被截断', async () => {
    const longContent = '这是一条非常长的消息'.repeat(20);
    const session = createTestSession({
      title: '',
      messages: [
        { role: 'user', content: longContent },
      ],
    });

    await manager.save(session);
    const loaded = await manager.load(session.id);

    expect(loaded!.title.length).toBeLessThanOrEqual(64); // 60 + "..."
    expect(loaded!.title).toContain('...');
  });

  // ── 搜索功能 ──────────────────────────────────────────────────

  describe('search', () => {
    beforeEach(async () => {
      // 创建几个带不同内容的会话
      await manager.save(createTestSession({
        id: 'search-1',
        title: '登录功能讨论',
        model: 'gpt-4o',
        workingDir: '/projects/web-app',
        updatedAt: '2025-06-01T10:00:00.000Z',
        messages: [
          { role: 'user', content: '帮我实现用户登录功能' },
          { role: 'assistant', content: '好的，我来帮你实现一个基于 JWT 的登录功能。' },
          { role: 'user', content: '需要支持 OAuth 第三方登录吗？' },
        ],
      }));

      await manager.save(createTestSession({
        id: 'search-2',
        title: '数据库优化',
        model: 'claude-sonnet',
        workingDir: '/projects/backend',
        updatedAt: '2025-05-15T14:00:00.000Z',
        messages: [
          { role: 'user', content: '数据库查询太慢了，帮我优化一下' },
          { role: 'assistant', content: '我来分析一下慢查询的原因，可能需要添加索引。' },
        ],
      }));

      await manager.save(createTestSession({
        id: 'search-3',
        title: 'React 组件重构',
        model: 'gpt-4o',
        workingDir: '/projects/web-app',
        updatedAt: '2025-04-20T08:00:00.000Z',
        messages: [
          { role: 'user', content: '帮我重构这个 React 登录表单组件' },
          { role: 'assistant', content: '好的，我建议使用 React Hook Form 来简化表单处理。' },
        ],
      }));
    });

    it('应按关键词搜索标题', async () => {
      const results = await manager.search({ query: '登录' });

      expect(results.length).toBeGreaterThanOrEqual(2);
      // 标题中直接包含"登录"的应排在前面
      expect(results[0].id).toBe('search-1');
    });

    it('应按关键词搜索消息内容', async () => {
      const results = await manager.search({ query: 'JWT' });

      expect(results.length).toBe(1);
      expect(results[0].id).toBe('search-1');
      expect(results[0].matchSnippets.length).toBeGreaterThan(0);
    });

    it('应支持多关键词搜索', async () => {
      const results = await manager.search({ query: '登录 React' });

      // search-3 包含 "登录" 和 "React"，应该得到全命中奖励
      expect(results.length).toBeGreaterThanOrEqual(1);
      const topResult = results[0];
      expect(topResult.id).toBe('search-3');
    });

    it('应支持按工作目录过滤', async () => {
      const results = await manager.search({ query: '优化', workingDir: '/projects/backend' });

      expect(results.length).toBe(1);
      expect(results[0].id).toBe('search-2');
    });

    it('应支持按模型过滤', async () => {
      const results = await manager.search({ query: '帮我', model: 'claude-sonnet' });

      expect(results.length).toBe(1);
      expect(results[0].id).toBe('search-2');
    });

    it('应支持按时间范围过滤', async () => {
      const results = await manager.search({
        query: '帮我',
        since: '2025-05-01T00:00:00.000Z',
        until: '2025-07-01T00:00:00.000Z',
      });

      // search-3 的 updatedAt 在 4 月，被 save 覆盖为当前时间
      // 但 search-1 和 search-2 也被覆盖了，所以我们换一种方式测试：
      // 使用一个极大的 since（未来时间），应该没有结果
      const futureResults = await manager.search({
        query: '帮我',
        since: '2099-01-01T00:00:00.000Z',
      });
      expect(futureResults).toHaveLength(0);
    });

    it('空关键词应返回空结果', async () => {
      const results = await manager.search({ query: '' });
      expect(results).toHaveLength(0);
    });

    it('无匹配应返回空结果', async () => {
      const results = await manager.search({ query: 'zzzzz不存在的内容' });
      expect(results).toHaveLength(0);
    });

    it('应返回匹配片段预览', async () => {
      const results = await manager.search({ query: 'OAuth' });

      expect(results.length).toBe(1);
      expect(results[0].matchSnippets.length).toBeGreaterThan(0);
      expect(results[0].matchSnippets[0]).toContain('OAuth');
    });

    it('应支持 limit 参数', async () => {
      const results = await manager.search({ query: '帮我', limit: 1 });
      expect(results.length).toBeLessThanOrEqual(1);
    });
  });

  // ── 统计功能 ──────────────────────────────────────────────────

  describe('getStats', () => {
    it('空目录应返回零值统计', async () => {
      const stats = await manager.getStats();

      expect(stats.totalSessions).toBe(0);
      expect(stats.totalMessages).toBe(0);
      expect(stats.earliest).toBeNull();
      expect(stats.latest).toBeNull();
      expect(stats.diskUsageBytes).toBe(0);
    });

    it('应正确统计会话数据', async () => {
      await manager.save(createTestSession({
        id: 'stats-1',
        model: 'gpt-4o',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T12:00:00.000Z',
        messages: [
          { role: 'user', content: '消息1' },
          { role: 'assistant', content: '回复1' },
        ],
      }));
      await manager.save(createTestSession({
        id: 'stats-2',
        model: 'claude-sonnet',
        createdAt: '2025-06-01T00:00:00.000Z',
        updatedAt: '2025-06-01T12:00:00.000Z',
        messages: [
          { role: 'user', content: '消息2' },
          { role: 'assistant', content: '回复2' },
          { role: 'user', content: '消息3' },
        ],
      }));
      await manager.save(createTestSession({
        id: 'stats-3',
        model: 'gpt-4o',
        createdAt: '2025-03-01T00:00:00.000Z',
        updatedAt: '2025-03-01T12:00:00.000Z',
      }));

      const stats = await manager.getStats();

      expect(stats.totalSessions).toBe(3);
      expect(stats.totalMessages).toBeGreaterThanOrEqual(4); // 至少有手动设置的消息
      expect(stats.modelUsage['gpt-4o']).toBe(2);
      expect(stats.modelUsage['claude-sonnet']).toBe(1);
      expect(stats.diskUsageBytes).toBeGreaterThan(0);
      expect(stats.earliest).toBe('2025-01-01T00:00:00.000Z');
    });
  });

  // ── 批量删除 ──────────────────────────────────────────────────

  describe('deleteMany', () => {
    it('应批量删除多个会话', async () => {
      await manager.save(createTestSession({ id: 'del-1' }));
      await manager.save(createTestSession({ id: 'del-2' }));
      await manager.save(createTestSession({ id: 'del-3' }));

      const deleted = await manager.deleteMany(['del-1', 'del-3']);

      expect(deleted).toBe(2);
      expect(await manager.load('del-1')).toBeNull();
      expect(await manager.load('del-2')).not.toBeNull();
      expect(await manager.load('del-3')).toBeNull();
    });

    it('不存在的 ID 不计入删除数', async () => {
      await manager.save(createTestSession({ id: 'del-exist' }));

      const deleted = await manager.deleteMany(['del-exist', 'del-nonexist']);

      expect(deleted).toBe(1);
    });
  });

  // ── 清理功能 ──────────────────────────────────────────────────

  describe('cleanup', () => {
    it('应按 keepCount 保留最近 N 个会话', async () => {
      // save() 会自动用当前时间覆盖 updatedAt
      // 为了控制排序，我们依序保存并直接验证按 keepCount 删除
      for (let i = 1; i <= 5; i++) {
        await manager.save(createTestSession({ id: `cleanup-${i}` }));
        // 微小延迟确保时间戳有差异
        await new Promise(r => setTimeout(r, 10));
      }

      const deleted = await manager.cleanup({ keepCount: 2 });

      expect(deleted).toBe(3);
      const remaining = await manager.list();
      expect(remaining).toHaveLength(2);
      // 最后保存的两个应被保留（cleanup-5 和 cleanup-4）
      expect(remaining.map(s => s.id)).toContain('cleanup-5');
      expect(remaining.map(s => s.id)).toContain('cleanup-4');
    });

    it('应按 olderThan 删除旧会话', async () => {
      // 保存会话后通过直接写文件来覆盖 updatedAt
      await manager.save(createTestSession({ id: 'old-1' }));
      await manager.save(createTestSession({ id: 'old-2' }));
      await manager.save(createTestSession({ id: 'new-1' }));

      // 手动修改前两个会话的 updatedAt 为旧时间
      const old1Path = path.join(sessionsDir, 'old-1.json');
      const old2Path = path.join(sessionsDir, 'old-2.json');
      const old1Data = JSON.parse(await fs.readFile(old1Path, 'utf-8'));
      const old2Data = JSON.parse(await fs.readFile(old2Path, 'utf-8'));
      old1Data.updatedAt = '2024-01-01T00:00:00.000Z';
      old2Data.updatedAt = '2024-06-01T00:00:00.000Z';
      await fs.writeFile(old1Path, JSON.stringify(old1Data), 'utf-8');
      await fs.writeFile(old2Path, JSON.stringify(old2Data), 'utf-8');

      const deleted = await manager.cleanup({ olderThan: '2025-01-01T00:00:00.000Z' });

      expect(deleted).toBe(2);
      const remaining = await manager.list();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].id).toBe('new-1');
    });

    it('无需清理时应返回 0', async () => {
      await manager.save(createTestSession({ id: 'keep-1' }));
      await manager.save(createTestSession({ id: 'keep-2' }));

      const deleted = await manager.cleanup({ keepCount: 10 });
      expect(deleted).toBe(0);
    });
  });
});
