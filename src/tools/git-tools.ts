import { execSync } from 'child_process';
import type { Tool, ToolExecuteResult, PermissionLevel } from '../core/types.js';

/**
 * Git 状态工具
 */
export const gitStatusTool: Tool = {
  name: 'git_status',
  description: '查看 Git 仓库的状态，返回已修改、已暂存、未跟踪的文件列表',
  permissionLevel: 'safe' as PermissionLevel,
  parameters: {
    type: 'object',
    properties: {
      cwd: {
        type: 'string',
        description: '工作目录（默认为当前目录）',
      },
    },
  },
  async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
    const cwd = (params.cwd as string) || process.cwd();

    try {
      // 检查是否是 Git 仓库
      execSync('git rev-parse --is-inside-work-tree', {
        cwd,
        stdio: 'pipe',
      });
    } catch {
      return {
        success: false,
        content: '错误：当前目录不是 Git 仓库',
      };
    }

    try {
      const output = execSync('git status --porcelain', {
        cwd,
        encoding: 'utf-8',
      });

      if (!output.trim()) {
        return {
          success: true,
          content: '状态：仓库干净，无变更',
        };
      }

      // 解析 git status 输出
      const lines = output.trim().split('\n');
      const staged: string[] = [];
      const unstaged: string[] = [];
      const untracked: string[] = [];

      for (const line of lines) {
        const status = line.substring(0, 2);
        const filePath = line.substring(3);

        if (status[0] !== ' ') {
          // 已暂存
          const symbol = getStatusSymbol(status[0]);
          staged.push(`  ${symbol} ${status[0]} ${filePath}`);
        }

        if (status[1] !== ' ') {
          // 未暂存
          const symbol = getStatusSymbol(status[1]);
          unstaged.push(`  ${symbol} ${status[1]} ${filePath}`);
        }

        if (status === '??') {
          // 未跟踪
          untracked.push(`  ? ${filePath}`);
        }
      }

      let result = `状态：共 ${lines.length} 个变更\n`;

      if (staged.length > 0) {
        result += `\n已暂存 (${staged.length}):\n${staged.join('\n')}\n`;
      }

      if (unstaged.length > 0) {
        result += `\n未暂存 (${unstaged.length}):\n${unstaged.join('\n')}\n`;
      }

      if (untracked.length > 0) {
        result += `\n未跟踪 (${untracked.length}):\n${untracked.join('\n')}\n`;
      }

      return {
        success: true,
        content: result,
      };
    } catch (error) {
      return {
        success: false,
        content: `错误：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
};

/**
 * Git diff 工具
 */
export const gitDiffTool: Tool = {
  name: 'git_diff',
  description: '查看 Git 文件变更，支持查看未暂存、已暂存或指定文件的 diff',
  permissionLevel: 'safe' as PermissionLevel,
  parameters: {
    type: 'object',
    properties: {
      staged: {
        type: 'boolean',
        description: '是否查看已暂存的变更（默认为 false）',
      },
      file: {
        type: 'string',
        description: '指定文件路径（可选）',
      },
      ref: {
        type: 'string',
        description: '比较的 ref（如 HEAD、分支名等，默认为工作区）',
      },
      cwd: {
        type: 'string',
        description: '工作目录（默认为当前目录）',
      },
    },
  },
  async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
    const cwd = (params.cwd as string) || process.cwd();
    const staged = params.staged || false;
    const file = (params.file as string) || '';
    const ref = (params.ref as string) || '';

    try {
      // 检查是否是 Git 仓库
      execSync('git rev-parse --is-inside-work-tree', {
        cwd,
        stdio: 'pipe',
      });
    } catch {
      return {
        success: false,
        content: '错误：当前目录不是 Git 仓库',
      };
    }

    try {
      let cmd = 'git diff';

      if (staged) {
        cmd += ' --cached';
      }

      if (ref) {
        cmd += ` ${ref}`;
      }

      if (file) {
        cmd += ` -- ${file}`;
      }

      const output = execSync(cmd, {
        cwd,
        encoding: 'utf-8',
        maxBuffer: 10 * 1024 * 1024, // 10MB
      });

      if (!output.trim()) {
        return {
          success: true,
          content: '无差异',
        };
      }

      // 如果输出过长，截断并提示
      const maxLength = 8000;
      if (output.length > maxLength) {
        return {
          success: true,
          content:
            output.substring(0, maxLength) +
            `\n\n... (输出已截断，共 ${output.length} 字符)`,
        };
      }

      return {
        success: true,
        content: output,
      };
    } catch (error) {
      return {
        success: false,
        content: `错误：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
};

/**
 * Git log 工具
 */
export const gitLogTool: Tool = {
  name: 'git_log',
  description: '查看 Git 提交历史',
  permissionLevel: 'safe' as PermissionLevel,
  parameters: {
    type: 'object',
    properties: {
      count: {
        type: 'number',
        description: '显示最近 N 条提交（默认为 10）',
      },
      oneline: {
        type: 'boolean',
        description: '是否使用单行格式（默认为 true）',
      },
      file: {
        type: 'string',
        description: '指定文件路径（可选）',
      },
      cwd: {
        type: 'string',
        description: '工作目录（默认为当前目录）',
      },
    },
  },
  async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
    const cwd = (params.cwd as string) || process.cwd();
    const count = (params.count as number) || 10;
    const oneline = params.oneline !== false;
    const file = (params.file as string) || '';

    try {
      // 检查是否是 Git 仓库
      execSync('git rev-parse --is-inside-work-tree', {
        cwd,
        stdio: 'pipe',
      });
    } catch {
      return {
        success: false,
        content: '错误：当前目录不是 Git 仓库',
      };
    }

    try {
      let cmd = `git log -${count}`;

      if (oneline) {
        cmd += ' --oneline --date=short --format="%h %ad %s"';
      } else {
        cmd += ' --date=short --format="%h %ad %an %s"';
      }

      if (file) {
        cmd += ` -- ${file}`;
      }

      const output = execSync(cmd, {
        cwd,
        encoding: 'utf-8',
      });

      if (!output.trim()) {
        return {
          success: true,
          content: '无提交历史',
        };
      }

      return {
        success: true,
        content: `最近 ${count} 条提交:\n${output}`,
      };
    } catch (error) {
      return {
        success: false,
        content: `错误：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
};

/**
 * Git commit 工具
 */
export const gitCommitTool: Tool = {
  name: 'git_commit',
  description: '创建 Git 提交',
  permissionLevel: 'moderate' as PermissionLevel,
  parameters: {
    type: 'object',
    properties: {
      message: {
        type: 'string',
        description: '提交信息',
      },
      addAll: {
        type: 'boolean',
        description: '是否先执行 git add -A（默认为 false）',
      },
      cwd: {
        type: 'string',
        description: '工作目录（默认为当前目录）',
      },
    },
    required: ['message'],
  },
  async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
    const cwd = (params.cwd as string) || process.cwd();
    const message = (params.message as string) || '';
    const addAll = params.addAll || false;

    if (!message.trim()) {
      return {
        success: false,
        content: '错误：提交信息不能为空',
      };
    }

    try {
      // 检查是否是 Git 仓库
      execSync('git rev-parse --is-inside-work-tree', {
        cwd,
        stdio: 'pipe',
      });
    } catch {
      return {
        success: false,
        content: '错误：当前目录不是 Git 仓库',
      };
    }

    try {
      if (addAll) {
        execSync('git add -A', { cwd });
      }

      const output = execSync(`git commit -m "${(message as string).replace(/"/g, '\\"')}"`, {
        cwd,
        encoding: 'utf-8',
      });

      // 提取提交 hash
      const hashMatch = output.match(/\[[\w/]+ ([a-f0-9]+)\]/);
      const hash = hashMatch ? hashMatch[1] : 'unknown';

      return {
        success: true,
        content: `提交成功 (${hash})\n${output}`,
        metadata: { hash },
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      if (errorMsg.includes('nothing to commit')) {
        return {
          success: false,
          content: '错误：没有变更可提交',
        };
      }
      return {
        success: false,
        content: `错误：${errorMsg}`,
      };
    }
  },
};

