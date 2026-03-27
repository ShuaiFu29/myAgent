/**
 * git_branch / git_checkout 工具
 *
 * 提供 Git 分支管理能力：
 * - 列出所有分支
 * - 创建新分支
 * - 切换分支
 * - 创建并切换分支
 * - 删除分支
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';

const execFileAsync = promisify(execFile);

async function runGit(args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  try {
    return await execFileAsync('git', args, { cwd, timeout: 15_000 });
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message: string };
    throw new Error(err.stderr?.trim() || err.message);
  }
}

// ── git_branch 工具 ──────────────────────────────────────

const branchParameters: JsonSchema = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['list', 'create', 'delete', 'current'],
      description: '操作类型：list（列出分支）、create（创建分支）、delete（删除分支）、current（显示当前分支）',
    },
    name: {
      type: 'string',
      description: '分支名称（create/delete 时必填）',
    },
    force: {
      type: 'boolean',
      description: '是否强制删除（delete 时有效，删除未合并的分支），默认 false',
    },
    remote: {
      type: 'boolean',
      description: 'list 时是否显示远程分支，默认 false（只显示本地）',
    },
  },
  required: ['action'],
};

export function createGitBranchTool(workingDir: string): Tool {
  return {
    name: 'git_branch',
    description:
      'Git 分支管理：列出分支（list）、创建分支（create）、删除分支（delete）、查看当前分支（current）。',
    parameters: branchParameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const action = params.action as string;
      const name = params.name as string | undefined;
      const force = (params.force as boolean | undefined) ?? false;
      const remote = (params.remote as boolean | undefined) ?? false;

      const gitDir = path.resolve(workingDir);

      try {
        switch (action) {
          case 'list': {
            const args = remote ? ['branch', '-a', '--format=%(refname:short)'] : ['branch', '--format=%(refname:short)'];
            const { stdout } = await runGit(args, gitDir);
            const currentResult = await runGit(['branch', '--show-current'], gitDir);
            const current = currentResult.stdout.trim();
            const branches = stdout.trim().split('\n').filter(Boolean);

            if (branches.length === 0) {
              return { success: true, content: '暂无分支（仓库可能没有提交）' };
            }

            const lines = branches.map((b) => {
              const trimmed = b.trim();
              const isCurrent = trimmed === current;
              return isCurrent ? `  * ${trimmed} (当前)` : `    ${trimmed}`;
            });

            return {
              success: true,
              content: `分支列表:\n${lines.join('\n')}`,
              metadata: { branches, current },
            };
          }

          case 'current': {
            const { stdout } = await runGit(['branch', '--show-current'], gitDir);
            const current = stdout.trim();
            return {
              success: true,
              content: current ? `当前分支: ${current}` : '（HEAD 处于 detached 状态）',
              metadata: { current },
            };
          }

          case 'create': {
            if (!name) return { success: false, content: '错误: create 操作需要提供 name 参数' };
            await runGit(['branch', name], gitDir);
            return {
              success: true,
              content: `✓ 已创建分支: ${name}（使用 git_checkout 切换到该分支）`,
              metadata: { branch: name },
            };
          }

          case 'delete': {
            if (!name) return { success: false, content: '错误: delete 操作需要提供 name 参数' };
            const flag = force ? '-D' : '-d';
            await runGit(['branch', flag, name], gitDir);
            return {
              success: true,
              content: `✓ 已删除分支: ${name}`,
              metadata: { branch: name, force },
            };
          }

          default:
            return { success: false, content: `未知操作: ${action}` };
        }
      } catch (error) {
        return { success: false, content: `git_branch 失败: ${(error as Error).message}` };
      }
    },
  };
}

// ── git_checkout 工具 ────────────────────────────────────

const checkoutParameters: JsonSchema = {
  type: 'object',
  properties: {
    branch: {
      type: 'string',
      description: '要切换到的分支名称',
    },
    create: {
      type: 'boolean',
      description: '是否在切换的同时创建新分支（等同于 git checkout -b），默认 false',
    },
    start_point: {
      type: 'string',
      description: '新分支的起点（commit、分支名或 tag），create=true 时有效',
    },
  },
  required: ['branch'],
};

export function createGitCheckoutTool(workingDir: string): Tool {
  return {
    name: 'git_checkout',
    description:
      '切换 Git 分支。设置 create=true 可同时创建并切换（等同于 git checkout -b）。注意：有未提交修改时切换可能失败。',
    parameters: checkoutParameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const branch = params.branch as string;
      const create = (params.create as boolean | undefined) ?? false;
      const startPoint = params.start_point as string | undefined;

      const gitDir = path.resolve(workingDir);

      try {
        const args: string[] = ['checkout'];
        if (create) {
          args.push('-b');
        }
        args.push(branch);
        if (startPoint) {
          args.push(startPoint);
        }

        await runGit(args, gitDir);

        const action = create ? `创建并切换到新分支` : `切换到分支`;
        const from = startPoint ? ` (基于 ${startPoint})` : '';

        return {
          success: true,
          content: `✓ ${action}: ${branch}${from}`,
          metadata: { branch, created: create, startPoint },
        };
      } catch (error) {
        return {
          success: false,
          content: `git_checkout 失败: ${(error as Error).message}`,
        };
      }
    },
  };
}
