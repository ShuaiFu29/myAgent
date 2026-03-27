/**
 * 对话分支管理器
 *
 * 像 git 一样管理对话分支：
 * - 每个分支是一条独立的消息链，从某个"分叉点"（消息索引）开始
 * - main 是默认主分支
 * - /branch new <名称>  从当前消息位置创建新分支
 * - /branch switch <名称>  切换到另一个分支
 * - /branch list   列出所有分支
 * - /branch tree   树形展示分支结构
 * - /branch delete <名称>  删除分支
 *
 * 持久化路径: ~/.my-claude-code/branches/<conversationName>.json
 */

import { readFile, writeFile, readdir, unlink, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { Message } from './types.js';

// ──────────────────────────────────────────────────
// 数据模型
// ──────────────────────────────────────────────────

/** 单条分支节点 */
export interface BranchNode {
  /** 分支名称（唯一标识，同 git branch name） */
  name: string;
  /** 父分支名称（main 分支的父为 null） */
  parentName: string | null;
  /** 从父分支第几条消息处分叉（0-based 索引，null 表示从头开始） */
  forkIndex: number | null;
  /** 本分支独有的消息（从 forkIndex 之后开始的新消息） */
  messages: Message[];
  /** 创建时间 */
  createdAt: string;
  /** 最后更新时间 */
  updatedAt: string;
  /** 分支描述（可选） */
  description?: string;
  /**
   * 分支专属记忆内容（纯文本，Markdown 格式）。
   * 通过 /memory add 在某分支内添加的内容只写入此字段，
   * 不影响全局 MEMORY.md 或其他分支。
   * 切换分支时，此内容会被注入 System Prompt 的"分支记忆"节。
   */
  branchMemory?: string;
}

/** 整棵分支树（一个对话对应一个文件） */
export interface BranchTree {
  /** 对话名称（与 ConversationData.name 对应） */
  conversationName: string;
  /** 当前活跃分支名称 */
  currentBranch: string;
  /** 所有分支，key 为分支名 */
  branches: Record<string, BranchNode>;
  /** 最后更新时间 */
  updatedAt: string;
}

// ──────────────────────────────────────────────────
// 工具函数
// ──────────────────────────────────────────────────

/** 分支名合法字符：字母、数字、连字符、下划线、斜杠（支持 feature/xxx 风格） */
const VALID_BRANCH_NAME = /^[a-zA-Z0-9_\-/]+$/;

function isValidBranchName(name: string): boolean {
  return VALID_BRANCH_NAME.test(name) && name.length > 0 && name.length <= 64;
}

/** 从分支树中重建完整消息列表（父链 + 自身消息） */
export function resolveBranchMessages(tree: BranchTree, branchName: string): Message[] {
  const branch = tree.branches[branchName];
  if (!branch) return [];

  if (branch.parentName === null) {
    // 根分支（main），直接返回自身消息
    return [...branch.messages];
  }

  // 递归取父分支的完整消息
  const parentMessages = resolveBranchMessages(tree, branch.parentName);

  // 取父分支在 forkIndex 处截断的部分
  const forkIndex = branch.forkIndex ?? parentMessages.length;
  const base = parentMessages.slice(0, forkIndex);

  // 拼接本分支新增的消息
  return [...base, ...branch.messages];
}

/** 计算分支的摘要预览（取本分支第一条用户消息） */
function branchPreview(branch: BranchNode, tree: BranchTree): string {
  // 优先取本分支自身的消息
  const firstUser = branch.messages.find((m) => m.role === 'user');
  if (firstUser) {
    const text = typeof firstUser.content === 'string'
      ? firstUser.content
      : (firstUser.content as Array<{ type: string; text?: string }>)
          .filter((c) => c.type === 'text')
          .map((c) => c.text ?? '')
          .join('');
    return text.slice(0, 60) + (text.length > 60 ? '...' : '');
  }

  // 本分支无独有消息时，从分叉点往前取最后一条父链消息
  if (branch.parentName && branch.forkIndex !== null) {
    const parentMessages = resolveBranchMessages(tree, branch.parentName);
    const forkMsg = parentMessages[branch.forkIndex - 1];
    if (forkMsg && forkMsg.role === 'user') {
      const text = typeof forkMsg.content === 'string' ? forkMsg.content : '';
      return `(继承) ${text.slice(0, 50)}` + (text.length > 50 ? '...' : '');
    }
  }

  return '(空分支)';
}

// ──────────────────────────────────────────────────
// BranchManager
// ──────────────────────────────────────────────────

export class BranchManager {
  private branchesDir: string;

  constructor(configDir?: string) {
    const baseDir = configDir ?? path.join(os.homedir(), '.my-claude-code');
    this.branchesDir = path.join(baseDir, 'branches');
  }

  // ── 持久化 ──────────────────────────────────────

  private _filePath(conversationName: string): string {
    return path.join(this.branchesDir, `${conversationName}.json`);
  }

  async load(conversationName: string): Promise<BranchTree | null> {
    const fp = this._filePath(conversationName);
    try {
      const raw = await readFile(fp, 'utf-8');
      return JSON.parse(raw) as BranchTree;
    } catch {
      return null;
    }
  }

  async save(tree: BranchTree): Promise<void> {
    await mkdir(this.branchesDir, { recursive: true });
    tree.updatedAt = new Date().toISOString();
    await writeFile(this._filePath(tree.conversationName), JSON.stringify(tree, null, 2), 'utf-8');
  }

  async exists(conversationName: string): Promise<boolean> {
    return existsSync(this._filePath(conversationName));
  }

  async remove(conversationName: string): Promise<boolean> {
    try {
      await unlink(this._filePath(conversationName));
      return true;
    } catch {
      return false;
    }
  }

  /** 列出所有已存在分支树的对话名 */
  async listConversations(): Promise<string[]> {
    if (!existsSync(this.branchesDir)) return [];
    const files = await readdir(this.branchesDir);
    return files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  }

  // ── 初始化 ────────────────────────────────────

  /**
   * 为对话初始化分支树（若已存在则直接返回）
   * main 分支包含当前完整消息历史
   */
  async initForConversation(
    conversationName: string,
    currentMessages: Message[],
  ): Promise<BranchTree> {
    const existing = await this.load(conversationName);
    if (existing) return existing;

    const now = new Date().toISOString();
    const tree: BranchTree = {
      conversationName,
      currentBranch: 'main',
      updatedAt: now,
      branches: {
        main: {
          name: 'main',
          parentName: null,
          forkIndex: null,
          messages: [...currentMessages],
          createdAt: now,
          updatedAt: now,
        },
      },
    };
    await this.save(tree);
    return tree;
  }

  // ── 核心操作 ────────────────────────────────────

  /**
   * 创建新分支
   *
   * @param conversationName  所属对话名
   * @param branchName        新分支名
   * @param currentMessages   当前完整消息列表（用于计算分叉点）
   * @param currentBranchName 当前所在分支名
   * @param description       可选描述
   * @returns 更新后的树
   */
  async createBranch(
    conversationName: string,
    branchName: string,
    currentMessages: Message[],
    currentBranchName: string,
    description?: string,
  ): Promise<{ tree: BranchTree; error?: string }> {
    if (!isValidBranchName(branchName)) {
      return { tree: null as unknown as BranchTree, error: `分支名不合法: "${branchName}"（只允许字母、数字、-、_、/）` };
    }

    let tree = await this.load(conversationName);
    if (!tree) {
      tree = await this.initForConversation(conversationName, currentMessages);
    }

    if (tree.branches[branchName]) {
      return { tree, error: `分支「${branchName}」已存在` };
    }

    const parentBranch = tree.branches[currentBranchName];
    if (!parentBranch) {
      return { tree, error: `当前分支「${currentBranchName}」不存在于记录中` };
    }

    // 计算分叉点：当前完整消息数即为分叉索引
    // 新分支从 currentMessages.length 处开始追加新消息
    const forkIndex = currentMessages.length;

    const now = new Date().toISOString();
    tree.branches[branchName] = {
      name: branchName,
      parentName: currentBranchName,
      forkIndex,
      messages: [],           // 新分支暂无独有消息
      createdAt: now,
      updatedAt: now,
      description,
    };

    await this.save(tree);
    return { tree };
  }

  /**
   * 切换到指定分支
   * 返回该分支重建后的完整消息列表，以及目标分支的 branchMemory
   */
  async switchBranch(
    conversationName: string,
    branchName: string,
    currentMessages: Message[],
    currentBranchName: string,
    currentBranchMemory?: string,
  ): Promise<{ messages: Message[]; tree: BranchTree; branchMemory: string; error?: string }> {
    let tree = await this.load(conversationName);
    if (!tree) {
      tree = await this.initForConversation(conversationName, currentMessages);
    }

    if (!tree.branches[branchName]) {
      return { messages: currentMessages, tree, branchMemory: currentBranchMemory ?? '', error: `分支「${branchName}」不存在` };
    }

    if (branchName === currentBranchName) {
      return { messages: currentMessages, tree, branchMemory: currentBranchMemory ?? '', error: `已经在分支「${branchName}」上` };
    }

    // 保存当前分支的最新消息和记忆
    await this.pushMessages(conversationName, currentBranchName, currentMessages, tree);
    if (currentBranchMemory !== undefined) {
      tree = (await this.load(conversationName))!;
      await this.setBranchMemory(conversationName, currentBranchName, currentBranchMemory, tree);
    }
    // 重新加载（以上操作会更新 tree）
    tree = (await this.load(conversationName))!;

    tree.currentBranch = branchName;
    await this.save(tree);

    const messages = resolveBranchMessages(tree, branchName);
    const branchMemory = tree.branches[branchName]?.branchMemory ?? '';
    return { messages, tree, branchMemory };
  }

  // ── 分支记忆操作 ─────────────────────────────────

  /**
   * 获取指定分支的专属记忆内容（不存在则返回空字符串）
   */
  async getBranchMemory(conversationName: string, branchName: string): Promise<string> {
    const tree = await this.load(conversationName);
    return tree?.branches[branchName]?.branchMemory ?? '';
  }

  /**
   * 覆盖写入指定分支的专属记忆内容
   */
  async setBranchMemory(
    conversationName: string,
    branchName: string,
    memory: string,
    existingTree?: BranchTree,
  ): Promise<BranchTree | null> {
    const tree = existingTree ?? await this.load(conversationName);
    if (!tree) return null;
    const branch = tree.branches[branchName];
    if (!branch) return null;
    branch.branchMemory = memory;
    branch.updatedAt = new Date().toISOString();
    await this.save(tree);
    return tree;
  }

  /**
   * 向指定分支的专属记忆追加一行内容
   * @returns 追加后的完整记忆字符串
   */
  async appendBranchMemory(
    conversationName: string,
    branchName: string,
    content: string,
  ): Promise<string> {
    const tree = await this.load(conversationName);
    if (!tree) return content;
    const branch = tree.branches[branchName];
    if (!branch) return content;

    const existing = branch.branchMemory?.trim() ?? '';
    const separator = existing.length > 0 ? '\n' : '';
    const newMemory = existing + separator + content;
    branch.branchMemory = newMemory;
    branch.updatedAt = new Date().toISOString();
    await this.save(tree);
    return newMemory;
  }

  /**
   * 将当前会话的新增消息同步回分支存储
   * 在每次 AI 回复完成（onComplete）后调用，保持分支数据最新
   */
  async pushMessages(
    conversationName: string,
    branchName: string,
    currentMessages: Message[],
    tree?: BranchTree,
  ): Promise<BranchTree> {
    if (!tree) {
      tree = await this.load(conversationName) ?? await this.initForConversation(conversationName, currentMessages);
    }

    const branch = tree.branches[branchName];
    if (!branch) return tree;

    if (branch.parentName === null) {
      // main 分支：整个 currentMessages 就是 main 的消息
      branch.messages = [...currentMessages];
    } else {
      // 子分支：只存储超出分叉点的部分
      const forkIndex = branch.forkIndex ?? 0;
      branch.messages = currentMessages.slice(forkIndex);
    }

    branch.updatedAt = new Date().toISOString();
    await this.save(tree);
    return tree;
  }

  /**
   * 删除分支（不能删除 main，不能删除有子分支的分支）
   */
  async deleteBranch(
    conversationName: string,
    branchName: string,
    currentBranchName: string,
  ): Promise<{ tree: BranchTree; error?: string }> {
    const tree = await this.load(conversationName);
    if (!tree) {
      return { tree: null as unknown as BranchTree, error: '分支树不存在，请先使用 /branch init' };
    }

    if (branchName === 'main') {
      return { tree, error: '不能删除 main 分支' };
    }

    if (branchName === currentBranchName) {
      return { tree, error: '不能删除当前所在分支，请先切换到其他分支' };
    }

    if (!tree.branches[branchName]) {
      return { tree, error: `分支「${branchName}」不存在` };
    }

    // 检查是否有子分支
    const children = Object.values(tree.branches).filter((b) => b.parentName === branchName);
    if (children.length > 0) {
      const childNames = children.map((c) => c.name).join(', ');
      return { tree, error: `分支「${branchName}」还有子分支: ${childNames}，请先删除子分支` };
    }

    delete tree.branches[branchName];
    await this.save(tree);
    return { tree };
  }

  // ── 展示 ────────────────────────────────────────

  /**
   * 生成树形结构字符串（用于 /branch tree 命令）
   */
  renderTree(tree: BranchTree): string {
    const lines: string[] = [];

    // 递归渲染，从 main 开始 DFS
    const render = (name: string, indent: string, isLast: boolean) => {
      const branch = tree.branches[name];
      if (!branch) return;

      const isCurrent = name === tree.currentBranch;
      const connector = isLast ? '└─ ' : '├─ ';
      const childIndent = indent + (isLast ? '   ' : '│  ');

      // 构建行内容
      const msgCount = branch.messages.length;
      const date = new Date(branch.updatedAt).toLocaleDateString('zh-CN');
      const preview = branchPreview(branch, tree);
      const forkStr = branch.forkIndex !== null ? `←${branch.parentName}@${branch.forkIndex}` : '根';

      let namePart = `${name}`;
      if (isCurrent) namePart = `* ${name}`;  // 当前分支加 *

      lines.push(
        `${indent}${connector}${namePart}` +
        `  [${msgCount}条新消息]  ${forkStr}  ${date}` +
        (branch.description ? `  "${branch.description}"` : '') +
        `\n${indent}${isLast ? '   ' : '│  '}   ${preview}`,
      );

      // 找出所有子分支，按创建时间排序
      const children = Object.values(tree.branches)
        .filter((b) => b.parentName === name)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      children.forEach((child, i) => {
        render(child.name, childIndent, i === children.length - 1);
      });
    };

    render('main', '', true);
    return lines.join('\n');
  }

  /**
   * 生成分支列表字符串（用于 /branch list 命令）
   */
  renderList(tree: BranchTree): string {
    const lines: string[] = [];

    const branches = Object.values(tree.branches).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );

    for (const branch of branches) {
      const isCurrent = branch.name === tree.currentBranch;
      const prefix = isCurrent ? '* ' : '  ';
      const msgCount = branch.messages.length;
      const date = new Date(branch.updatedAt).toLocaleDateString('zh-CN');
      const parentStr = branch.parentName ? `← ${branch.parentName}@${branch.forkIndex ?? 0}` : '根';
      const preview = branchPreview(branch, tree);
      lines.push(
        `${prefix}${branch.name.padEnd(24)} ${parentStr.padEnd(20)} ${String(msgCount).padStart(3)}条  ${date}  "${preview}"`,
      );
    }

    return lines.join('\n');
  }
}
