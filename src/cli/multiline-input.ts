/**
 * 多行输入处理器
 *
 * 支持三引号（"""）触发多行输入模式，用于输入多行 prompt 或粘贴代码。
 */

export interface MultilineInputOptions {
  /** 多行模式提示符（默认 "... "） */
  continuationPrompt?: string;
  /** 三引号触发标记（默认 '"""'） */
  delimiter?: string;
}

export class MultilineInput {
  private buffer: string[] = [];
  private _isActive = false;
  private delimiter: string;
  readonly continuationPrompt: string;

  constructor(options?: MultilineInputOptions) {
    this.delimiter = options?.delimiter ?? '"""';
    this.continuationPrompt = options?.continuationPrompt ?? '... ';
  }

  /**
   * 检查输入是否开始多行模式
   * 以 delimiter 开头时触发（delimiter 后面可以有内容作为首行）
   */
  isMultilineStart(line: string): boolean {
    return line.trimStart().startsWith(this.delimiter) && !this._isActive;
  }

  /**
   * 检查输入是否结束多行模式
   * 单独的 delimiter 或以 delimiter 结尾
   */
  isMultilineEnd(line: string): boolean {
    const trimmed = line.trimEnd();
    return trimmed === this.delimiter || trimmed.endsWith(this.delimiter);
  }

  /**
   * 开始多行模式，处理首行
   * @param line - 包含开头 delimiter 的首行
   */
  start(line: string): void {
    this._isActive = true;
    this.buffer = [];

    // 提取 delimiter 后面的内容（如果有）
    const trimmedStart = line.trimStart();
    const afterDelimiter = trimmedStart.slice(this.delimiter.length);
    if (afterDelimiter.trim()) {
      this.buffer.push(afterDelimiter);
    }
  }

  /**
   * 追加一行到缓冲区
   * @returns true 如果多行模式结束
   */
  appendLine(line: string): boolean {
    if (!this._isActive) return false;

    if (this.isMultilineEnd(line)) {
      // 提取 delimiter 前的内容
      const trimmed = line.trimEnd();
      const beforeDelimiter = trimmed.slice(0, trimmed.length - this.delimiter.length);
      if (beforeDelimiter.trim()) {
        this.buffer.push(beforeDelimiter);
      }
      this._isActive = false;
      return true; // 结束
    }

    this.buffer.push(line);
    return false; // 继续
  }

  /** 获取完整输入内容（合并所有行） */
  getContent(): string {
    return this.buffer.join('\n');
  }

  /** 重置状态 */
  reset(): void {
    this.buffer = [];
    this._isActive = false;
  }

  /** 当前是否处于多行模式 */
  get isActive(): boolean {
    return this._isActive;
  }
}
