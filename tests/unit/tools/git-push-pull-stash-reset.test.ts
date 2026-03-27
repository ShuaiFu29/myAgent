/**
 * git_push / git_pull / git_stash / git_reset 单元测试
 *
 * 策略：
 *   - push/pull 需要真实的远程仓库；使用第二个本地仓库作为"远端"（git init --bare + remote add）
 *   - stash/reset 纯本地操作，直接在临时仓库测试
 *   - 非 Git 目录场景：新建空目录直接调用，验证错误处理
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';

import { createGitPushTool } from '../../../src/tools/git-push.js';
import { createGitPullTool } from '../../../src/tools/git-pull.js';
import { createGitStashTool } from '../../../src/tools/git-stash.js';
import { createGitResetTool } from '../../../src/tools/git-reset.js';
import { PermissionLevel } from '../../../src/core/types.js';

const execAsync = promisify(exec);

/** 在目录中执行 git 命令（忽略 stderr） */
async function git(cwd: string, cmd: string): Promise<string> {
  const { stdout } = await execAsync(`git ${cmd}`, { cwd });
  return stdout;
}

/**
 * 初始化一个带有初始提交的本地仓库，可选择绑定裸仓库作为 remote
 */
async function initRepo(bareDir?: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'git-new-tools-test-'));
  await git(dir, 'init');
  await git(dir, 'config user.email "test@test.com"');
  await git(dir, 'config user.name "Test"');

  // 创建初始提交（避免 empty repo 下部分命令报错）
  await writeFile(path.join(dir, 'README.md'), '# test', 'utf-8');
  await git(dir, 'add -A');
  await git(dir, 'commit -m "initial commit"');

  if (bareDir) {
    // 添加本地裸仓库作为 origin
    await git(dir, `remote add origin ${bareDir}`);
    // 推送 master/main 分支到裸仓库建立上游
    const branch = (await git(dir, 'branch --show-current')).trim();
    await git(dir, `push -u origin ${branch}`);
  }

  return dir;
}

/** 初始化裸仓库（用作远程） */
async function initBareRepo(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'git-bare-test-'));
  await git(dir, 'init --bare');
  return dir;
}

// ============================================================
// git_push
// ============================================================

