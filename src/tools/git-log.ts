/**
 * git_log 工具
 *
 * 执行 git log，返回提交历史。
 * 权限级别：SAFE
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    count: {
      type: 'number',
      description: '显示最近的提交数量，默认 10',
    },
    oneline: {
      type: 'boolean',
      description: '是否使用单行格式，默认 true',
    },
    file: {
      type: 'string',
      description: '仅查看指定文件的提交历史，可选',
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: [],
};

/**
 * 创建 git_log 工具实例
 */
export function createGitLogTool(workingDir: string): Tool {
  return {
    name: 'git_log',
    description: '查看 Git 提交历史。支持限制数量、单行模式、按文件过滤。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);
      const count = (params.count as number) || 10;
      const oneline = params.oneline !== false; // 默认 true

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      try {
        const parts: string[] = ['log', `-${count}`];

        if (oneline) {
          parts.push("--format='%h %ad %s'");
          parts.push('--date=short');
        } else {
          parts.push("--format='commit %H%nAuthor: %an <%ae>%nDate:   %ad%n%n    %s%n'");
          parts.push('--date=iso');
        }

        if (params.file) {
          parts.push('--', params.file as string);
        }

        const output = await execGit(parts.join(' '), cwd);

        if (!output.trim()) {
          return { success: true, content: '无提交记录' };
        }

        const header = `最近 ${count} 条提交:`;
        return { success: true, content: `${header}\n${output.trim()}` };
      } catch (error) {
        const errMsg = (error as Error).message;
        // 空仓库（没有提交时 git log 会报错）
        if (errMsg.includes('does not have any commits')) {
          return { success: true, content: '无提交记录' };
        }
        return { success: false, content: `错误: ${errMsg}` };
      }
    },
  };
}
