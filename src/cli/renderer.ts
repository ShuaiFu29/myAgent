/**
 * 终端渲染器
 *
 * 提供 Markdown 渲染、语法高亮、Spinner 等终端 UI 增强功能。
 */

import chalk from 'chalk';
import { marked } from 'marked';
import { markedTerminal } from 'marked-terminal';
import { highlight } from 'cli-highlight';

// 配置 marked 使用终端渲染器
marked.use(
  markedTerminal({
    // 代码块使用语法高亮
    code: (code: string, lang?: string) => {
      try {
        const highlighted = highlight(code, {
          language: lang || 'plaintext',
          ignoreIllegals: true,
        });
        const langLabel = lang ? chalk.bgGray.white(` ${lang} `) : '';
        const topBorder = chalk.dim('  ╭' + '─'.repeat(58)) + langLabel;
        const bottomBorder = chalk.dim('  ╰' + '─'.repeat(58 + (lang ? lang.length + 2 : 0)));
        const indented = highlighted
          .split('\n')
          .map((line) => chalk.dim('  │ ') + line)
          .join('\n');
        return `\n${topBorder}\n${indented}\n${bottomBorder}\n`;
      } catch {
        return `\n${chalk.dim('  ```' + (lang || ''))}\n${code}\n${chalk.dim('  ```')}\n`;
      }
    },
    // 行内代码样式
    codespan: (text: string) => chalk.bgGray(` ${text} `),
    // 标题样式
    heading: (text: string, level: number) => {
      if (level === 1) {
        return `\n${chalk.bold.cyan('━'.repeat(2))} ${chalk.bold.cyan(text)}\n`;
      }
      if (level === 2) {
        return `\n${chalk.bold.blue('──')} ${chalk.bold.blue(text)}\n`;
      }
      const prefix = chalk.dim('─'.repeat(level));
      return `\n${prefix} ${chalk.bold(text)}\n`;
    },
    // 链接样式
    link: (href: string, _title: string, text: string) =>
      `${chalk.blue.underline(text)} ${chalk.dim(`(${href})`)}`,
    // 强调
    strong: (text: string) => chalk.bold(text),
    em: (text: string) => chalk.italic(text),
    // 列表项
    listitem: (text: string) => `  ${chalk.cyan('•')} ${text}\n`,
    // 有序列表项数字由 marked 自行处理
    // 水平线
    hr: () => chalk.dim('  ' + '─'.repeat(56)) + '\n',
    // 引用块
    blockquote: (text: string) =>
      text
        .split('\n')
        .map((line) => chalk.dim('  ┃ ') + chalk.italic.dim(line))
        .join('\n') + '\n',
    // 表格相关
    table: (header: string, body: string) =>
      '\n' + header + body + '\n',
    tablerow: (content: string) =>
      content + '\n' + chalk.dim('  ' + '─'.repeat(56)) + '\n',
    tablecell: (content: string, flags: { header?: boolean }) =>
      (flags.header ? chalk.bold(content) : content) + chalk.dim(' │ '),
    // 段落 — 添加前导缩进
    paragraph: (text: string) => `${text}\n\n`,
  } as Parameters<typeof markedTerminal>[0]),
);

/**
 * 将 Markdown 文本渲染为终端格式
 */
export function renderMarkdown(text: string): string {
  try {
    return (marked.parse(text) as string).trim();
  } catch {
    return text;
  }
}

/**
 * 终端 Spinner 管理器
 *
 * 基于 ora 实现，提供思考/加载状态展示
 */
export class Spinner {
  private spinner: ReturnType<typeof import('ora').default> | null = null;
  private oraModule: typeof import('ora') | null = null;

  /** 懒加载 ora（ESM 模块） */
  private async getOra() {
    if (!this.oraModule) {
      this.oraModule = await import('ora');
    }
    return this.oraModule.default;
  }

