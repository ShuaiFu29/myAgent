/**
 * Readline 基础 UI 实现
 *
 * 使用 Node.js 原生 readline 模块实现 UIInterface。
 * 这是当前的默认 UI 实现，未来可以被 Ink 实现替代。
 */

import * as readline from 'node:readline';
import chalk from 'chalk';
import { renderMarkdown } from './renderer.js';
import type { UIInterface, UIEventType, UIOutputOptions, UILoadingState, UIPermissionOptions, UIPermissionResult } from './ui-interface.js';

export interface ReadlineUIOptions {
  /** 输入流（默认 process.stdin） */
  input?: NodeJS.ReadableStream;
  /** 输出流（默认 process.stdout） */
  output?: NodeJS.WritableStream;
  /** 是否启用历史记录 */
  history?: string[];
  /** 自动补全函数 */
  completer?: (line: string) => [string[], string];
}

export class ReadlineUI implements UIInterface {
  private rl: readline.Interface | null = null;
  private inputStream: NodeJS.ReadableStream;
  private outputStream: NodeJS.WritableStream;
  private history: string[];
  private completer?: (line: string) => [string[], string];
  private eventHandlers: Map<UIEventType, Set<(data?: unknown) => void>> = new Map();
  private isStreaming = false;
  private loadingInterval: NodeJS.Timeout | null = null;

  constructor(options?: ReadlineUIOptions) {
    this.inputStream = options?.input ?? process.stdin;
    this.outputStream = options?.output ?? process.stdout;
    this.history = options?.history ?? [];
    this.completer = options?.completer;
  }

  async initialize(): Promise<void> {
    this.rl = readline.createInterface({
      input: this.inputStream,
      output: this.outputStream,
      history: this.history,
      completer: this.completer,
      terminal: process.stdout.isTTY,
    });

    // 监听 SIGINT（Ctrl+C）
    this.rl.on('SIGINT', () => {
      this.emit('interrupt');
    });

    // 监听 close 事件
    this.rl.on('close', () => {
      this.emit('exit');
    });
  }

  async cleanup(): Promise<void> {
    if (this.loadingInterval) {
      clearInterval(this.loadingInterval);
      this.loadingInterval = null;
    }
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
  }

  showWelcome(message: string): void {
    this.outputStream.write(message + '\n');
  }

  async prompt(promptText = '> '): Promise<string> {
    return new Promise((resolve) => {
      if (!this.rl) {
        resolve('');
        return;
      }
      this.rl.question(promptText, (answer) => {
        resolve(answer);
      });
    });
  }

  output(text: string, options?: UIOutputOptions): void {
    if (options?.isMarkdown) {
      text = renderMarkdown(text);
    }

    if (options?.isError) {
      text = chalk.red(text);
    }

    if (options?.isStream) {
      this.streamOutput(text);
    } else {
      this.outputStream.write(text + '\n');
    }
  }

  streamOutput(text: string): void {
    this.outputStream.write(text);
    this.isStreaming = true;
  }

  endStream(): void {
    if (this.isStreaming) {
      this.outputStream.write('\n');
      this.isStreaming = false;
    }
  }

  setLoading(state: UILoadingState): void {
    if (state.isLoading) {
      const spinner = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
      let index = 0;

      this.loadingInterval = setInterval(() => {
        const frame = spinner[index % spinner.length];
        const message = state.message ? ` ${state.message}` : '';
        process.stdout.write(`\r${chalk.cyan(frame)}${message}`);
        index++;
      }, 80);
    } else {
      if (this.loadingInterval) {
        clearInterval(this.loadingInterval);
        this.loadingInterval = null;
      }
      process.stdout.write('\r\x1b[K'); // 清除当前行
    }
  }

  showError(message: string): void {
    this.outputStream.write(chalk.red(`❌ ${message}\n`));
  }

  showSuccess(message: string): void {
    this.outputStream.write(chalk.green(`✓ ${message}\n`));
  }

  showWarning(message: string): void {
    this.outputStream.write(chalk.yellow(`⚠ ${message}\n`));
  }

  showInfo(message: string): void {
    this.outputStream.write(chalk.blue(`ℹ ${message}\n`));
  }

  async requestPermission(options: UIPermissionOptions): Promise<UIPermissionResult> {
    const levelLabel = options.level === 'dangerous' ? chalk.red('危险') : chalk.yellow('中等');
    const paramsStr = options.params ? `\n参数: ${JSON.stringify(options.params, null, 2)}` : '';

    const message = `${levelLabel}权限: 工具 "${options.toolName}" 需要确认${paramsStr}\n是否继续? (yes/no) `;

    return new Promise((resolve) => {
      if (!this.rl) {
        resolve({ approved: false });
        return;
      }

      this.rl.question(chalk.yellow(message), (answer) => {
        const approved = answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y';
        resolve({ approved, remember: false });
      });
    });
  }

  showHelp(content: string): void {
    this.outputStream.write(renderMarkdown(content) + '\n');
  }

  clear(): void {
    // eslint-disable-next-line no-console
    console.clear();
  }

  showProgress(current: number, total: number, label?: string): void {
    const percentage = Math.round((current / total) * 100);
    const barLength = 30;
    const filledLength = Math.round((barLength * current) / total);
    const bar = '█'.repeat(filledLength) + '░'.repeat(barLength - filledLength);
    const labelStr = label ? ` ${label}` : '';
    process.stdout.write(`\r${bar} ${percentage}%${labelStr}`);
  }

  hideProgress(): void {
    process.stdout.write('\r\x1b[K'); // 清除当前行
  }

  on(event: UIEventType, handler: (data?: unknown) => void): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }
    this.eventHandlers.get(event)!.add(handler);
  }

  off(event: UIEventType, handler: (data?: unknown) => void): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      handlers.delete(handler);
    }
  }

  getTerminalWidth(): number {
    return process.stdout.columns || 80;
  }

  getTerminalHeight(): number {
    return process.stdout.rows || 24;
  }

  private emit(event: UIEventType, data?: unknown): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      handlers.forEach((handler) => handler(data));
    }
  }
}
