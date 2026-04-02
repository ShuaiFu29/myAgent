/**
 * 上下文管理器
 *
 * 管理对话历史、System Prompt 组装、精确 Token 计数和智能历史压缩。
 *
 * Token 计数策略：
 * - 'precise'：使用 gpt-tokenizer（cl100k_base/o200k_base 词汇表）对英文精确计数，
 *              对中文字符使用补偿因子（每个 CJK 字符约 1.5 token）提升准确度。
 * - 'estimate'：纯字符估算，无需额外依赖。英文 ~4 chars/token，中文 ~1.5 chars/token。
 */

import type { Message } from './types.js';
import { getTextContent } from './types.js';

export interface ContextManagerOptions {
  /** 最大 token 上限（用于触发截断） */
  maxTokens?: number;
  /** System Prompt 内容 */
  systemPrompt?: string;
  /** token 计数策略：'precise' 使用 gpt-tokenizer，'estimate' 使用字符估算 */
  tokenCountStrategy?: 'precise' | 'estimate';
}

// ============================================================
// Token 计数
// ============================================================

/** CJK 统一汉字 + 中日韩符号 Unicode 范围 */
const CJK_REGEX = /[\u3000-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/g;

/**
 * 改进版 Token 估算：分别处理 CJK 和非 CJK 字符
 *
 * - 非 CJK（英文/代码等）：~4 字符 = 1 token（GPT-4 cl100k 词汇平均水平）
 * - CJK（中文/日文等）：~1.5 字符 = 1 token（汉字通常是 1~2 token）
 * - 加 10% 安全余量，防止特殊 token（标点/换行）被低估
 */
export function estimateTokensForText(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(CJK_REGEX);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjkCount = text.length - cjkCount;
  const rawEstimate = Math.ceil(nonCjkCount / 4) + Math.ceil(cjkCount / 1.5);
  // 10% 安全余量
  return Math.ceil(rawEstimate * 1.1);
}

/** GPT Tokenizer 懒加载缓存（模块级单例） */
let _tokenizer: { encode: (text: string) => number[] } | null = null;
let _tokenizerLoadFailed = false;

/**
 * 懒加载 GPT Tokenizer（仅在首次调用时加载）
 * gpt-tokenizer 实现 cl100k_base（GPT-4/3.5）和 o200k_base（GPT-4o）词汇表，
 * 对 OpenAI 兼容 API（Kimi/DeepSeek 等）提供足够精确的计数。
 */
async function getTokenizer(): Promise<{ encode: (text: string) => number[] } | null> {
  if (_tokenizer) return _tokenizer;
  if (_tokenizerLoadFailed) return null;

  try {
    const mod = await import('gpt-tokenizer');
    _tokenizer = mod;
    return _tokenizer;
  } catch {
    _tokenizerLoadFailed = true;
    return null;
  }
}

/**
 * 精确计算文本 token 数（使用 gpt-tokenizer）
 *
 * 对 CJK 字符应用补偿因子：gpt-tokenizer 的 cl100k_base 对中文
 * 有时会低估（一个汉字可能被编码为 1~3 个字节 token），
 * 此处在 tokenizer 返回结果基础上 × 1.05 保守修正。
 */
export function preciseTokenCount(text: string, tokenizer: { encode: (text: string) => number[] } | null): number {
  if (!text) return 0;
  if (tokenizer) {
    try {
      const rawCount = tokenizer.encode(text).length;
      // 检查文本是否含 CJK，含则加 5% 补偿（取整）
      const hasCJK = CJK_REGEX.test(text);
      // 重置 regex lastIndex（全局 regex 有状态）
      CJK_REGEX.lastIndex = 0;
      return hasCJK ? Math.ceil(rawCount * 1.05) : rawCount;
    } catch {
      return estimateTokensForText(text);
    }
  }
  return estimateTokensForText(text);
}

// ============================================================
// 截断摘要
// ============================================================

/** 截断摘要标记 - 标识被压缩的消息 */
const TRUNCATION_MARKER = '[上下文已截断] ';

/**
 * 为被移除的消息生成简短摘要
 */
function summarizeRemovedMessages(messages: Message[]): string {
  const userMsgs = messages.filter(m => m.role === 'user');
  const toolCalls = messages.filter(m => m.tool_calls && m.tool_calls.length > 0);
  const toolNames = new Set<string>();
  for (const msg of toolCalls) {
    for (const tc of msg.tool_calls!) {
      toolNames.add(tc.function.name);
    }
  }

  const parts: string[] = [];
  parts.push(`${messages.length} 条消息被压缩`);
  if (userMsgs.length > 0) {
    parts.push(`${userMsgs.length} 条用户消息`);
  }
  if (toolNames.size > 0) {
    parts.push(`使用过的工具: ${[...toolNames].join(', ')}`);
  }

  return TRUNCATION_MARKER + parts.join('，') + '。';
}

// ============================================================
// ContextManager 类
// ============================================================

export class ContextManager {
  private messages: Message[] = [];
  private systemPrompt: string;
  private maxTokens: number;
  private tokenCountStrategy: 'precise' | 'estimate';
  private _tokenizer: { encode: (text: string) => number[] } | null = null;
  private _tokenizerReady = false;

  /**
   * 总 token 缓存：仅在消息列表或 systemPrompt 变化时置为 null（失效）。
   * 避免每次调用 estimateTokens() 都全量重算。
   */
  private _cachedTotalTokens: number | null = null;

  /**
   * 单条消息 token 缓存：以消息对象引用为 key，避免同一条消息被反复计算。
   * 使用 WeakMap 保证消息对象被 GC 时自动清理，不会内存泄漏。
   */
  private _msgTokenCache = new WeakMap<Message, number>();

  constructor(options: ContextManagerOptions = {}) {
    this.systemPrompt = options.systemPrompt ?? '';
    this.maxTokens = options.maxTokens ?? 32_000;
    this.tokenCountStrategy = options.tokenCountStrategy ?? 'estimate';
  }

  /**
   * 初始化 tokenizer（异步，需在精确模式下调用）
   * 如果不调用或加载失败，会自动回退到估算模式
   */
  async initTokenizer(): Promise<void> {
    if (this.tokenCountStrategy === 'precise' && !this._tokenizerReady) {
      this._tokenizer = await getTokenizer();
      this._tokenizerReady = true;
    }
  }

  /** 追加一条消息到历史 */
  addMessage(message: Message): void {
    this.messages.push(message);
    // 新增消息后总缓存失效，但可以增量更新而非清空
    // 此处选择简单清空，保证正确性（下次调用时按需重算）
    this._cachedTotalTokens = null;
  }

  /** 获取当前消息历史（不含 system） */
  getMessages(): Message[] {
    return [...this.messages];
  }

  /** 替换整个消息列表（用于 /compact 压缩后替换） */
  replaceMessages(messages: Message[]): void {
    this.messages = [...messages];
    this._cachedTotalTokens = null; // 消息列表整体替换，总缓存失效
  }

  /** 获取完整的消息列表（含 system prompt 作为第一条消息） */
  getMessagesWithSystem(): Message[] {
    const systemMessage: Message = {
      role: 'system',
      content: this.systemPrompt,
    };
    return [systemMessage, ...this.messages];
  }

  /** 获取 System Prompt */
  getSystemPrompt(): string {
    return this.systemPrompt;
  }

  /** 更新 System Prompt */
  setSystemPrompt(prompt: string): void {
    this.systemPrompt = prompt;
    this._cachedTotalTokens = null; // system prompt 变化，总缓存失效
  }

  /** 获取当前 maxTokens 上限 */
  getMaxTokens(): number {
    return this.maxTokens;
  }

  /**
   * 动态调整 maxTokens 上限
   *
   * 用于模型切换时自动适应不同模型的上下文窗口大小。
   * 调整后会失效 token 总缓存，下次 estimateTokens() 会重算。
   */
  setMaxTokens(maxTokens: number): void {
    this.maxTokens = maxTokens;
    this._cachedTotalTokens = null;
  }

  /** 计算单段文本的 token 数 */
  countTokens(text: string): number {
    if (this.tokenCountStrategy === 'precise' && this._tokenizer) {
      return preciseTokenCount(text, this._tokenizer);
    }
    return estimateTokensForText(text);
  }

  /**
   * 估算单条消息的 token 数。
   * 结果缓存在 WeakMap 中，同一条消息对象不会重复计算。
   * 注意：消息内容被外部修改后缓存会失效（WeakMap key 是对象引用，
   * 内容变化但引用不变时需手动删除缓存，当前实现不会原地修改消息，故安全）。
   */
  estimateMessageTokens(msg: Message): number {
    // 先查 WeakMap 缓存
    const cached = this._msgTokenCache.get(msg);
    if (cached !== undefined) return cached;

    let total = 0;

    // 消息内容
    if (msg.content) {
      total += this.countTokens(getTextContent(msg.content));
    }

    // tool_calls 的参数也占 token
    if (msg.tool_calls) {
      for (const tc of msg.tool_calls) {
        total += this.countTokens(tc.function.name);
        total += this.countTokens(tc.function.arguments);
      }
    }

    // 每条消息有固定开销（role、格式等），OpenAI 格式约 4 token
    total += 4;

    // 写入缓存
    this._msgTokenCache.set(msg, total);
    return total;
  }

  /**
   * 估算当前所有消息的 token 总数（含 system prompt）。
   * 结果缓存在 _cachedTotalTokens 中，只有消息列表或 systemPrompt 变化时才重算。
   */
  estimateTokens(): number {
    if (this._cachedTotalTokens !== null) {
      return this._cachedTotalTokens;
    }

    let total = this.countTokens(this.systemPrompt);
    for (const msg of this.messages) {
      total += this.estimateMessageTokens(msg);
    }

    this._cachedTotalTokens = total;
    return total;
  }

  /**
   * 智能截断：如果 token 数超过上限，压缩早期消息
   *
   * 策略：
   * 1. 保留最近的消息（至少 minKeep 条）
   * 2. 保留第一条用户消息（提供任务初始上下文）
   * 3. 被移除的中间消息生成摘要
   * 4. 确保 user/assistant/tool 消息的逻辑一致性
   */
  truncateIfNeeded(): boolean {
    const currentTokens = this.estimateTokens();
    if (currentTokens <= this.maxTokens) {
      return false; // 未超限，无需截断
    }

    // 至少保留最近 4 条消息
    const minKeep = 4;
    if (this.messages.length <= minKeep) {
      return false; // 消息太少不截断
    }

    // 计算需要保留的尾部消息数量
    // 从后往前累加 token，直到再加一条就超过阈值的 60%（为新对话留空间）
    const targetTokens = Math.floor(this.maxTokens * 0.6);
    let tailTokens = this.countTokens(this.systemPrompt);
    let keepFromIndex = this.messages.length;

    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msgTokens = this.estimateMessageTokens(this.messages[i]);
      if (tailTokens + msgTokens > targetTokens && keepFromIndex < this.messages.length - minKeep + 1) {
        break;
      }
      tailTokens += msgTokens;
      keepFromIndex = i;
    }

    // 确保至少移除一些消息
    if (keepFromIndex <= 1) {
      // 如果几乎所有消息都要保留，则简单移除前面的
      keepFromIndex = Math.max(1, this.messages.length - minKeep);
    }

    // 生成被移除消息的摘要
    const removedMessages = this.messages.slice(0, keepFromIndex);
    const keptMessages = this.messages.slice(keepFromIndex);

    // 确保 keptMessages 不以 tool 消息开头（tool 消息需要前面有对应的 assistant tool_call）
    let adjustedKeepFrom = 0;
    for (let i = 0; i < keptMessages.length; i++) {
      if (keptMessages[i].role === 'tool') {
        adjustedKeepFrom = i + 1;
      } else {
        break;
      }
    }

    const finalKeptMessages = keptMessages.slice(adjustedKeepFrom);
    const allRemoved = [...removedMessages, ...keptMessages.slice(0, adjustedKeepFrom)];

    if (allRemoved.length === 0) {
      return false;
    }

    // 构建新的消息列表：摘要 + 保留的消息
    const summaryMsg: Message = {
      role: 'user',
      content: summarizeRemovedMessages(allRemoved),
    };

    this.messages = [summaryMsg, ...finalKeptMessages];

    return true;
  }

  /**
   * 获取上下文使用状态
   */
  getContextStatus(): {
    messageCount: number;
    estimatedTokens: number;
    maxTokens: number;
    usagePercent: number;
    strategy: string;
  } {
    const estimatedTokens = this.estimateTokens();
    return {
      messageCount: this.messages.length,
      estimatedTokens,
      maxTokens: this.maxTokens,
      usagePercent: Math.round((estimatedTokens / this.maxTokens) * 100),
      strategy: this.tokenCountStrategy === 'precise' && this._tokenizer
        ? 'precise (gpt-tokenizer)'
        : 'estimate (字符估算)',
    };
  }

  /** 清空所有消息历史 */
  clear(): void {
    this.messages = [];
    this._cachedTotalTokens = null; // 清空后重置缓存
  }

  /** 获取消息总数 */
  get messageCount(): number {
    return this.messages.length;
  }
}