  /** 开始旋转 */
  async start(text: string = '思考中...'): Promise<void> {
    try {
      const ora = await this.getOra();
      this.spinner = ora({
        text: chalk.dim(text),
        spinner: 'dots',
        color: 'cyan',
      }).start();
    } catch {
      // 如果 ora 加载失败，降级为简单输出
      process.stdout.write(chalk.dim(`  ⏳ ${text}`));
    }
  }

  /** 停止旋转 */
  stop(): void {
    if (this.spinner) {
      this.spinner.stop();
      this.spinner = null;
    }
  }

  /** 更新文本 */
  update(text: string): void {
    if (this.spinner) {
      this.spinner.text = chalk.dim(text);
    }
  }
}

/**
 * 流式文本渲染器 — 极简风格
 *
 * 策略：纯流式输出，仅添加一个非常淡的左侧 gutter 标记 AI 回复区域。
 * 不使用背景色、不做 erase-and-replace，保持终端原生体验。
 */
export class StreamRenderer {
  private buffer = '';
  private atLineStart = true;
  private isTTY = process.stdout.isTTY ?? false;
  private readonly gutter: string;

  constructor() {
    this.gutter = chalk.dim('  │ ');
  }

  /** 流式写入文本，每行前加一个淡色 gutter */
  write(text: string): void {
    this.buffer += text;

    // 非 TTY 环境：直接原始输出
    if (!this.isTTY) {
      process.stdout.write(text);
      return;
    }

    let output = '';
    for (const ch of text) {
      if (this.atLineStart && ch !== '\n') {
        output += this.gutter;
        this.atLineStart = false;
      }
      if (ch === '\n') {
        output += '\n';
        this.atLineStart = true;
      } else {
        output += ch;
      }
    }

    process.stdout.write(output);
  }

  /** 获取收集到的完整原始文本 */
  getContent(): string {
    return this.buffer;
  }

  /**
   * 结束流式输出，确保干净收尾
   * 返回 true 表示有内容，false 表示无内容
   */
  finalize(): boolean {
    const content = this.buffer.trim();
    if (!content) {
      this.reset();
      return false;
    }

    // 确保最后一行有换行
    if (!this.atLineStart) {
      process.stdout.write('\n');
    }

    this.reset();
    return true;
  }

  /** 重置状态 */
  reset(): void {
    this.buffer = '';
    this.atLineStart = true;
  }
}

/**
 * 格式化工具调用开始 — 卡片风格
 */
export function formatToolStart(name: string, params: Record<string, unknown>): string {
  const paramParts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string' && v.length > 50) {
      paramParts.push(`${chalk.dim(k)}=${chalk.yellow('"' + v.slice(0, 47) + '..."')}`);
    } else if (typeof v === 'boolean') {
      paramParts.push(`${chalk.dim(k)}=${chalk.magenta(String(v))}`);
    } else if (typeof v === 'number') {
      paramParts.push(`${chalk.dim(k)}=${chalk.magenta(String(v))}`);
    } else if (typeof v === 'string') {
      paramParts.push(`${chalk.dim(k)}=${chalk.yellow(JSON.stringify(v))}`);
    } else {
      paramParts.push(`${chalk.dim(k)}=${chalk.yellow(JSON.stringify(v))}`);
    }
  }

  // 工具图标映射
  const iconMap: Record<string, string> = {
    read_file: '📖',
    write_file: '📝',
    apply_diff: '✏️',
    patch_file: '🩹',
    find_symbol: '🔎',
    search_files: '🔍',
    list_dir: '📂',
    glob_files: '🗂️',
    exec_command: '⚡',
    web_fetch: '🌐',
    git_status: '📊',
    git_diff: '📊',
    git_log: '📜',
    git_commit: '💾',
    git_branch: '🌿',
    git_checkout: '🔀',
    move_file: '📦',
    delete_file: '🗑️',
    create_directory: '📁',
  };
  const icon = iconMap[name] ?? '⚙️';

  const lines: string[] = [];
  lines.push(chalk.dim('  ┌─ ') + icon + ' ' + chalk.bold.cyan(name));
  if (paramParts.length > 0) {
    lines.push(chalk.dim('  │  ') + paramParts.join(chalk.dim(', ')));
  }

  return lines.join('\n');
}

