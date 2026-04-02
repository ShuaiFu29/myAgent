/**
 * Git Context 感知模块
 *
 * 自动检测并收集当前 Git 仓库的工作状态信息，生成结构化的上下文注入到 System Prompt。
 * 包含：当前分支、未提交的变更摘要、最近提交记录。
 *
 * 这使得 Agent 在对话开始时就能感知项目的版本控制状态，
 * 无需用户手动提供 git status/git diff 信息。
 */

import { execSync } from 'node:child_process';

export interface GitContextOptions {
  /** 工作目录 */
  workingDir: string;
  /** 最大展示的最近提交数，默认 5 */
  maxRecentCommits?: number;
  /** 是否包含 diff 统计（文件级别的增删行数），默认 true */
  includeDiffStat?: boolean;
  /** diff 统计最大文件数（防止大量变更时输出过长），默认 20 */
  maxDiffFiles?: number;
}

export interface GitContextInfo {
  /** 是否为有效的 Git 仓库 */
  isGitRepo: boolean;
  /** 当前分支名称 */
  branch?: string;
  /** 是否有未提交的变更 */
  hasChanges?: boolean;
  /** 已暂存的文件数 */
  stagedCount?: number;
  /** 未暂存的修改文件数 */
  modifiedCount?: number;
  /** 未跟踪的文件数 */
  untrackedCount?: number;
  /** 变更文件摘要 */
  changesSummary?: string;
  /** 最近提交记录 */
  recentCommits?: string;
  /** 生成的完整上下文文本（用于注入 System Prompt） */
  contextText?: string;
}

