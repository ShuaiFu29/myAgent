/**
 * git_pull 工具
 *
 * 从远程仓库拉取最新代码，支持 merge / rebase 两种策略。
 * 权限级别：MODERATE（会修改本地工作区和历史）
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    remote: {
      type: 'string',
      description: '远程仓库名称，默认 "origin"',
    },
    branch: {
      type: 'string',
      description: '要拉取的远程分支名。不填则拉取当前分支对应的上游',
    },
    rebase: {
      type: 'boolean',
      description: '使用 rebase 代替 merge（--rebase）。默认 false（即 merge 模式）',
    },
    ffOnly: {
      type: 'boolean',
      description: '只允许 fast-forward 合并，无法 ff 时报错（--ff-only）。默认 false',
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: [],
};

/**
 * 创建 git_pull 工具实例
 */
export function createGitPullTool(workingDir: string): Tool {
  return {
    name: 'git_pull',
    description:
      '从远程仓库拉取最新代码并合并到当前分支。支持 merge（默认）或 rebase 策略，以及 fast-forward-only 模式。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const remote = (params.remote as string | undefined) ?? 'origin';
      const branch = params.branch as string | undefined;
      const rebase = params.rebase as boolean | undefined;
      const ffOnly = params.ffOnly as boolean | undefined;
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      // rebase 和 ffOnly 互斥
      if (rebase && ffOnly) {
        return { success: false, content: '错误: rebase 和 ffOnly 不能同时使用' };
      }

      try {
        // 构建 pull 命令
        const args: string[] = ['pull'];
        if (rebase) args.push('--rebase');
        if (ffOnly) args.push('--ff-only');
        args.push(remote);
        if (branch) args.push(branch);

        const output = await execGit(args.join(' '), cwd);
        const trimmed = output.trim();

        // 解析输出信息
        if (trimmed === 'Already up to date.' || trimmed === 'Already up-to-date.') {
          return {
            success: true,
            content: `✓ 已是最新，无需拉取（${remote}${branch ? '/' + branch : ''}）`,
          };
        }

        // 提取变更统计（如 "3 files changed, 42 insertions(+), 5 deletions(-)"）
        const statsMatch = trimmed.match(/(\d+ files? changed.*)/);
        const stats = statsMatch ? statsMatch[1] : '';

        const lines = [`✓ 拉取成功（${remote}${branch ? '/' + branch : ''}，${rebase ? 'rebase' : 'merge'} 模式）`];
        if (stats) lines.push(`  变更统计: ${stats}`);
        if (trimmed && !stats) lines.push('', trimmed);

        return {
          success: true,
          content: lines.join('\n'),
          metadata: { remote, branch, rebase: !!rebase, ffOnly: !!ffOnly },
        };
      } catch (error) {
        const msg = (error as Error).message;

        if (msg.includes('conflict')) {
          return {
            success: false,
            content: `合并冲突: ${msg}\n💡 提示: 请手动解决冲突后执行 git add 和 git commit；或使用 git_reset 放弃合并`,
          };
        }
        if (msg.includes('would overwrite')) {
          return {
            success: false,
            content: `拉取中止: ${msg}\n💡 提示: 本地有未提交的修改与远程冲突，请先提交（git_commit）或暂存（git_stash）本地修改`,
          };
        }
        if (msg.includes('no tracking information')) {
          return {
            success: false,
            content: `错误: 当前分支没有上游跟踪分支\n💡 提示: 请明确指定 remote 和 branch 参数，或先使用 git_push 设置 setUpstream=true`,
          };
        }
        return { success: false, content: `错误: ${msg}` };
      }
    },
  };
}