/**
 * 格式化工具执行结果
 * @param durationMs - 可选的执行耗时（毫秒）
 */
export function formatToolEnd(
  name: string,
  result: { success: boolean; content: string },
  durationMs?: number,
): string {
  const statusIcon = result.success ? chalk.green('✓') : chalk.red('✗');
  const statusLabel = result.success ? chalk.green('完成') : chalk.red('失败');
  const durationText = durationMs !== undefined ? ' ' + chalk.dim(formatDuration(durationMs)) : '';

  const lines: string[] = [];

  // 结果预览（限制行数和宽度）
  const contentLines = result.content.split('\n').filter((l) => l.trim());
  const maxPreviewLines = 5;
  const previewLines = contentLines.slice(0, maxPreviewLines);

  if (previewLines.length > 0) {
    for (const line of previewLines) {
      const trimmed = line.length > 100 ? line.slice(0, 97) + '...' : line;
      lines.push(chalk.dim(`  │  ${trimmed}`));
    }
    if (contentLines.length > maxPreviewLines) {
      lines.push(chalk.dim(`  │  ... (${contentLines.length - maxPreviewLines} more lines)`));
    }
  }

  lines.push(chalk.dim('  └─ ') + statusIcon + ' ' + chalk.dim(name) + ' ' + statusLabel + durationText);

  return lines.join('\n');
}

/**
 * 格式化批量并发工具组的开始 — 紧凑横排样式
 *
 * 示例输出：
 *   ┌─ ⚡ 并发执行 3 个工具
 *   │  🔍 search_files  📖 read_file  📂 list_dir
 */
export function formatBatchToolStart(names: string[]): string {
  const iconMap: Record<string, string> = {
    read_file: '📖',
    write_file: '📝',
    apply_diff: '✏️',
    patch_file: '🩹',
    find_symbol: '🔎',
    search_files: '🔍',
    list_dir: '📂',
    glob_files: '🗂️',
    exec_command: '⚡',
    web_fetch: '🌐',
    git_status: '📊',
    git_diff: '📊',
    git_log: '📜',
    git_commit: '💾',
    git_branch: '🌿',
    git_checkout: '🔀',
    move_file: '📦',
    delete_file: '🗑️',
    create_directory: '📁',
  };

  const toolTags = names.map((n) => {
    const icon = iconMap[n] ?? '⚙️';
    return icon + ' ' + chalk.cyan(n);
  });

  const lines: string[] = [];
  lines.push(chalk.dim('  ┌─ ') + chalk.bold.cyan('⚡ 并发执行') + chalk.dim(` ${names.length} 个工具`));
  lines.push(chalk.dim('  │  ') + toolTags.join(chalk.dim('  ')));
  return lines.join('\n');
}

/**
 * 格式化批量并发工具组的结果 — 每个工具一行简洁汇总
 *
 * 示例输出：
 *   │  ✓ search_files (1.2s)  ✓ read_file (0.3s)  ✓ list_dir (0.1s)
 *   └─ 全部完成 (1.2s 并发)
 */
export function formatBatchToolEnd(
  results: Array<{ name: string; result: { success: boolean; content: string }; durationMs: number }>,
): string {
  const lines: string[] = [];
  const maxDuration = Math.max(...results.map((r) => r.durationMs));

  // 每个工具状态行
  const statusParts = results.map(({ name, result, durationMs }) => {
    const icon = result.success ? chalk.green('✓') : chalk.red('✗');
    return `${icon} ${chalk.dim(name)} ${chalk.dim(formatDuration(durationMs))}`;
  });

  lines.push(chalk.dim('  │  ') + statusParts.join(chalk.dim('   ')));

  // 摘要行：最慢工具耗时 = 实际等待时间
  const allSuccess = results.every((r) => r.result.success);
  const statusIcon = allSuccess ? chalk.green('✓') : chalk.yellow('⚠');
  const statusLabel = allSuccess ? chalk.green('全部完成') : chalk.yellow('部分完成');
  lines.push(
    chalk.dim('  └─ ') + statusIcon + ' ' + statusLabel +
    chalk.dim(` ${formatDuration(maxDuration)} 并发`),
  );

  return lines.join('\n');
}

