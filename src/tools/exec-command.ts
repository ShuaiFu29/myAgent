/**
 * exec_command 工具
 *
 * 在 Shell 中执行命令，支持工作目录、超时配置和后台执行模式。
 */

import { exec } from 'node:child_process';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import type { BackgroundTaskManager } from '../core/background-tasks.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    command: {
      type: 'string',
      description: '要执行的 Shell 命令。支持任何 Shell 命令，如 ls、find、grep、npm、git 等。可以是系统范围的命令。',
    },
    cwd: {
      type: 'string',
      description: '命令执行的工作目录。可以是绝对路径（如 /home/user/project）或相对于项目根目录的相对路径。如果不指定，使用项目根目录。',
    },
    timeout: {
      type: 'number',
      description: '超时时间（毫秒），默认 30000',
      default: 30000,
    },
    background: {
      type: 'boolean',
      description: '是否在后台执行。适用于耗时较长的命令（如 npm install、构建等），后台执行不阻塞对话，完成后会自动通知结果。默认 false',
      default: false,
    },
  },
  required: ['command'],
};

/** 默认超时 30 秒 */
const DEFAULT_TIMEOUT = 30_000;

/** 后台任务默认超时 5 分钟 */
const BACKGROUND_DEFAULT_TIMEOUT = 300_000;

/** 最大输出长度（字符数），防止过大输出撑爆上下文 */
const MAX_OUTPUT_LENGTH = 50_000;

/**
 * 危险命令黑名单 — 直接拒绝执行，防止误操作破坏系统。
 * 使用正则匹配命令的开头部分（去除前导空格后）。
 */
const DANGEROUS_COMMAND_PATTERNS: RegExp[] = [
  // 删除系统关键目录
  /^rm\s+(-[a-z]*f[a-z]*\s+|--force\s+|--recursive\s+)*\s*\/(?!(?:tmp|var\/tmp|home\/\w+\/\.my-claude-code))/i,
  // 危险的格式化操作
  /^(?:mkfs|fdisk|parted|dd\s+if=\/dev)\b/i,
  // 修改 sudoers
  /visudo|\/etc\/sudoers/i,
  // 删除 /etc /usr /bin /lib 等系统目录
  /\brm\s+.*\s+\/(?:etc|usr|bin|sbin|lib|lib64|boot|sys|proc)\b/i,
  // fork bomb
  /:\(\)\s*\{.*:\|:.*\}/,
  // 写入 /dev/sda 等块设备
  />\s*\/dev\/(?:sd[a-z]|nvme|mmcblk)/i,
  // chmod 777 根目录
  /chmod\s+(?:-R\s+)?7{3}\s+\//i,
  // 清空 crontab
  /crontab\s+-r\b/i,
];

/**
 * 检查命令是否触发危险黑名单
 * @returns 匹配的模式描述，未触发时返回 null
 */
function checkDangerousCommand(command: string): string | null {
  const trimmed = command.trim();
  for (const pattern of DANGEROUS_COMMAND_PATTERNS) {
    if (pattern.test(trimmed)) {
      return pattern.source;
    }
  }
  return null;
}

export interface ExecCommandOptions {
  workingDir: string;
  backgroundTaskManager?: BackgroundTaskManager;
}

/**
 * 创建 exec_command 工具实例
 *
 * @param optionsOrWorkingDir - 选项对象或默认工作目录（向后兼容）
 */
export function createExecCommandTool(optionsOrWorkingDir: string | ExecCommandOptions): Tool {
  const options: ExecCommandOptions = typeof optionsOrWorkingDir === 'string'
    ? { workingDir: optionsOrWorkingDir }
    : optionsOrWorkingDir;

  const { workingDir, backgroundTaskManager } = options;

  return {
    name: 'exec_command',
    description:
      '在 Shell 中执行命令。返回命令的 stdout 和 stderr 输出。支持指定工作目录、超时时间和后台执行模式。对于耗时较长的命令（如 npm install、npm run build），建议使用 background: true 在后台执行。',
    parameters,
    permissionLevel: PermissionLevel.DANGEROUS,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const command = params.command as string;
      const cwd = params.cwd as string | undefined;
      const background = params.background as boolean | undefined;
      const timeout = (params.timeout as number) ?? (background ? BACKGROUND_DEFAULT_TIMEOUT : DEFAULT_TIMEOUT);

      // 安全检查 1：危险命令黑名单
      const dangerMatch = checkDangerousCommand(command);
      if (dangerMatch) {
        return {
          success: false,
          content: `⛔ 命令被安全策略拒绝: 该命令可能对系统造成不可逆损害，已阻止执行。\n命令: ${command}`,
          metadata: { blocked: true, reason: 'dangerous_command' },
        };
      }

      // 解析工作目录：支持绝对路径和相对路径
      let execCwd: string;
      if (cwd) {
        // 如果是绝对路径，直接使用；否则相对于项目根目录
        execCwd = path.isAbsolute(cwd) ? cwd : path.resolve(workingDir, cwd);
      } else {
        execCwd = workingDir;
      }

      // 安全检查 2：验证工作目录存在（可选，不强制限制范围）
      // 注意：我们允许在系统任何地方执行命令，但会验证目录是否存在
      try {
        const fs = await import('node:fs/promises');
        await fs.access(execCwd);
      } catch {
        // 目录不存在，但仍然允许执行命令（可能是创建新目录的命令）
        // 只是记录一个警告
      }

      // 后台执行模式
      if (background && backgroundTaskManager) {
        const taskId = backgroundTaskManager.submit(command, execCwd, timeout);
        return {
          success: true,
          content: `命令已提交到后台执行 (任务 #${taskId})。完成后会自动通知结果。\n命令: ${command}\n可使用 /tasks 查看任务状态。`,
          metadata: { taskId, background: true },
        };
      }

      return new Promise<ToolExecuteResult>((resolve) => {
        const childProcess = exec(
          command,
          {
            cwd: execCwd,
            timeout,
            maxBuffer: 10 * 1024 * 1024, // 10MB buffer
            env: { ...process.env, FORCE_COLOR: '0' }, // 禁用颜色输出，避免 ANSI 码
          },
          (error, stdout, stderr) => {
            let output = '';

            if (stdout) {
              output += stdout;
            }
            if (stderr) {
              if (output) output += '\n--- stderr ---\n';
              output += stderr;
            }

            // 截断过长输出
            if (output.length > MAX_OUTPUT_LENGTH) {
              output =
                output.slice(0, MAX_OUTPUT_LENGTH) +
                `\n\n... (输出已截断，总长度 ${output.length} 字符)`;
            }

            if (error) {
              // 超时
              if (error.killed) {
                resolve({
                  success: false,
                  content: `命令执行超时 (${timeout}ms): ${command}\n${output}`.trim(),
                  metadata: { exitCode: null, timedOut: true },
                });
                return;
              }

              // 非零退出码
              const exitCode = error.code ?? 1;
              resolve({
                success: false,
                content: output || `命令执行失败 (退出码 ${exitCode}): ${error.message}`,
                metadata: { exitCode, timedOut: false },
              });
              return;
            }

            resolve({
              success: true,
              content: output || '(命令执行成功，无输出)',
              metadata: { exitCode: 0, timedOut: false },
            });
          },
        );

        // 安全兜底：确保子进程不会挂起
        childProcess.stdin?.end();
      });
    },
  };
}
