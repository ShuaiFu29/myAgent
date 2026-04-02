/**
 * 终端 AgentCallbacks 工厂
 *
 * 将 Agent 事件（文本流、工具调用、错误等）渲染到终端，
 * 支持 Spinner、流式 Markdown 渲染和并发工具进度追踪。
 *
 * 从 repl.ts 拆分，保持向后兼容（repl.ts 重新 export createTerminalCallbacks）。
 */

import * as readline from 'node:readline';
import chalk from 'chalk';
import type { AgentCallbacks, ToolExecuteResult } from '../core/types.js';
import { LLMError, LLMErrorType } from '../core/types.js';
import { AIBehaviorTracker, AIActionType, ActionPriority } from '../core/ai-behavior-tracker.js';
import {
  Spinner,
  StreamRenderer,
  ToolProgressTracker,
  formatToolStart,
  formatToolEnd,
  formatBatchToolStart,
  formatBatchToolEnd,
  formatAssistantHeader,
} from './renderer.js';
import { generateDiffPreview } from './diff-preview.js';

// ── 错误提示 ────────────────────────────────────────────────

/**
 * 根据 LLMError 类型返回给用户的操作建议
 */
export function getLLMErrorHint(type: string, statusCode?: number): string {
  switch (type) {
    case LLMErrorType.AUTH_ERROR:
      return '请检查 API Key 是否正确。可通过 /init 重新配置，或检查环境变量 LLM_API_KEY。';
    case LLMErrorType.RATE_LIMIT:
      return '请求频率超限，稍后重试。如果持续发生，考虑切换到其他 Provider（/provider）。';
    case LLMErrorType.SERVER_ERROR:
      return `服务端暂时不可用（HTTP ${statusCode ?? '5xx'}），请稍后重试。`;
    case LLMErrorType.NETWORK_ERROR:
      return '网络连接失败，请检查网络连接或代理配置（HTTPS_PROXY 等环境变量）。';
    default:
      return '';
  }
}

// ── 终端回调工厂 ─────────────────────────────────────────────

/**
 * 创建终端用的 AgentCallbacks
 *
 * 负责将 Agent 事件渲染到终端，支持 Spinner 和流式输出。
 *
 * @param workingDir 工作目录（用于 diff 预览）
 * @param behaviorTracker AI 行为追踪器（可选）
 */