/** 安全执行 git 命令，失败时返回 null */
function gitExec(command: string, cwd: string): string | null {
  try {
    return execSync(command, {
      cwd,
      encoding: 'utf-8',
      timeout: 5_000,
      env: { ...process.env, GIT_PAGER: '' },
      // 防止交互式输入
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
}

/** 收集 Git 上下文信息 */
export function collectGitContext(options: GitContextOptions): GitContextInfo {
  const { workingDir, maxRecentCommits = 5, includeDiffStat = true, maxDiffFiles = 20 } = options;

  // 1. 检查是否为 Git 仓库
  const isGitRepo = gitExec('git rev-parse --is-inside-work-tree', workingDir);
  if (isGitRepo !== 'true') {
    return { isGitRepo: false };
  }

  // 2. 获取当前分支
  const branch =
    gitExec('git symbolic-ref --short HEAD', workingDir) ??
    gitExec('git rev-parse --short HEAD', workingDir) ?? // detached HEAD
    'unknown';

  // 3. 获取工作区状态（porcelain 格式，便于解析）
  const statusOutput = gitExec('git status --porcelain', workingDir) ?? '';
  const statusLines = statusOutput ? statusOutput.split('\n').filter((l) => l.trim()) : [];

  let stagedCount = 0;
  let modifiedCount = 0;
  let untrackedCount = 0;
  const stagedFiles: string[] = [];
  const modifiedFiles: string[] = [];
  const untrackedFiles: string[] = [];

  for (const line of statusLines) {
    const indexStatus = line[0]; // 暂存区状态
    const worktreeStatus = line[1]; // 工作区状态
    const fileName = line.slice(3);

    // 暂存区有变更
    if (indexStatus !== ' ' && indexStatus !== '?') {
      stagedCount++;
      stagedFiles.push(`  ${indexStatus} ${fileName}`);
    }

    // 工作区有变更（未暂存）
    if (worktreeStatus !== ' ' && worktreeStatus !== '?') {
      modifiedCount++;
      modifiedFiles.push(`  M ${fileName}`);
    }

    // 未跟踪文件
    if (indexStatus === '?') {
      untrackedCount++;
      if (untrackedFiles.length < 10) {
        untrackedFiles.push(`  ? ${fileName}`);
      }
    }
  }

  const hasChanges = stagedCount > 0 || modifiedCount > 0 || untrackedCount > 0;

  // 4. 构建变更摘要
  let changesSummary = '';
  if (hasChanges) {
    const parts: string[] = [];
    if (stagedFiles.length > 0) {
      parts.push(`已暂存 (${stagedCount} 个文件):\n${stagedFiles.slice(0, maxDiffFiles).join('\n')}`);
      if (stagedCount > maxDiffFiles) parts.push(`  ... 还有 ${stagedCount - maxDiffFiles} 个文件`);
    }
    if (modifiedFiles.length > 0) {
      parts.push(`未暂存的修改 (${modifiedCount} 个文件):\n${modifiedFiles.slice(0, maxDiffFiles).join('\n')}`);
      if (modifiedCount > maxDiffFiles) parts.push(`  ... 还有 ${modifiedCount - maxDiffFiles} 个文件`);
    }
    if (untrackedCount > 0) {
      parts.push(`未跟踪 (${untrackedCount} 个文件):\n${untrackedFiles.join('\n')}`);
      if (untrackedCount > 10) parts.push(`  ... 还有 ${untrackedCount - 10} 个文件`);
    }
    changesSummary = parts.join('\n');

    // 5. 附加 diff 统计（--stat）
    if (includeDiffStat && (stagedCount > 0 || modifiedCount > 0)) {
      const diffStat = gitExec(
        `git diff --stat HEAD -- 2>/dev/null | tail -${maxDiffFiles + 1}`,
        workingDir,
      );
      if (diffStat) {
        changesSummary += `\n\n变更统计:\n${diffStat}`;
      }
    }
  }

  // 6. 最近提交记录
  const recentCommits = gitExec(
    `git log --oneline --no-decorate -${maxRecentCommits}`,
    workingDir,
  );

  // 7. 构建完整的上下文文本
  const contextParts: string[] = [];
  contextParts.push(`## Git 仓库状态`);
  contextParts.push(`- 当前分支: \`${branch}\``);

  if (hasChanges) {
    contextParts.push(`- 工作区状态: 有未提交的变更 (暂存: ${stagedCount}, 修改: ${modifiedCount}, 未跟踪: ${untrackedCount})`);
    contextParts.push(`\n### 变更详情\n\`\`\`\n${changesSummary}\n\`\`\``);
  } else {
    contextParts.push(`- 工作区状态: 干净 (无未提交的变更)`);
  }

  if (recentCommits) {
    contextParts.push(`\n### 最近提交\n\`\`\`\n${recentCommits}\n\`\`\``);
  }

  return {
    isGitRepo: true,
    branch,
    hasChanges,
    stagedCount,
    modifiedCount,
    untrackedCount,
    changesSummary: changesSummary || undefined,
    recentCommits: recentCommits ?? undefined,
    contextText: contextParts.join('\n'),
  };
}

/**
 * Git 上下文缓存，避免每次 System Prompt 重建时都执行多个 git 命令。
 * TTL 默认 10 秒 — 在用户正常交互节奏下足够新鲜，又避免了高频 execSync。
 */
const gitContextCache: {
  workingDir: string;
  result: string | undefined;
  timestamp: number;
} = { workingDir: '', result: undefined, timestamp: 0 };

const GIT_CONTEXT_CACHE_TTL_MS = 10_000; // 10 秒

/**
 * 生成 Git 上下文文本（用于 System Prompt 注入）。
 * 如果不是 Git 仓库或获取失败，返回 undefined（不注入）。
 *
 * 内置 TTL 缓存：同一目录在 10 秒内的连续调用直接返回缓存结果，
 * 避免 onIndexChange / 分支切换等高频场景下阻塞事件循环。
 */
export function buildGitContextForPrompt(workingDir: string): string | undefined {
  const now = Date.now();
  if (
    gitContextCache.workingDir === workingDir &&
    now - gitContextCache.timestamp < GIT_CONTEXT_CACHE_TTL_MS
  ) {
    return gitContextCache.result;
  }

  try {
    const info = collectGitContext({ workingDir });
    const result = info.isGitRepo && info.contextText ? info.contextText : undefined;
    gitContextCache.workingDir = workingDir;
    gitContextCache.result = result;
    gitContextCache.timestamp = now;
    return result;
  } catch {
    // Git 操作失败不应影响主流程，缓存失败结果以避免连续重试
    gitContextCache.workingDir = workingDir;
    gitContextCache.result = undefined;
    gitContextCache.timestamp = now;
    return undefined;
  }
}

/**
 * 清除 Git 上下文缓存（测试用、或分支切换后强制刷新）。
 */
export function invalidateGitContextCache(): void {
  gitContextCache.timestamp = 0;
}
