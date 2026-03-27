/**
 * git_commit 工具
 *
 * 执行 git commit，支持可选的 git add -A。
 * 权限级别：MODERATE
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    message: {
      type: 'string',
      description: '提交消息',
    },
    addAll: {
      type: 'boolean',
      description: '提交前是否执行 git add -A（暂存所有变更），默认 false',
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: ['message'],
};

/**
 * 创建 git_commit 工具实例
 */
export function createGitCommitTool(workingDir: string): Tool {
  return {
    name: 'git_commit',
    description: '创建 Git 提交。可选择先暂存所有变更再提交。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const message = params.message as string;
      const addAll = params.addAll as boolean | undefined;
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!message || message.trim().length === 0) {
        return { success: false, content: '错误: 提交消息不能为空' };
      }

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      try {
        // 可选：先暂存所有变更
        if (addAll) {
          await execGit('add -A', cwd);
        }

        // 检查是否有暂存的变更
        const staged = await execGit('diff --cached --name-only', cwd);
        if (!staged.trim()) {
          return {
            success: false,
            content: '错误: 没有已暂存的变更可以提交。请先使用 git add 暂存文件，或设置 addAll=true',
          };
        }

        // 执行提交（对消息中的引号做转义）
        const escapedMessage = message.replace(/"/g, '\\"');
        const output = await execGit(`commit -m "${escapedMessage}"`, cwd);

        // 提取 commit hash
        const hashMatch = output.match(/\[[\w\-/]+ ([a-f0-9]+)\]/);
        const hash = hashMatch ? hashMatch[1] : 'unknown';

        return {
          success: true,
          content: `提交成功\nhash: ${hash}\n消息: ${message}`,
          metadata: { hash, message },
        };
      } catch (error) {
        return { success: false, content: `错误: ${(error as Error).message}` };
      }
    },
  };
}