export function createTerminalCallbacks(
  workingDir?: string,
  behaviorTracker?: AIBehaviorTracker,
  permissionChecker?: { trustToolInSession(toolName: string): void }, // PermissionChecker 实例，用于设置会话信任
): AgentCallbacks {
  const spinner = new Spinner();
  const streamRenderer = new StreamRenderer();
  const progressTracker = new ToolProgressTracker();
  let headerPrinted = false; // 追踪本轮是否已打印 Assistant 标题
  let thinkingHeaderPrinted = false; // 追踪是否已打印思考过程标题
  const isTTY = process.stdout.isTTY ?? false;

  return {
    onTextChunk(text: string) {
      // 首次收到文本输出时，打印 Assistant 标题
      if (!headerPrinted) {
        // eslint-disable-next-line no-console
        console.log(formatAssistantHeader());
        headerPrinted = true;
      }
      streamRenderer.write(text);
    },

    async onToolStart(name: string, params: Record<string, unknown>) {
       // 工具调用前先 finalize 之前的流式输出（关闭卡片）
       streamRenderer.finalize();
       // 重置 header 标记，这样工具调用后如有新文本会开启新卡片
       headerPrinted = false;

       // 记录工具调用操作
       if (behaviorTracker) {
         behaviorTracker.recordAction(
           AIActionType.TOOL_CALL,
           `调用工具: ${name}`,
           { toolName: name, params },
           ActionPriority.HIGH
         );
       }

       // eslint-disable-next-line no-console
       console.log('\n' + formatToolStart(name, params));

       // 对文件修改工具展示 diff 预览
       if (workingDir && (name === 'write_file' || name === 'apply_diff' || name === 'patch_file')) {
         try {
           const preview = await generateDiffPreview(name, params, workingDir);
           if (preview) {
             // eslint-disable-next-line no-console
             console.log(chalk.dim('  ── diff preview ──'));
             // eslint-disable-next-line no-console
             console.log(preview);
             // eslint-disable-next-line no-console
             console.log(chalk.dim('  ──────────────────'));
           }
         } catch {
           // diff 预览失败不阻塞工具执行
         }
       }

       // 启动实时进度计时（TTY 模式下显示 ⏱ 行）
       progressTracker.start(name);
     },

    onToolEnd(name: string, result: ToolExecuteResult, durationMs?: number) {
      // 先停止计时器（清除 ⏱ 行），再打印最终结果
      const elapsed = progressTracker.stop();
      const finalDuration = durationMs ?? elapsed;
      // eslint-disable-next-line no-console
      console.log(formatToolEnd(name, result, finalDuration));
    },

    onError(error: Error) {
      progressTracker.stop(); // 清除进度计时行
      spinner.stop();
      streamRenderer.finalize(); // 确保输出被格式化

      if (error instanceof LLMError) {
        const typeLabel: Record<string, string> = {
          auth_error:    '认证错误',
          rate_limit:    'API 限流',
          server_error:  '服务端错误',
          network_error: '网络错误',
          unknown:       '未知错误',
        };
        const label = typeLabel[error.type] ?? error.type;
        const statusPart = error.statusCode ? ` [HTTP ${error.statusCode}]` : '';

        if (error.retryable) {
          // retryable=true 表示这是重试过程中的通知（还会继续重试）
          // 只显示简洁的一行提示，不打 hint（避免每次重试都重复输出）
          // eslint-disable-next-line no-console
          console.error(chalk.yellow(`\n  ⚠ ${label}${statusPart}：${error.message}`));
        } else {
          // retryable=false 表示最终失败，展示完整诊断信息 + 操作建议
          // eslint-disable-next-line no-console
          console.error(chalk.red(`\n  ❌ LLM 调用失败 · ${label}${statusPart}`));
          // eslint-disable-next-line no-console
          console.error(chalk.red(`     ${error.message}`));

          const hint = getLLMErrorHint(error.type, error.statusCode);
          if (hint) {
            // eslint-disable-next-line no-console
            console.error(chalk.dim(`  💡 ${hint}`));
          }
        }
      } else {
        // eslint-disable-next-line no-console
        console.error(chalk.red(`\n  ❌ ${error.message}`));
      }
    },

    onComplete() {
      progressTracker.stop(); // 确保计时行已清除
      spinner.stop();
      // 流式输出结束 → 关闭卡片样式 + 输出底部边框
      streamRenderer.finalize();
      // 重置标题状态，为下一轮做准备
      headerPrinted = false;
    },

    async onPermissionRequest(
      toolName: string,
      params: Record<string, unknown>,
    ): Promise<boolean> {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow(`\n  ⚠ 需要确认: ${chalk.bold(toolName)}`));
      const paramStr = JSON.stringify(params, null, 2)
        .split('\n')
        .map((line) => '    ' + line)
        .join('\n');
      // eslint-disable-next-line no-console
      console.log(chalk.dim(paramStr));

      return new Promise((resolve) => {
        const rl = readline.createInterface({
          input: process.stdin,
          output: process.stdout,
        });
        // eslint-disable-next-line no-console
        console.log(chalk.dim('  选项: (yes/no/trust) - trust 表示本次会话内信任此工具'));
        rl.question(chalk.yellow('  允许执行? (yes/no/trust): '), (answer) => {
          rl.close();
          const a = answer.trim().toLowerCase();
          
          // 如果选择 trust，将工具加入会话信任列表
          if (a === 'trust' || a === 't') {
            if (permissionChecker) {
              permissionChecker.trustToolInSession(toolName);
            }
            resolve(true);
          } else {
            resolve(a === 'yes' || a === 'y');
          }
        });
      });
    },

    onThinkingStart() {
       // 记录思考过程开始
       if (behaviorTracker) {
         behaviorTracker.recordThinking(
           '分析用户请求和任务',
           [
             {
               step: 1,
               description: '理解用户的需求',
             },
             {
               step: 2,
               description: '规划执行策略',
             },
             {
               step: 3,
               description: '确定所需工具',
             },
           ],
           '思考过程进行中',
           50
         );
       }
       thinkingHeaderPrinted = false;
       spinner.start('思考中...');
     },

     onThinkingChunk(text: string) {
       // 首次收到 thinking chunk 时，停止 spinner 并显示思考标题
       if (!thinkingHeaderPrinted) {
         spinner.stop();
         // eslint-disable-next-line no-console
         console.log(chalk.dim('\n  💭 Thinking'));
         thinkingHeaderPrinted = true;
       }

       if (!isTTY) {
         process.stdout.write(text);
         return;
       }

       // 灰色 gutter + 灰色文本展示思考过程
       let output = '';
       for (const ch of text) {
         if (ch === '\n') {
           output += '\n';
         } else {
           output += ch;
         }
       }
       process.stdout.write(chalk.dim(output));
     },

     onThinkingEnd() {
       spinner.stop();
       if (thinkingHeaderPrinted) {
         // 思考过程结束，输出分隔线
         // eslint-disable-next-line no-console
         console.log(chalk.dim('\n  ── thinking end ──\n'));
         thinkingHeaderPrinted = false;
       }
     },

    // ── 批量并发工具回调 ──

    onBatchToolStart(names: string[]) {
      // finalize 之前的流式文本输出
      streamRenderer.finalize();
      headerPrinted = false;

      // 打印并发工具组头部（一次性）
      // eslint-disable-next-line no-console
      console.log('\n' + formatBatchToolStart(names));

      // 启动批量计时（显示 "N 个工具并发执行中..."）
      progressTracker.startBatch(names);
    },

    onBatchToolEnd(
      results: Array<{ name: string; result: ToolExecuteResult; durationMs: number }>,
    ) {
      // 先停止计时器（清除 ⏱ 行），再打印批量汇总
      progressTracker.stop();
      // eslint-disable-next-line no-console
      console.log(formatBatchToolEnd(results));
    },
  };
}
