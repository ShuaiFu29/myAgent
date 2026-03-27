/**
 * git_status 工具
 *
 * 执行 git status --porcelain，解析并返回结构化状态。
 * 权限级别：SAFE
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: [],
};

/** 状态项 */
interface StatusEntry {
  /** 状态标记 (M, A, D, ?, etc.) */
  status: string;
  /** 文件路径 */
  file: string;
  /** 是否已暂存 */
  staged: boolean;
}

/**
 * 解析 git status --porcelain 输出
 */
export function parseGitStatus(output: string): StatusEntry[] {
  const entries: StatusEntry[] = [];
  const lines = output.split('\n').filter((l) => l.length > 0);

  for (const line of lines) {
    const indexStatus = line[0];
    const workTreeStatus = line[1];
    const file = line.substring(3);

    // 暂存区有变更
    if (indexStatus !== ' ' && indexStatus !== '?') {
      entries.push({ status: indexStatus, file, staged: true });
    }

    // 工作区有变更
    if (workTreeStatus !== ' ' && workTreeStatus !== '?') {
      entries.push({ status: workTreeStatus, file, staged: false });
    }

    // 未跟踪文件
    if (indexStatus === '?' && workTreeStatus === '?') {
      entries.push({ status: '?', file, staged: false });
    }
  }

  return entries;
}

/**
 * 格式化状态输出
 */
function formatStatus(entries: StatusEntry[]): string {
  if (entries.length === 0) {
    return '状态: 工作区干净，无变更';
  }

  const staged = entries.filter((e) => e.staged);
  const unstaged = entries.filter((e) => !e.staged && e.status !== '?');
  const untracked = entries.filter((e) => e.status === '?');

  const total = new Set([...staged.map(e => e.file), ...unstaged.map(e => e.file), ...untracked.map(e => e.file)]).size;
  const parts: string[] = [`状态: 共 ${total} 个变更`];

  if (staged.length > 0) {
    parts.push('');
    parts.push(`已暂存 (${staged.length}):`);
    for (const e of staged) {
      parts.push(`  ✚ ${e.status} ${e.file}`);
    }
  }

  if (unstaged.length > 0) {
    parts.push('');
    parts.push(`未暂存 (${unstaged.length}):`);
    for (const e of unstaged) {
      parts.push(`  ${e.status} ${e.file}`);
    }
  }

  if (untracked.length > 0) {
    parts.push('');
    parts.push(`未跟踪 (${untracked.length}):`);
    for (const e of untracked) {
      parts.push(`  ? ${e.file}`);
    }
  }

  return parts.join('\n');
}

/**
 * 创建 git_status 工具实例
 */
export function createGitStatusTool(workingDir: string): Tool {
  return {
    name: 'git_status',
    description: '查看 Git 仓库状态。显示已暂存、未暂存和未跟踪的文件变更。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      try {
        const output = await execGit('status --porcelain', cwd);
        const entries = parseGitStatus(output);
        return { success: true, content: formatStatus(entries) };
      } catch (error) {
        return { success: false, content: `错误: ${(error as Error).message}` };
      }
    },
  };
}
