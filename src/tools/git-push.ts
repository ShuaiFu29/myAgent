/**
 * git_push 工具
 *
 * 将本地分支推送到远程仓库，支持强制推送和设置上游分支。
 * 权限级别：MODERATE（推送会修改远程仓库，但可逆）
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
      description: '要推送的本地分支名。不填则推送当前分支',
    },
    force: {
      type: 'boolean',
      description: '是否强制推送（--force-with-lease，比 --force 更安全）。默认 false',
    },
    setUpstream: {
      type: 'boolean',
      description: '是否设置上游跟踪分支（-u / --set-upstream）。默认 false',
    },
    tags: {
      type: 'boolean',
      description: '是否同时推送所有本地 Tag（--tags）。默认 false',
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: [],
};

/**
 * 创建 git_push 工具实例
 */
export function createGitPushTool(workingDir: string): Tool {
  return {
    name: 'git_push',
    description:
      '将本地提交推送到远程仓库（默认 origin）。支持强制推送（force-with-lease）、设置上游分支、推送 Tag。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const remote = (params.remote as string | undefined) ?? 'origin';
      const branch = params.branch as string | undefined;
      const force = params.force as boolean | undefined;
      const setUpstream = params.setUpstream as boolean | undefined;
      const tags = params.tags as boolean | undefined;
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      try {
        // 获取当前分支名（branch 未指定时使用）
        let targetBranch = branch;
        if (!targetBranch) {
          const currentBranch = (await execGit('branch --show-current', cwd)).trim();
          if (!currentBranch) {
            return { success: false, content: '错误: 当前处于 detached HEAD 状态，请指定 branch 参数' };
          }
          targetBranch = currentBranch;
        }

        // 构建 push 命令
        const args: string[] = ['push'];
        if (setUpstream) args.push('-u');
        if (force) args.push('--force-with-lease');
        if (tags) args.push('--tags');
        args.push(remote, targetBranch);

        const output = await execGit(args.join(' '), cwd);

        const lines: string[] = [`✓ 已推送 ${targetBranch} → ${remote}/${targetBranch}`];
        if (output.trim()) {
          lines.push('', output.trim());
        }

        return {
          success: true,
          content: lines.join('\n'),
          metadata: { remote, branch: targetBranch, force: !!force, setUpstream: !!setUpstream },
        };
      } catch (error) {
        const msg = (error as Error).message;
        // 提供更友好的错误提示
        if (msg.includes('rejected')) {
          return {
            success: false,
            content: `推送被拒绝: ${msg}\n💡 提示: 远程有更新，请先执行 git_pull 拉取后再推送；或使用 force=true 强制推送（注意数据安全）`,
          };
        }
        if (msg.includes('no upstream')) {
          return {
            success: false,
            content: `错误: 当前分支没有上游跟踪分支\n💡 提示: 设置 setUpstream=true 以建立上游跟踪（等同于 git push -u ${remote} <branch>）`,
          };
        }
        return { success: false, content: `错误: ${msg}` };
      }
    },
  };
}
