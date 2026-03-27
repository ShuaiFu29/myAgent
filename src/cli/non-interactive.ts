/**
 * 非交互模式运行器
 *
 * 支持两种使用方式：
 * 1. `-m "问题"` 单次执行：my-claude-code -m "帮我写个 hello world"
 * 2. stdin 管道输入：echo "问题" | my-claude-code
 * 3. `--pipe` 管道模式：输出纯文本（无彩色、无 spinner），适合脚本集成
 *
 * 非交互模式下：
 * - 不启动 REPL 循环
 * - 执行一次 Agent Loop 后退出
 * - 支持流式输出
 * - 退出码: 0=成功, 1=错误
 */

import chalk from 'chalk';
import type { AgentCallbacks, ToolExecuteResult } from '../core/types.js';
import {
  Spinner,
  StreamRenderer,
  formatToolStart,
  formatToolEnd,
  formatBatchToolStart,
  formatBatchToolEnd,
} from './renderer.js';

export interface NonInteractiveOptions {
  /** 是否为纯管道模式（禁用彩色输出、spinner） */
  pipeMode?: boolean;
}

/**
 * 从 stdin 读取管道输入
 *
 * 如果 stdin 是 TTY（交互终端），返回 null
 * 如果 stdin 有管道输入，读取全部内容并返回
 */
export async function readStdinPipe(): Promise<string | null> {
  // isTTY 为 true 表示是交互终端，不是管道
  if (process.stdin.isTTY) {
    return null;
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf-8').trim();
      resolve(text || null);
    });
    process.stdin.on('error', reject);

    // 超时保护：5秒内没有数据则认为无输入
    setTimeout(() => {
      if (chunks.length === 0) {
        process.stdin.destroy();
        resolve(null);
      }
    }, 5000);
  });
}

/**
 * 创建非交互模式的回调
 *
 * 根据 pipeMode 决定是否使用彩色输出
 */
export function createNonInteractiveCallbacks(options: NonInteractiveOptions = {}): AgentCallbacks {
  const { pipeMode = false } = options;
  const spinner = new Spinner();
  const renderer = new StreamRenderer();

  return {
    onTextChunk: (text: string) => {
      spinner.stop();
      if (pipeMode) {
        // 管道模式：纯文本输出到 stdout
        process.stdout.write(text);
      } else {
        renderer.write(text);
      }
    },

    onToolStart: (name: string, params: Record<string, unknown>) => {
      spinner.stop();
      if (!pipeMode) {
        // eslint-disable-next-line no-console
        console.error(formatToolStart(name, params));
      }
    },

    onToolEnd: (name: string, result: ToolExecuteResult, durationMs?: number) => {
      if (!pipeMode) {
        // eslint-disable-next-line no-console
        console.error(formatToolEnd(name, result, durationMs));
      }
    },

    onError: (error: Error) => {
      spinner.stop();
      if (pipeMode) {
        // eslint-disable-next-line no-console
        console.error(error.message);
      } else {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ 错误: ${error.message}`));
      }
    },

    onComplete: () => {
      spinner.stop();
      if (!pipeMode) {
        // eslint-disable-next-line no-console
        console.log(); // 结尾换行
      }
    },

    onPermissionRequest: async (
      toolName: string,
      _params: Record<string, unknown>,
    ): Promise<boolean> => {
      // 非交互模式下自动拒绝需要确认的操作（除非 --auto-approve）
      if (pipeMode) {
        // eslint-disable-next-line no-console
        console.error(`[权限拒绝] ${toolName}: 非交互模式下不允许此操作`);
        return false;
      }

      // 非管道模式但非交互(-m) — 也自动拒绝
      // eslint-disable-next-line no-console
      console.error(
        chalk.yellow(`  ⚠ 跳过 ${toolName}(需要确认): 非交互模式，请使用 --auto-approve`),
      );
      return false;
    },

    onThinkingStart: () => {
      if (!pipeMode) {
        spinner.start('思考中...');
      }
    },

    onThinkingEnd: () => {
      spinner.stop();
    },

    onBatchToolStart: (names: string[]) => {
      spinner.stop();
      if (!pipeMode) {
        // eslint-disable-next-line no-console
        console.error(formatBatchToolStart(names));
      }
    },

    onBatchToolEnd: (
      results: Array<{ name: string; result: ToolExecuteResult; durationMs: number }>,
    ) => {
      if (!pipeMode) {
        // eslint-disable-next-line no-console
        console.error(formatBatchToolEnd(results));
      }
    },
  };
}
