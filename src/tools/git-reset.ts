/**
 * git_reset 工具
 *
 * 重置 HEAD 到指定提交，支持 soft / mixed / hard 三种模式。
 * 权限级别：DANGEROUS（hard 模式会丢弃未提交的修改，不可恢复）
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { execGit, isGitRepo, resolveGitCwd } from './git-utils.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    mode: {
      type: 'string',
      enum: ['soft', 'mixed', 'hard'],
      description: [
        '重置模式:',
        '  soft  - 仅移动 HEAD，保留暂存区和工作区（撤销 commit，保留所有变更）',
        '  mixed - 移动 HEAD 并清空暂存区，保留工作区（默认，适合重新组织提交）',
        '  hard  - 移动 HEAD 并丢弃所有变更（⚠ 危险：工作区修改不可恢复）',
      ].join('\n'),
    },
    target: {
      type: 'string',
      description: [
        '重置的目标引用，例如：',
        '  HEAD~1      - 撤销最近一次提交',
        '  HEAD~3      - 撤销最近三次提交',
        '  abc1234     - 重置到指定 commit hash',
        '  main        - 重置到 main 分支的最新提交',
        '默认为 HEAD（仅在 mixed/soft 模式下有意义，用于取消暂存）',
      ].join('\n'),
    },
    cwd: {
      type: 'string',
      description: '工作目录（相对于项目根目录），可选',
    },
  },
  required: ['mode'],
};

/**
 * 创建 git_reset 工具实例
 */
export function createGitResetTool(workingDir: string): Tool {
  return {
    name: 'git_reset',
    description: [
      '重置 Git HEAD 到指定提交。支持三种模式：',
      '  soft  - 撤销 commit，保留所有修改在暂存区',
      '  mixed - 撤销 commit，保留修改在工作区（取消暂存）',
      '  hard  - 彻底丢弃所有未提交修改（⚠ 不可恢复，谨慎使用）',
      '常见场景：撤销错误提交、清空工作区、回退到历史版本。',
    ].join('\n'),
    parameters,
    // hard 模式不可恢复，整体标记为 DANGEROUS
    permissionLevel: PermissionLevel.DANGEROUS,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const mode = params.mode as string;
      const target = (params.target as string | undefined) ?? 'HEAD';
      const cwd = resolveGitCwd(workingDir, params.cwd as string | undefined);

      if (!['soft', 'mixed', 'hard'].includes(mode)) {
        return { success: false, content: `错误: 无效的模式 "${mode}"，可选: soft, mixed, hard` };
      }

      if (!(await isGitRepo(cwd))) {
        return { success: false, content: '错误: 当前目录不是 Git 仓库' };
      }

      try {
        // hard 模式前先显示将被丢弃的变更摘要（作为信息记录）
        let discardSummary = '';
        if (mode === 'hard') {
          try {
            const status = await execGit('status --porcelain', cwd);
            if (status.trim()) {
              const lines = status.trim().split('\n');
              discardSummary = `（将丢弃 ${lines.length} 个文件的未提交修改）`;
            }
          } catch {
            // 获取状态失败不阻断操作
          }
        }

        // 获取当前 HEAD 信息（用于输出）
        let currentHash = '';
        try {
          currentHash = (await execGit('rev-parse --short HEAD', cwd)).trim();
        } catch {
          // 获取 hash 失败不阻断
        }

        // 执行 reset
        await execGit(`reset --${mode} ${target}`, cwd);

        // 获取重置后的 HEAD
        let newHash = '';
        try {
          newHash = (await execGit('rev-parse --short HEAD', cwd)).trim();
        } catch {
          // ignore
        }

        const modeDesc: Record<string, string> = {
          soft:  '✓ soft reset 完成，修改已移至暂存区',
          mixed: '✓ mixed reset 完成，修改已移至工作区（取消暂存）',
          hard:  `✓ hard reset 完成${discardSummary}，工作区已恢复到 ${target}`,
        };

        const lines = [modeDesc[mode]];
        if (currentHash && newHash && currentHash !== newHash) {
          lines.push(`  HEAD: ${currentHash} → ${newHash}`);
        }
        if (mode !== 'hard') {
          lines.push(`  💡 使用 git_status 查看当前文件状态，或 git_commit 重新提交`);
        }

        return {
          success: true,
          content: lines.join('\n'),
          metadata: { mode, target, previousHash: currentHash, newHash },
        };
      } catch (error) {
        const msg = (error as Error).message;

        if (msg.includes('ambiguous argument') || msg.includes('unknown revision')) {
          return {
            success: false,
            content: `错误: 无效的目标引用 "${target}"\n💡 提示: 使用 git_log 查看可用的提交 hash，或使用 HEAD~N 语法`,
          };
        }
        return { success: false, content: `错误: ${msg}` };
      }
    },
  };
}