/**
 * 格式化持续时间（毫秒 → 人类可读）
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `(${ms}ms)`;
  if (ms < 60_000) return `(${(ms / 1000).toFixed(1)}s)`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `(${mins}m${secs}s)`;
}

/**
 * 格式化 Token 使用量
 */
export function formatTokenUsage(usage: {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}): string {
  return chalk.dim(
    `  📊 Tokens: ${usage.prompt_tokens} prompt + ${usage.completion_tokens} completion = ${usage.total_tokens} total`,
  );
}

// ── UI 辅助 ──

/**
 * 绘制 AI 回答的标签头
 */
export function formatAssistantHeader(): string {
  return chalk.bold.magenta('  ✦ ') + chalk.bold('Assistant');
}

/**
 * 绘制回合结束的分隔线 + token 用量
 */
export function formatTurnFooter(tokenStr: string, costStr: string, callCount: number): string {
  const callLabel = callCount > 1 ? ` · ${callCount} calls` : '';
  const info = chalk.dim(`  ${tokenStr} tokens · ${costStr}${callLabel}`);
  return info;
}

/**
 * 绘制欢迎页面
 */
export function formatWelcomeBanner(opts: {
  provider: string;
  model: string;
  workingDir: string;
  toolCount: number;
  mcpServerCount: number;
  hasMemory: boolean;
  indexedFiles?: number;
  indexedSymbols?: number;
}): string {
  const lines: string[] = [];

  // 标题框（内宽 45，pad=7 实测对齐）
  lines.push('');
  lines.push(chalk.bold.cyan('  ╭─────────────────────────────────────────────╮'));
  lines.push(chalk.bold.cyan('  │') + chalk.bold('  ✦ MyAgent') + chalk.dim(' — AI Coding Assistant') + ' '.repeat(7) + chalk.bold.cyan('│'));
  lines.push(chalk.bold.cyan('  ╰─────────────────────────────────────────────╯'));
  lines.push('');

  // 状态面板
  lines.push(chalk.dim('  ┌─ 环境 ─────────────────────────────────'));

  // Provider & Model
  lines.push(chalk.dim('  │ ') + chalk.dim('Model:     ') + chalk.bold.white(opts.model));
  lines.push(chalk.dim('  │ ') + chalk.dim('Provider:  ') + chalk.white(opts.provider));

  // 工具
  const mcpLabel = opts.mcpServerCount > 0 ? chalk.dim(` + ${opts.mcpServerCount} MCP`) : '';
  lines.push(chalk.dim('  │ ') + chalk.dim('Tools:     ') + chalk.white(`${opts.toolCount} 个`) + mcpLabel);

  // 索引
  if (opts.indexedFiles && opts.indexedFiles > 0) {
    lines.push(chalk.dim('  │ ') + chalk.dim('Index:     ') + chalk.white(`${opts.indexedFiles} 文件, ${opts.indexedSymbols ?? 0} 符号`));
  }

  // 记忆
  if (opts.hasMemory) {
    lines.push(chalk.dim('  │ ') + chalk.dim('Memory:    ') + chalk.green('已加载'));
  }

  // 工作目录
  const cwd = opts.workingDir.replace(process.env.HOME ?? '', '~');
  lines.push(chalk.dim('  │ ') + chalk.dim('Directory: ') + chalk.white(cwd));

  lines.push(chalk.dim('  └──────────────────────────────────────────'));
  lines.push('');
  lines.push(chalk.dim('  输入问题开始对话，') + chalk.cyan('/help') + chalk.dim(' 查看命令，') + chalk.cyan('Ctrl+C') + chalk.dim(' 中断请求'));
  lines.push('');

  return lines.join('\n');
}