describe('git_push', () => {
  let bareDir: string;
  let repoDir: string;

  beforeEach(async () => {
    bareDir = await initBareRepo();
    repoDir = await initRepo(bareDir);
  });

  afterEach(async () => {
    await rm(repoDir, { recursive: true, force: true });
    await rm(bareDir, { recursive: true, force: true });
  });

  it('工具名称和权限级别应正确', () => {
    const tool = createGitPushTool(repoDir);
    expect(tool.name).toBe('git_push');
    expect(tool.permissionLevel).toBe(PermissionLevel.MODERATE);
  });

  it('非 Git 仓库目录应返回 success=false', async () => {
    const nonGitDir = await mkdtemp(path.join(os.tmpdir(), 'non-git-'));
    try {
      const tool = createGitPushTool(nonGitDir);
      const result = await tool.execute({});
      expect(result.success).toBe(false);
      expect(result.content).toContain('不是 Git 仓库');
    } finally {
      await rm(nonGitDir, { recursive: true, force: true });
    }
  });

  it('正常推送到 origin 应成功', async () => {
    // 新增一次提交
    await writeFile(path.join(repoDir, 'new.txt'), '新内容', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'commit -m "add new file"');

    const tool = createGitPushTool(repoDir);
    const result = await tool.execute({ remote: 'origin' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('✓');
  });

  it('force-with-lease 推送：结果包含成功标志', async () => {
    await writeFile(path.join(repoDir, 'file.txt'), '内容', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'commit -m "force push test"');

    const tool = createGitPushTool(repoDir);
    const result = await tool.execute({ remote: 'origin', force: true });

    expect(result.success).toBe(true);
    expect(result.metadata).toMatchObject({ force: true });
  });

  it('推送带 tags 标志：metadata 记录正确', async () => {
    await writeFile(path.join(repoDir, 'tagged.txt'), 'v', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'commit -m "tagged commit"');
    // 本地打 tag
    await git(repoDir, 'tag v1.0.0');

    const tool = createGitPushTool(repoDir);
    const result = await tool.execute({ remote: 'origin', tags: true });

    // tags 推送成功或内容含成功标志
    expect(result.success).toBe(true);
  });
});

// ============================================================
// git_pull
// ============================================================

describe('git_pull', () => {
  let bareDir: string;
  let repoDir: string;  // "本地"仓库
  let cloneDir: string; // "其他人"的克隆，用于产生远端提交

  beforeEach(async () => {
    bareDir = await initBareRepo();
    repoDir = await initRepo(bareDir);

    // 克隆一份副本用于制造远端提交
    cloneDir = await mkdtemp(path.join(os.tmpdir(), 'git-clone-test-'));
    await git(cloneDir, `clone ${bareDir} .`);
    await git(cloneDir, 'config user.email "other@test.com"');
    await git(cloneDir, 'config user.name "Other"');
  });

  afterEach(async () => {
    await rm(repoDir, { recursive: true, force: true });
    await rm(cloneDir, { recursive: true, force: true });
    await rm(bareDir, { recursive: true, force: true });
  });

  it('工具名称和权限级别应正确', () => {
    const tool = createGitPullTool(repoDir);
    expect(tool.name).toBe('git_pull');
    expect(tool.permissionLevel).toBe(PermissionLevel.MODERATE);
  });

  it('非 Git 仓库目录应返回 success=false', async () => {
    const nonGitDir = await mkdtemp(path.join(os.tmpdir(), 'non-git-'));
    try {
      const tool = createGitPullTool(nonGitDir);
      const result = await tool.execute({});
      expect(result.success).toBe(false);
      expect(result.content).toContain('不是 Git 仓库');
    } finally {
      await rm(nonGitDir, { recursive: true, force: true });
    }
  });

  it('rebase 和 ffOnly 同时使用应返回 success=false', async () => {
    const tool = createGitPullTool(repoDir);
    const result = await tool.execute({ rebase: true, ffOnly: true });

    expect(result.success).toBe(false);
    expect(result.content).toContain('rebase');
    expect(result.content).toContain('ffOnly');
  });

  it('拉取远端新提交应成功', async () => {
    // 在 clone 里新增提交并推送到裸仓库
    await writeFile(path.join(cloneDir, 'remote-change.txt'), '远端变更', 'utf-8');
    await git(cloneDir, 'add -A');
    await git(cloneDir, 'commit -m "remote commit"');
    await git(cloneDir, 'push origin HEAD');

    const branch = (await git(repoDir, 'branch --show-current')).trim();
    const tool = createGitPullTool(repoDir);
    const result = await tool.execute({ remote: 'origin', branch });

    expect(result.success).toBe(true);
    expect(result.content).toContain('✓');
  });

  it('已是最新时应返回对应提示', async () => {
    const branch = (await git(repoDir, 'branch --show-current')).trim();
    const tool = createGitPullTool(repoDir);
    const result = await tool.execute({ remote: 'origin', branch });

    expect(result.success).toBe(true);
    // "Already up to date" 或 "最新"
    expect(result.content).toMatch(/最新|Already up to date/i);
  });

  it('使用 rebase 模式拉取应成功', async () => {
    // 在 clone 里产生远端提交
    await writeFile(path.join(cloneDir, 'rebase-change.txt'), 'rebase', 'utf-8');
    await git(cloneDir, 'add -A');
    await git(cloneDir, 'commit -m "remote for rebase"');
    await git(cloneDir, 'push origin HEAD');

    const branch = (await git(repoDir, 'branch --show-current')).trim();
    const tool = createGitPullTool(repoDir);
    const result = await tool.execute({ remote: 'origin', branch, rebase: true });

    expect(result.success).toBe(true);
    expect(result.metadata).toMatchObject({ rebase: true });
  });
});

// ============================================================
// git_stash
// ============================================================

describe('git_stash', () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await initRepo();
  });

  afterEach(async () => {
    await rm(repoDir, { recursive: true, force: true });
  });

  it('工具名称和权限级别应正确', () => {
    const tool = createGitStashTool(repoDir);
    expect(tool.name).toBe('git_stash');
    expect(tool.permissionLevel).toBe(PermissionLevel.MODERATE);
  });

  it('非 Git 仓库目录应返回 success=false', async () => {
    const nonGitDir = await mkdtemp(path.join(os.tmpdir(), 'non-git-'));
    try {
      const tool = createGitStashTool(nonGitDir);
      const result = await tool.execute({ action: 'list' });
      expect(result.success).toBe(false);
      expect(result.content).toContain('不是 Git 仓库');
    } finally {
      await rm(nonGitDir, { recursive: true, force: true });
    }
  });

  it('push — 无变更时应返回「没有需要暂存的修改」', async () => {
    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'push' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('没有需要暂存的修改');
  });

  it('push — 有未提交变更时应暂存成功', async () => {
    // 修改文件但不提交
    await writeFile(path.join(repoDir, 'dirty.txt'), '未提交内容', 'utf-8');
    await git(repoDir, 'add -A');

    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'push', message: '测试暂存' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('✓');
  });

  it('list — stash 列表为空时返回对应提示', async () => {
    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'list' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('暂存列表为空');
  });

  it('list — 有 stash 时返回列表内容', async () => {
    // 先制造一个 stash
    await writeFile(path.join(repoDir, 'stash-me.txt'), '内容', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'stash push -m "测试 stash"');

    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'list' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('stash@{0}');
  });

  it('pop — 恢复最近一次 stash 成功', async () => {
    // 制造 stash
    await writeFile(path.join(repoDir, 'stash-pop.txt'), '弹出测试', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'stash push');

    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'pop', index: 0 });

    expect(result.success).toBe(true);
    expect(result.content).toContain('✓');
  });

  it('pop — stash 为空时应返回 success=false', async () => {
    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'pop', index: 0 });

    // stash 为空时 git 会返回 "not a valid reference" 或 "No stash entries"
    // 工具统一返回 success=false，错误消息来自 git 原始输出
    expect(result.success).toBe(false);
    expect(result.content).toMatch(/不存在|stash|entries|reference|valid/i);
  });

  it('apply — 应用 stash 但保留列表', async () => {
    await writeFile(path.join(repoDir, 'stash-apply.txt'), '应用测试', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'stash push');

    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'apply', index: 0 });

    expect(result.success).toBe(true);
    expect(result.content).toContain('保留');

    // stash 列表应该还有一条记录
    const listResult = await tool.execute({ action: 'list' });
    expect(listResult.content).toContain('stash@{0}');
  });

  it('drop — 删除指定 stash 成功', async () => {
    await writeFile(path.join(repoDir, 'stash-drop.txt'), '删除测试', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'stash push');

    const tool = createGitStashTool(repoDir);
    const dropResult = await tool.execute({ action: 'drop', index: 0 });
    expect(dropResult.success).toBe(true);
    expect(dropResult.content).toContain('✓');

    // 删除后列表应为空
    const listResult = await tool.execute({ action: 'list' });
    expect(listResult.content).toContain('暂存列表为空');
  });

  it('clear — 清空所有 stash 成功', async () => {
    // 制造两个 stash
    for (const name of ['file1.txt', 'file2.txt']) {
      await writeFile(path.join(repoDir, name), name, 'utf-8');
      await git(repoDir, 'add -A');
      await git(repoDir, `stash push -m "${name}"`);
    }

    const tool = createGitStashTool(repoDir);
    const clearResult = await tool.execute({ action: 'clear' });
    expect(clearResult.success).toBe(true);
    expect(clearResult.content).toContain('✓');

    const listResult = await tool.execute({ action: 'list' });
    expect(listResult.content).toContain('暂存列表为空');
  });

  it('show — 查看 stash 内容', async () => {
    await writeFile(path.join(repoDir, 'show-me.txt'), 'show content', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'stash push -m "show test"');

    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'show', index: 0 });

    expect(result.success).toBe(true);
    expect(result.content).toContain('stash@{0}');
  });

  it('未知 action 应返回 success=false 并提示可用选项', async () => {
    const tool = createGitStashTool(repoDir);
    const result = await tool.execute({ action: 'invalid-action' });

    expect(result.success).toBe(false);
    expect(result.content).toContain('push');
    expect(result.content).toContain('pop');
  });
});

