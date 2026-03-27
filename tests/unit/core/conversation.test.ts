/**
 * ConversationManager 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConversationManager, type ConversationData } from '../../../src/core/conversation.js';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { Message } from '../../../src/core/types.js';

describe('ConversationManager', () => {
  let tmpDir: string;
  let manager: ConversationManager;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'conv-test-'));
    manager = new ConversationManager(tmpDir);
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  /** 创建测试用对话数据 */
  function makeConversation(name: string, messages: Message[] = [], overrides: Partial<ConversationData> = {}): ConversationData {
    return {
      name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      workingDir: '/tmp/project',
      model: 'test-model',
      messageCount: messages.length,
      systemPrompt: '你是AI助手',
      messages,
      ...overrides,
    };
  }

  it('保存对话 — save 后文件正确写入', async () => {
    const data = makeConversation('fix-login', [
      { role: 'user', content: '帮我修复登录问题' },
      { role: 'assistant', content: '好的' },
    ]);

    await manager.save('fix-login', data);

    const loaded = await manager.load('fix-login');
    expect(loaded).not.toBeNull();
    expect(loaded!.name).toBe('fix-login');
    expect(loaded!.messages).toHaveLength(2);
  });

  it('加载对话 — load 返回完整数据', async () => {
    const data = makeConversation('debug-api', [
      { role: 'user', content: 'API 出错了' },
    ]);
    data.model = 'moonshot-v1-32k';

    await manager.save('debug-api', data);
    const loaded = await manager.load('debug-api');

    expect(loaded).not.toBeNull();
    expect(loaded!.model).toBe('moonshot-v1-32k');
    expect(loaded!.systemPrompt).toBe('你是AI助手');
    expect(loaded!.messages[0].content).toBe('API 出错了');
  });

  it('加载不存在的对话 — 返回 null', async () => {
    const loaded = await manager.load('not-exist');
    expect(loaded).toBeNull();
  });

  it('列出对话 — list 按更新时间倒序返回', async () => {
    await manager.save('conv-a', makeConversation('conv-a', [
      { role: 'user', content: '第一个对话' },
    ], { updatedAt: '2026-01-01T00:00:00Z' }));

    await manager.save('conv-b', makeConversation('conv-b', [
      { role: 'user', content: '第二个对话内容比较长一些' },
    ], { updatedAt: '2026-01-03T00:00:00Z' }));

    await manager.save('conv-c', makeConversation('conv-c', [
      { role: 'user', content: '第三个' },
    ], { updatedAt: '2026-01-02T00:00:00Z' }));

    const list = await manager.list();
    expect(list).toHaveLength(3);
    expect(list[0].name).toBe('conv-b'); // 最新
    expect(list[1].name).toBe('conv-c');
    expect(list[2].name).toBe('conv-a'); // 最旧
  });

  it('列出空目录 — 无对话时返回空数组', async () => {
    const list = await manager.list();
    expect(list).toEqual([]);
  });

  it('删除对话 — remove 后 exists 返回 false', async () => {
    await manager.save('to-delete', makeConversation('to-delete'));
    expect(await manager.exists('to-delete')).toBe(true);

    const removed = await manager.remove('to-delete');
    expect(removed).toBe(true);
    expect(await manager.exists('to-delete')).toBe(false);
  });

  it('删除不存在的对话 — 返回 false', async () => {
    const removed = await manager.remove('not-exist');
    expect(removed).toBe(false);
  });

  it('存在性检查 — exists 正确返回 true/false', async () => {
    expect(await manager.exists('test-conv')).toBe(false);
    await manager.save('test-conv', makeConversation('test-conv'));
    expect(await manager.exists('test-conv')).toBe(true);
  });

  it('提取最近上下文 — extractContext recent 返回最后 N 条消息的文本', async () => {
    const messages: Message[] = [
      { role: 'user', content: '消息1' },
      { role: 'assistant', content: '回复1' },
      { role: 'user', content: '消息2' },
      { role: 'assistant', content: '回复2' },
    ];

    await manager.save('ref-conv', makeConversation('ref-conv', messages));

    const context = await manager.extractContext('ref-conv', 'recent', 10);
    expect(context).not.toBeNull();
    expect(context).toContain('ref-conv');
    expect(context).toContain('消息1');
    expect(context).toContain('回复2');
  });

  it('提取上下文可配置数量 — count=2 时返回最后 2 条', async () => {
    const messages: Message[] = [
      { role: 'user', content: '旧消息' },
      { role: 'assistant', content: '旧回复' },
      { role: 'user', content: '新消息' },
      { role: 'assistant', content: '新回复' },
    ];

    await manager.save('ref-conv', makeConversation('ref-conv', messages));

    const context = await manager.extractContext('ref-conv', 'recent', 2);
    expect(context).not.toBeNull();
    expect(context).toContain('新消息');
    expect(context).toContain('新回复');
    expect(context).not.toContain('旧消息');
  });

  it('提取空对话上下文 — 空消息列表返回 null', async () => {
    await manager.save('empty-conv', makeConversation('empty-conv', []));

    const context = await manager.extractContext('empty-conv');
    expect(context).toBeNull();
  });

  it('对话预览生成 — preview 为第一条用户消息的前 50 字符', async () => {
    const longMsg = 'A'.repeat(80); // 明确超过 50 字符
    await manager.save('preview-conv', makeConversation('preview-conv', [
      { role: 'user', content: longMsg },
    ]));

    const list = await manager.list();
    expect(list[0].preview.length).toBeLessThanOrEqual(53); // 50 + '...'
    expect(list[0].preview).toContain('...');
    expect(list[0].preview.startsWith('AAAA')).toBe(true);
  });

  it('名称合法性校验 — 含特殊字符的名称被拒绝', async () => {
    expect(ConversationManager.isValidName('fix-login')).toBe(true);
    expect(ConversationManager.isValidName('task_123')).toBe(true);
    expect(ConversationManager.isValidName('MyConv')).toBe(true);

    expect(ConversationManager.isValidName('')).toBe(false);
    expect(ConversationManager.isValidName('has space')).toBe(false);
    expect(ConversationManager.isValidName('../escape')).toBe(false);
    expect(ConversationManager.isValidName('path/slash')).toBe(false);
    expect(ConversationManager.isValidName('a'.repeat(65))).toBe(false);

    // 保存非法名称应抛错
    await expect(
      manager.save('bad name', makeConversation('bad name'))
    ).rejects.toThrow('不合法');
  });

  it('覆盖保存 — 同名 save 覆盖旧数据', async () => {
    await manager.save('update-test', makeConversation('update-test', [
      { role: 'user', content: 'v1' },
    ]));

    await manager.save('update-test', makeConversation('update-test', [
      { role: 'user', content: 'v2-updated' },
      { role: 'assistant', content: 'v2-reply' },
    ]));

    const loaded = await manager.load('update-test');
    expect(loaded).not.toBeNull();
    expect(loaded!.messages).toHaveLength(2);
    expect(loaded!.messages[0].content).toBe('v2-updated');
  });
});