/**
 * Git push 工具
 */
export const gitPushTool: Tool = {
  name: 'git_push',
  description: '推送提交到远程仓库',
  permissionLevel: 'moderate' as PermissionLevel,
  parameters: {
    type: 'object',
    properties: {
      remote: {
        type: 'string',
        description: '远程仓库名称（默认为 origin）',
      },
      branch: {
        type: 'string',
        description: '分支名称（默认为当前分支）',
      },
      force: {
        type: 'boolean',
        description: '是否强制推送（默认为 false）',
      },
      tags: {
        type: 'boolean',
        description: '是否推送标签（默认为 false）',
      },
      cwd: {
        type: 'string',
        description: '工作目录（默认为当前目录）',
      },
    },
  },
  async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
    const cwd = (params.cwd as string) || process.cwd();
    const remote = (params.remote as string) || 'origin';
    const branch = (params.branch as string) || '';
    const force = params.force || false;
    const tags = params.tags || false;

    try {
      // 检查是否是 Git 仓库
      execSync('git rev-parse --is-inside-work-tree', {
        cwd,
        stdio: 'pipe',
      });
    } catch {
      return {
        success: false,
        content: '错误：当前目录不是 Git 仓库',
      };
    }

    try {
      let cmd = 'git push';

      if (force) {
        cmd += ' --force-with-lease';
      }

      cmd += ` ${remote}`;

      if (branch) {
        cmd += ` ${branch}`;
      }

      if (tags) {
        cmd += ' --tags';
      }

      const output = execSync(cmd, {
        cwd,
        encoding: 'utf-8',
      });

      return {
        success: true,
        content: `推送成功\n${output}`,
        metadata: { remote, branch, force, tags },
      };
    } catch (error) {
      return {
        success: false,
        content: `错误：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
};

/**
 * Git pull 工具
 */
export const gitPullTool: Tool = {
  name: 'git_pull',
  description: '从远程仓库拉取更新',
  permissionLevel: 'moderate' as PermissionLevel,
  parameters: {
    type: 'object',
    properties: {
      remote: {
        type: 'string',
        description: '远程仓库名称（默认为 origin）',
      },
      branch: {
        type: 'string',
        description: '分支名称（默认为当前分支）',
      },
      rebase: {
        type: 'boolean',
        description: '是否使用 rebase 模式（默认为 false）',
      },
      cwd: {
        type: 'string',
        description: '工作目录（默认为当前目录）',
      },
    },
  },
  async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
    const cwd = (params.cwd as string) || process.cwd();
    const remote = (params.remote as string) || 'origin';
    const branch = (params.branch as string) || '';
    const rebase = params.rebase || false;

    try {
      // 检查是否是 Git 仓库
      execSync('git rev-parse --is-inside-work-tree', {
        cwd,
        stdio: 'pipe',
      });
    } catch {
      return {
        success: false,
        content: '错误：当前目录不是 Git 仓库',
      };
    }

    try {
      let cmd = 'git pull';

      if (rebase) {
        cmd += ' --rebase';
      }

      cmd += ` ${remote}`;

      if (branch) {
        cmd += ` ${branch}`;
      }

      const output = execSync(cmd, {
        cwd,
        encoding: 'utf-8',
      });

      return {
        success: true,
        content: `拉取成功\n${output}`,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      if (errorMsg.includes('Already up to date')) {
        return {
          success: true,
          content: '已是最新版本',
        };
      }
      return {
        success: false,
        content: `错误：${errorMsg}`,
      };
    }
  },
};

/**
 * 获取状态符号
 */
function getStatusSymbol(status: string): string {
  const symbols: Record<string, string> = {
    M: '✏️',
    A: '✚',
    D: '✖️',
    R: '→',
    C: '©',
    U: '⚠️',
  };
  return symbols[status] || '•';
}