// ============================================================
// git_reset
// ============================================================

describe('git_reset', () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await initRepo();
  });

  afterEach(async () => {
    await rm(repoDir, { recursive: true, force: true });
  });

  it('工具名称和权限级别应正确', () => {
    const tool = createGitResetTool(repoDir);
    expect(tool.name).toBe('git_reset');
    expect(tool.permissionLevel).toBe(PermissionLevel.DANGEROUS);
  });

  it('非 Git 仓库目录应返回 success=false', async () => {
    const nonGitDir = await mkdtemp(path.join(os.tmpdir(), 'non-git-'));
    try {
      const tool = createGitResetTool(nonGitDir);
      const result = await tool.execute({ mode: 'mixed' });
      expect(result.success).toBe(false);
      expect(result.content).toContain('不是 Git 仓库');
    } finally {
      await rm(nonGitDir, { recursive: true, force: true });
    }
  });

  it('无效 mode 应返回 success=false', async () => {
    const tool = createGitResetTool(repoDir);
    const result = await tool.execute({ mode: 'invalid' });

    expect(result.success).toBe(false);
    expect(result.content).toContain('无效的模式');
  });

  it('soft reset — 撤销最近一次提交，修改保留在暂存区', async () => {
    // 再做一次提交，以便可以撤销
    await writeFile(path.join(repoDir, 'second.txt'), '第二次提交', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'commit -m "second commit"');

    const tool = createGitResetTool(repoDir);
    const result = await tool.execute({ mode: 'soft', target: 'HEAD~1' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('soft reset');
    expect(result.metadata).toMatchObject({ mode: 'soft', target: 'HEAD~1' });
  });

  it('mixed reset — 撤销最近一次提交，修改在工作区', async () => {
    await writeFile(path.join(repoDir, 'mixed.txt'), 'mixed', 'utf-8');
    await git(repoDir, 'add -A');
    await git(repoDir, 'commit -m "mixed commit"');

    const tool = createGitResetTool(repoDir);
    const result = await tool.execute({ mode: 'mixed', target: 'HEAD~1' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('mixed reset');
  });

  it('hard reset — 丢弃所有未提交修改', async () => {
    // 修改文件但不提交
    await writeFile(path.join(repoDir, 'dirty.txt'), '脏数据', 'utf-8');
    await git(repoDir, 'add -A');

    const tool = createGitResetTool(repoDir);
    const result = await tool.execute({ mode: 'hard', target: 'HEAD' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('hard reset');
  });

  it('hard reset — 回退到具体 target 成功', async () => {
    // 再做两次提交
    for (const i of [2, 3]) {
      await writeFile(path.join(repoDir, `file${i}.txt`), `内容${i}`, 'utf-8');
      await git(repoDir, 'add -A');
      await git(repoDir, `commit -m "commit ${i}"`);
    }

    const tool = createGitResetTool(repoDir);
    const result = await tool.execute({ mode: 'hard', target: 'HEAD~2' });

    expect(result.success).toBe(true);
    expect(result.metadata).toMatchObject({ mode: 'hard', target: 'HEAD~2' });
  });

  it('无效 target 引用应返回 success=false 并给出提示', async () => {
    const tool = createGitResetTool(repoDir);
    const result = await tool.execute({ mode: 'hard', target: 'non-existent-ref-xyz' });

    expect(result.success).toBe(false);
    // 错误消息来自 git 本身，内容应含提示信息
    expect(result.content).toContain('错误');
  });
});
