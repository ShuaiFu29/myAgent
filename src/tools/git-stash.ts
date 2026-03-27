/**
 * git_stash 工具
 *
 * 管理 Git 暂存区（stash）：临时保存/恢复未提交的修改。
 * 权限级别：MODERATE（会修改工作区状态）
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['push', 'pop', 'apply', 'list', 'drop', 'show', 'clear'],
      description: [
        'stash 操作:',
        '  push  - 将当前未提交修改保存到 stash（默认）',
        '  pop   - 恢复最近一次 stash 并从列表中删除',
        '  apply - 恢复指定 stash 但不从列表删除',
        '  list  - 列出所有 stash',
        '  drop  - 删除指定 stash',
        '  show  - 查看指定 stash 的内容',
        '  clear - 清空所有 stash',
      ].join('\n'),
    },
    message: {
      type: 'string',
      description: '（push 专用）stash 描述信息，方便后续识别',
    },
    index: {
      type: 'number',
      description: '（pop/apply/drop/show 专用）stash 序号，默认 0（最新的 stash）',
    },
    includeUntracked: {
      type: 'boolean',
      description: '（push 专用）是否同时暂存未追踪的新文件（-u）。默认 false',
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: ['action'],
};

/**
 * 创建 git_stash 工具实例
 */
export function createGitStashTool(workingDir: string): Tool {
  return {
    name: 'git_stash',
    description:
      '管理 Git 暂存区（stash）。支持保存（push）、恢复（pop/apply）、列出（list）、删除（drop/clear）和查看（show）操作。适用于临时切换任务前保存工作进度。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const action = (params.action as string) ?? 'push';
      const message = params.message as string | undefined;
      const index = params.index as number | undefined;
      const includeUntracked = params.includeUntracked as boolean | undefined;
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      // stash 引用（stash@{N}）
      const stashRef = `stash@{${index ?? 0}}`;

      try {
        switch (action) {
          case 'push': {
            // git stash push [-u] [-m "message"]
            const args = ['stash', 'push'];
            if (includeUntracked) args.push('-u');
            if (message) args.push('-m', `"${message.replace(/"/g, '\\"')}"`);

            const output = await execGit(args.join(' '), cwd);
            const trimmed = output.trim();

            if (trimmed === 'No local changes to save') {
              return { success: true, content: '✓ 没有需要暂存的修改' };
            }

            return {
              success: true,
              content: `✓ 已将当前修改保存到 stash${message ? `（${message}）` : ''}\n  使用 git_stash list 查看所有暂存`,
              metadata: { action, message },
            };
          }

          case 'pop': {
            const output = await execGit(`stash pop ${stashRef}`, cwd);
            const statsMatch = output.match(/(\d+ files? changed.*)/);
            const lines = [`✓ 已恢复 ${stashRef} 并从列表中移除`];
            if (statsMatch) lines.push(`  变更统计: ${statsMatch[1]}`);
            return {
              success: true,
              content: lines.join('\n'),
              metadata: { action, index: index ?? 0 },
            };
          }

          case 'apply': {
            const output = await execGit(`stash apply ${stashRef}`, cwd);
            const statsMatch = output.match(/(\d+ files? changed.*)/);
            const lines = [`✓ 已应用 ${stashRef}（保留在 stash 列表中）`];
            if (statsMatch) lines.push(`  变更统计: ${statsMatch[1]}`);
            return {
              success: true,
              content: lines.join('\n'),
              metadata: { action, index: index ?? 0 },
            };
          }

          case 'list': {
            const output = await execGit('stash list', cwd);
            const trimmed = output.trim();
            if (!trimmed) {
              return { success: true, content: '暂存列表为空' };
            }
            return {
              success: true,
              content: `Git Stash 列表:\n${trimmed}`,
            };
          }

          case 'drop': {
            await execGit(`stash drop ${stashRef}`, cwd);
            return {
              success: true,
              content: `✓ 已删除 ${stashRef}`,
              metadata: { action, index: index ?? 0 },
            };
          }

          case 'show': {
            const output = await execGit(`stash show -p ${stashRef}`, cwd);
            const trimmed = output.trim();
            if (!trimmed) {
              return { success: true, content: `${stashRef} 没有内容` };
            }
            return {
              success: true,
              content: `${stashRef} 的内容:\n${trimmed}`,
            };
          }

          case 'clear': {
            await execGit('stash clear', cwd);
            return {
              success: true,
              content: '✓ 已清空所有 stash',
              metadata: { action },
            };
          }

          default:
            return {
              success: false,
              content: `错误: 未知操作 "${action}"，可用: push, pop, apply, list, drop, show, clear`,
            };
        }
      } catch (error) {
        const msg = (error as Error).message;

        if (msg.includes('No stash entries found') || msg.includes('is not a stash-like commit')) {
          return {
            success: false,
            content: `错误: ${stashRef} 不存在\n💡 提示: 使用 git_stash action=list 查看现有暂存`,
          };
        }
        if (msg.includes('conflict')) {
          return {
            success: false,
            content: `恢复 stash 时发生冲突: ${msg}\n💡 提示: 请手动解决冲突后使用 git add 标记为已解决`,
          };
        }
        return { success: false, content: `错误: ${msg}` };
      }
    },
  };
}
