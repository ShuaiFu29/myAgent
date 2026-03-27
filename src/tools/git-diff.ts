/**
 * git_diff 工具
 *
 * 执行 git diff，返回差异内容。
 * 权限级别：SAFE
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

/** diff 输出最大字符数 */
const MAX_DIFF_LENGTH = 8000;

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    ref: {
      type: 'string',
      description: '对比的 Git 引用（分支/commit/tag），可选',
    },
    staged: {
      type: 'boolean',
      description: '是否查看已暂存的变更（git diff --cached），默认 false',
    },
    file: {
      type: 'string',
      description: '仅查看指定文件的 diff，可选',
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: [],
};

/**
 * 创建 git_diff 工具实例
 */
export function createGitDiffTool(workingDir: string): Tool {
  return {
    name: 'git_diff',
    description: '查看 Git 差异。支持查看未暂存变更、已暂存变更、与指定引用的差异，以及指定文件的差异。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      try {
        // 构建 git diff 命令
        const parts: string[] = ['diff'];
        if (params.staged) parts.push('--cached');
        if (params.ref) parts.push(params.ref as string);
        if (params.file) parts.push('--', params.file as string);

        const output = await execGit(parts.join(' '), cwd);

        if (!output.trim()) {
          return { success: true, content: '无差异' };
        }

        // 截断过长输出
        let content = output;
        if (content.length > MAX_DIFF_LENGTH) {
          content = content.substring(0, MAX_DIFF_LENGTH) + '\n\n...(输出过长，已截断。共 ' + output.length + ' 字符)';
        }

        return { success: true, content };
      } catch (error) {
        return { success: false, content: `错误: ${(error as Error).message}` };
      }
    },
  };
}