/**
 * 工具执行实时进度追踪器
 *
 * 支持两种模式：
 * 1. 单工具模式（start）：显示 "⏱ toolName 执行中... (1.2s)"
 * 2. 批量并发模式（startBatch）：显示 "⏱ N 个工具并发执行中... (1.2s)"
 *
 * 完成时清除计时行并返回最终耗时。
 */
/**
 * 进度条宽度（字符数），根据终端宽度自适应
 */
function getProgressBarWidth(): number {
  const cols = process.stdout.columns ?? 80;
  return Math.min(Math.max(cols - 50, 10), 30);
}

/**
 * 渲染文本进度条
 * @param progress 进度百分比 (0-1)，null 表示不确定进度（动画效果）
 * @param width 进度条字符宽度
 */
function renderProgressBar(progress: number | null, width: number, tick: number): string {
  if (progress === null) {
    // 不确定进度 → 来回弹跳的动画
    const pos = Math.floor((tick % (width * 2)) > width
      ? width * 2 - (tick % (width * 2))
      : tick % (width * 2));
    const safePos = Math.min(pos, width - 1);
    return '░'.repeat(safePos) + '█' + '░'.repeat(width - safePos - 1);
  }
  // 确定进度
  const filled = Math.round(progress * width);
  const empty = width - filled;
  return '█'.repeat(filled) + '░'.repeat(empty);
}

export class ToolProgressTracker {
  private startTime = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private label = '';           // 显示的标签文字（单工具名 or "N 个工具"）
  private isTTY = process.stdout.isTTY ?? false;
  private lastLineLen = 0;
  private tick = 0;             // 动画帧计数器
  private estimatedMs: number | null = null; // 预估耗时（毫秒）

  /** 开始追踪单个工具的执行 */
  start(toolName: string, estimatedMs?: number): void {
    this.label = toolName;
    this.estimatedMs = estimatedMs ?? null;
    this._start();
  }

  /**
   * 开始追踪批量并发工具的执行
   * @param names 并发工具名称列表
   */
  startBatch(names: string[]): void {
    this.label = `${names.length} 个工具并发`;
    this.estimatedMs = null;
    this._start();
  }

  /** 停止追踪，清除计时行，返回耗时毫秒 */
  stop(): number {
    const elapsed = Date.now() - this.startTime;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.isTTY && this.lastLineLen > 0) {
      // 清除最后一行的计时文本（回到行首，清除至行尾）
      process.stdout.write('\r' + ' '.repeat(this.lastLineLen) + '\r');
      this.lastLineLen = 0;
    }

    return elapsed;
  }

  /** 内部：启动计时器 */
  private _start(): void {
    this.startTime = Date.now();
    this.lastLineLen = 0;
    this.tick = 0;

    if (!this.isTTY) return; // 非 TTY 环境跳过实时更新

    // 立即显示初始状态
    this.render();

    // 每 200ms 刷新一次（更流畅的动画）
    this.timer = setInterval(() => {
      this.tick++;
      this.render();
    }, 200);
  }

  /** 内部：渲染/刷新计时行（带进度条） */
  private render(): void {
    const elapsed = Date.now() - this.startTime;
    const timeStr = formatDuration(elapsed);
    const barWidth = getProgressBarWidth();

    // 计算进度：有预估时间则显示百分比，否则显示弹跳动画
    let progress: number | null = null;
    let percentText = '';
    if (this.estimatedMs !== null && this.estimatedMs > 0) {
      progress = Math.min(elapsed / this.estimatedMs, 0.99); // 最高 99%，完成时直接 stop
      percentText = ` ${Math.round(progress * 100)}%`;
    }

    const bar = renderProgressBar(progress, barWidth, this.tick);
    const visibleText = `  ⏱  ${this.label} ${bar}${percentText} ${timeStr}`;
    const line = chalk.dim(visibleText);

    // 回到行首，覆盖旧内容
    if (this.lastLineLen > 0) {
      process.stdout.write('\r' + ' '.repeat(this.lastLineLen) + '\r');
    }
    process.stdout.write(line);
    this.lastLineLen = visibleText.length;
  }
}
