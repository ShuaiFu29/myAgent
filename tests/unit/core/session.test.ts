/**
 * SessionManager 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { SessionManager } from '../../../src/core/session.js';
import type { SessionData } from '../../../src/core/session.js';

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
});
