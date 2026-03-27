/**
 * BranchManager 单元测试
 *
 * 覆盖：
 * - isValidBranchName（隐含通过 createBranch）
 * - resolveBranchMessages（导出工具函数）
 * - BranchManager: load/save/exists/remove/listConversations
 * - initForConversation
 * - createBranch
 * - switchBranch（含分支记忆保存与加载）
 * - pushMessages
 * - deleteBranch
 * - getBranchMemory / setBranchMemory / appendBranchMemory
 * - renderTree / renderList
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  BranchManager,
  resolveBranchMessages,
  type BranchTree,
} from '../../../src/core/branch-manager.js';
import type { Message } from '../../../src/core/types.js';

// ──────────────────────────────────────────────────
// 辅助工具
// ──────────────────────────────────────────────────

function makeMsg(role: 'user' | 'assistant', text: string): Message {
  return { role, content: text };
}

function makeMessages(count: number): Message[] {
  return Array.from({ length: count }, (_, i) =>
    makeMsg(i % 2 === 0 ? 'user' : 'assistant', `消息 ${i}`),
  );
}

// ──────────────────────────────────────────────────
// 测试套件
// ──────────────────────────────────────────────────

describe('resolveBranchMessages', () => {
  it('main 分支返回自身全部消息', () => {
    const msgs = makeMessages(4);
    const tree: BranchTree = {
      conversationName: 'test',
      currentBranch: 'main',
      updatedAt: '',
      branches: {
        main: { name: 'main', parentName: null, forkIndex: null, messages: msgs, createdAt: '', updatedAt: '' },
      },
    };
    expect(resolveBranchMessages(tree, 'main')).toEqual(msgs);
  });

  it('子分支 = 父链[:forkIndex] + 自身消息', () => {
    const parentMsgs = makeMessages(6);
    const childMsgs = [makeMsg('user', 'child-0'), makeMsg('assistant', 'child-1')];
    const tree: BranchTree = {
      conversationName: 'test',
      currentBranch: 'feat',
      updatedAt: '',
      branches: {
        main: { name: 'main', parentName: null, forkIndex: null, messages: parentMsgs, createdAt: '', updatedAt: '' },
        feat: { name: 'feat', parentName: 'main', forkIndex: 4, messages: childMsgs, createdAt: '', updatedAt: '' },
      },
    };
    const resolved = resolveBranchMessages(tree, 'feat');
    expect(resolved).toHaveLength(4 + 2);
    expect(resolved.slice(0, 4)).toEqual(parentMsgs.slice(0, 4));
    expect(resolved.slice(4)).toEqual(childMsgs);
  });

  it('三层嵌套分支正确拼接', () => {
    const tree: BranchTree = {
      conversationName: 'test',
      currentBranch: 'c',
      updatedAt: '',
      branches: {
        main: {
          name: 'main', parentName: null, forkIndex: null,
          messages: [makeMsg('user', 'root-0'), makeMsg('assistant', 'root-1'), makeMsg('user', 'root-2')],
          createdAt: '', updatedAt: '',
        },
        b: {
          name: 'b', parentName: 'main', forkIndex: 2,
          messages: [makeMsg('user', 'b-0')],
          createdAt: '', updatedAt: '',
        },
        c: {
          name: 'c', parentName: 'b', forkIndex: 3,
          messages: [makeMsg('user', 'c-0')],
          createdAt: '', updatedAt: '',
        },
      },
    };
    const resolved = resolveBranchMessages(tree, 'c');
    // main[:2] + b[0] + c[0] = 4 条
    expect(resolved).toHaveLength(4);
    expect(resolved[0].content).toBe('root-0');
    expect(resolved[1].content).toBe('root-1');
    expect(resolved[2].content).toBe('b-0');
    expect(resolved[3].content).toBe('c-0');
  });

  it('分支不存在时返回空数组', () => {
    const tree: BranchTree = {
      conversationName: 'test', currentBranch: 'main', updatedAt: '',
      branches: {
        main: { name: 'main', parentName: null, forkIndex: null, messages: [], createdAt: '', updatedAt: '' },
      },
    };
    expect(resolveBranchMessages(tree, 'nonexist')).toEqual([]);
  });
});

// ──────────────────────────────────────────────────
// BranchManager 集成测试（真实文件 I/O）
// ──────────────────────────────────────────────────

describe('BranchManager', () => {
  let tmpDir: string;
  let manager: BranchManager;
  const CONV = 'test-conv';

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'branch-test-'));
    manager = new BranchManager(tmpDir);
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  // ── 持久化 ───────────────────────────────────────

  describe('load / save / exists / remove', () => {
    it('加载不存在的对话返回 null', async () => {
      expect(await manager.load('no-such')).toBeNull();
    });

    it('exists 对不存在的对话返回 false', async () => {
      expect(await manager.exists('no-such')).toBe(false);
    });

    it('save 后 load 能还原数据', async () => {
      const msgs = makeMessages(2);
      const tree = await manager.initForConversation(CONV, msgs);
      const loaded = await manager.load(CONV);
      expect(loaded).not.toBeNull();
      expect(loaded!.conversationName).toBe(CONV);
      expect(loaded!.branches.main.messages).toHaveLength(2);
    });

    it('exists 在保存后返回 true', async () => {
      await manager.initForConversation(CONV, []);
      expect(await manager.exists(CONV)).toBe(true);
    });

    it('remove 删除后 exists 返回 false', async () => {
      await manager.initForConversation(CONV, []);
      await manager.remove(CONV);
      expect(await manager.exists(CONV)).toBe(false);
    });

    it('remove 不存在的文件返回 false', async () => {
      expect(await manager.remove('ghost')).toBe(false);
    });
  });

  describe('listConversations', () => {
    it('没有任何对话时返回空数组', async () => {
      expect(await manager.listConversations()).toEqual([]);
    });

    it('保存多个对话后能全部列出', async () => {
      await manager.initForConversation('alpha', []);
      await manager.initForConversation('beta', []);
      const list = await manager.listConversations();
      expect(list.sort()).toEqual(['alpha', 'beta']);
    });
  });

  // ── initForConversation ──────────────────────────

  describe('initForConversation', () => {
    it('首次初始化：创建带 main 分支的树', async () => {
      const msgs = makeMessages(3);
      const tree = await manager.initForConversation(CONV, msgs);
      expect(tree.currentBranch).toBe('main');
      expect(tree.branches.main).toBeDefined();
      expect(tree.branches.main.parentName).toBeNull();
      expect(tree.branches.main.messages).toHaveLength(3);
    });

    it('重复初始化：返回已有树，不覆盖', async () => {
      const msgs1 = makeMessages(2);
      await manager.initForConversation(CONV, msgs1);

      const msgs2 = makeMessages(5);
      const tree2 = await manager.initForConversation(CONV, msgs2);
      // 不应被第二次初始化覆盖
      expect(tree2.branches.main.messages).toHaveLength(2);
    });
  });

  // ── createBranch ────────────────────────────────

  describe('createBranch', () => {
    it('正常创建子分支', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      const { tree, error } = await manager.createBranch(CONV, 'feature/a', msgs, 'main');
      expect(error).toBeUndefined();
      expect(tree.branches['feature/a']).toBeDefined();
      expect(tree.branches['feature/a'].parentName).toBe('main');
      expect(tree.branches['feature/a'].forkIndex).toBe(4);
      expect(tree.branches['feature/a'].messages).toHaveLength(0);
    });

    it('非法分支名返回 error', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      const { error } = await manager.createBranch(CONV, 'bad name!', msgs, 'main');
      expect(error).toMatch(/不合法/);
    });

    it('重名分支返回 error', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'dup', msgs, 'main');
      const { error } = await manager.createBranch(CONV, 'dup', msgs, 'main');
      expect(error).toMatch(/已存在/);
    });

    it('父分支不存在返回 error', async () => {
      await manager.initForConversation(CONV, []);
      const { error } = await manager.createBranch(CONV, 'x', [], 'ghost-parent');
      expect(error).toMatch(/不存在于记录中/);
    });

    it('带描述信息正确存储', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      const { tree } = await manager.createBranch(CONV, 'desc-branch', msgs, 'main', '这是描述');
      expect(tree.branches['desc-branch'].description).toBe('这是描述');
    });
  });

  // ── pushMessages ────────────────────────────────

  describe('pushMessages', () => {
    it('main 分支推送后整个 messages 被替换', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      const newMsgs = makeMessages(6);
      await manager.pushMessages(CONV, 'main', newMsgs);
      const tree = await manager.load(CONV);
      expect(tree!.branches.main.messages).toHaveLength(6);
    });

    it('子分支只存储 forkIndex 之后的消息', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'feat', msgs, 'main');
      const newMsgs = [...msgs, makeMsg('user', 'extra-1'), makeMsg('assistant', 'extra-2')];
      await manager.pushMessages(CONV, 'feat', newMsgs);
      const tree = await manager.load(CONV);
      // feat.forkIndex = 4，所以只存后 2 条
      expect(tree!.branches.feat.messages).toHaveLength(2);
    });
  });

  // ── switchBranch ────────────────────────────────

  describe('switchBranch', () => {
    it('切换到已有分支成功', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'feat', msgs, 'main');

      const { messages, tree, error } = await manager.switchBranch(CONV, 'feat', msgs, 'main');
      expect(error).toBeUndefined();
      expect(tree.currentBranch).toBe('feat');
      expect(messages).toHaveLength(4); // feat 无独立消息，等同于 main
    });

    it('切换到不存在的分支返回 error', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      const { error } = await manager.switchBranch(CONV, 'ghost', msgs, 'main');
      expect(error).toMatch(/不存在/);
    });

    it('切换到当前分支返回 error', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      const { error } = await manager.switchBranch(CONV, 'main', msgs, 'main');
      expect(error).toMatch(/已经在/);
    });

    it('切换时保存当前分支记忆', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'feat', msgs, 'main');

      // 从 main 切换到 feat，并保存 main 的分支记忆
      await manager.switchBranch(CONV, 'feat', msgs, 'main', '- main 的记忆');
      const tree = await manager.load(CONV);
      expect(tree!.branches.main.branchMemory).toBe('- main 的记忆');
    });

    it('切换后返回目标分支的 branchMemory', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'feat', msgs, 'main');
      // 先给 feat 设置记忆
      await manager.setBranchMemory(CONV, 'feat', '- feat 专属记忆');

      const { branchMemory } = await manager.switchBranch(CONV, 'feat', msgs, 'main');
      expect(branchMemory).toBe('- feat 专属记忆');
    });

    it('目标分支无记忆时返回空字符串', async () => {
      const msgs = makeMessages(4);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'feat', msgs, 'main');
      const { branchMemory } = await manager.switchBranch(CONV, 'feat', msgs, 'main');
      expect(branchMemory).toBe('');
    });
  });

  // ── 分支记忆操作 ────────────────────────────────

  describe('getBranchMemory / setBranchMemory / appendBranchMemory', () => {
    beforeEach(async () => {
      await manager.initForConversation(CONV, makeMessages(2));
    });

    it('getBranchMemory 初始返回空字符串', async () => {
      expect(await manager.getBranchMemory(CONV, 'main')).toBe('');
    });

    it('setBranchMemory 可写入并读回', async () => {
      await manager.setBranchMemory(CONV, 'main', '- 记忆 A\n- 记忆 B');
      expect(await manager.getBranchMemory(CONV, 'main')).toBe('- 记忆 A\n- 记忆 B');
    });

    it('setBranchMemory 传入 existingTree 参数时正常工作', async () => {
      const tree = await manager.load(CONV);
      await manager.setBranchMemory(CONV, 'main', '使用 existingTree', tree!);
      expect(await manager.getBranchMemory(CONV, 'main')).toBe('使用 existingTree');
    });

    it('appendBranchMemory 首次追加无分隔符', async () => {
      const result = await manager.appendBranchMemory(CONV, 'main', '- 第一条');
      expect(result).toBe('- 第一条');
      expect(await manager.getBranchMemory(CONV, 'main')).toBe('- 第一条');
    });

    it('appendBranchMemory 再次追加换行分隔', async () => {
      await manager.setBranchMemory(CONV, 'main', '- 已有');
      const result = await manager.appendBranchMemory(CONV, 'main', '- 新增');
      expect(result).toBe('- 已有\n- 新增');
    });

    it('setBranchMemory 对不存在的分支返回 null', async () => {
      const result = await manager.setBranchMemory(CONV, 'ghost', 'x');
      expect(result).toBeNull();
    });

    it('getBranchMemory 对不存在的对话返回空字符串', async () => {
      expect(await manager.getBranchMemory('no-conv', 'main')).toBe('');
    });
  });

  // ── deleteBranch ────────────────────────────────

  describe('deleteBranch', () => {
    it('正常删除子分支', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'to-delete', msgs, 'main');
      const { tree, error } = await manager.deleteBranch(CONV, 'to-delete', 'main');
      expect(error).toBeUndefined();
      expect(tree.branches['to-delete']).toBeUndefined();
    });

    it('不能删除 main 分支', async () => {
      await manager.initForConversation(CONV, []);
      const { error } = await manager.deleteBranch(CONV, 'main', 'feat');
      expect(error).toMatch(/不能删除 main/);
    });

    it('不能删除当前所在分支', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'active', msgs, 'main');
      const { error } = await manager.deleteBranch(CONV, 'active', 'active');
      expect(error).toMatch(/不能删除当前/);
    });

    it('不能删除有子分支的分支', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'parent', msgs, 'main');
      await manager.createBranch(CONV, 'child', msgs, 'parent');
      const { error } = await manager.deleteBranch(CONV, 'parent', 'main');
      expect(error).toMatch(/还有子分支/);
    });

    it('删除不存在的分支返回 error', async () => {
      await manager.initForConversation(CONV, []);
      const { error } = await manager.deleteBranch(CONV, 'ghost', 'main');
      expect(error).toMatch(/不存在/);
    });

    it('分支树不存在时返回 error', async () => {
      const { error } = await manager.deleteBranch('no-conv', 'feat', 'main');
      expect(error).toMatch(/分支树不存在/);
    });
  });

  // ── renderList / renderTree ──────────────────────

  describe('renderList', () => {
    it('包含所有分支名', async () => {
      const msgs = makeMessages(3);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'feat-x', msgs, 'main', '特性分支');
      const tree = await manager.load(CONV);
      const output = manager.renderList(tree!);
      expect(output).toContain('main');
      expect(output).toContain('feat-x');
    });

    it('当前分支有 * 标记', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      const tree = await manager.load(CONV);
      const output = manager.renderList(tree!);
      expect(output).toMatch(/\* main/);
    });
  });

  describe('renderTree', () => {
    it('包含 main 节点和子节点', async () => {
      const msgs = makeMessages(3);
      await manager.initForConversation(CONV, msgs);
      await manager.createBranch(CONV, 'child-1', msgs, 'main');
      const tree = await manager.load(CONV);
      const output = manager.renderTree(tree!);
      expect(output).toContain('main');
      expect(output).toContain('child-1');
    });

    it('根分支显示"根"标记', async () => {
      const msgs = makeMessages(2);
      await manager.initForConversation(CONV, msgs);
      const tree = await manager.load(CONV);
      const output = manager.renderTree(tree!);
      expect(output).toContain('根');
    });
  });
});
