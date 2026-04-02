/**
 * 命名对话管理器
 *
 * 支持多个命名对话的保存、加载、切换和上下文注入。
 * 存储在 ~/.my-agent/conversations/{name}.json
 */

import { readFile, writeFile, readdir, unlink, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { Message } from './types.js';
import { getTextContent } from './types.js';

/** 对话数据 */
export interface ConversationData {
  /** 对话名称 */
  name: string;
  /** 创建时间 */
  createdAt: string;
  /** 最后更新时间 */
  updatedAt: string;
  /** 工作目录 */
  workingDir: string;
  /** 使用的模型 */
  model: string;
  /** 消息数量 */
  messageCount: number;
  /** System Prompt（保存时快照） */
  systemPrompt: string;
  /** 完整消息历史 */
  messages: Message[];
}

/** 对话摘要 */
export interface ConversationSummary {
  /** 对话名称 */
  name: string;
  /** 最后更新时间 */
  updatedAt: string;
  /** 消息数量 */
  messageCount: number;
  /** 使用的模型 */
  model: string;
  /** 第一条用户消息的前 50 个字符作为预览 */
  preview: string;
}

/** 搜索匹配项 */
export interface SearchMatch {
  /** 匹配的消息索引 */
  messageIndex: number;
  /** 消息角色 */
  role: string;
  /** 匹配上下文片段 */
  snippet: string;
}

/** 对话搜索结果 */
export interface ConversationSearchResult {
  /** 对话名称 */
  conversationName: string;
  /** 最后更新时间 */
  updatedAt: string;
  /** 匹配的消息列表 */
  matches: SearchMatch[];
  /** 总匹配数 */
  totalMatches: number;
}

/** 名称合法字符正则：字母、数字、连字符、下划线 */
const VALID_NAME_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * 命名对话管理器
 */
export class ConversationManager {
  private conversationsDir: string;

  constructor(configDir?: string) {
    const baseDir = configDir ?? path.join(os.homedir(), '.my-agent');
    this.conversationsDir = path.join(baseDir, 'conversations');
  }

  /**
   * 校验对话名称是否合法
   */
  static isValidName(name: string): boolean {
    return VALID_NAME_REGEX.test(name) && name.length > 0 && name.length <= 64;
  }

  /**
   * 保存对话
   */
  async save(name: string, data: ConversationData): Promise<void> {
    if (!ConversationManager.isValidName(name)) {
      throw new Error(`对话名称不合法: "${name}"（只允许字母、数字、连字符、下划线，最长 64 字符）`);
    }

    await mkdir(this.conversationsDir, { recursive: true });
    const filePath = this._getFilePath(name);
    await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  /**
   * 加载对话
   */
  async load(name: string): Promise<ConversationData | null> {
    const filePath = this._getFilePath(name);
    try {
      const content = await readFile(filePath, 'utf-8');
      return JSON.parse(content) as ConversationData;
    } catch {
      return null;
    }
  }

  /**
   * 列出所有保存的对话（按最后更新时间倒序）
   */
  async list(): Promise<ConversationSummary[]> {
    if (!existsSync(this.conversationsDir)) {
      return [];
    }

    const files = await readdir(this.conversationsDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const summaries: ConversationSummary[] = [];

    for (const file of jsonFiles) {
      try {
        const content = await readFile(path.join(this.conversationsDir, file), 'utf-8');
        const data = JSON.parse(content) as ConversationData;

        // 提取预览
        const firstUserMsg = data.messages.find((m) => m.role === 'user');
        const textContent = firstUserMsg ? getTextContent(firstUserMsg.content) : '';
        const preview = textContent
          ? textContent.substring(0, 50) + (textContent.length > 50 ? '...' : '')
          : '(空对话)';

        summaries.push({
          name: data.name,
          updatedAt: data.updatedAt,
          messageCount: data.messageCount,
          model: data.model,
          preview,
        });
      } catch {
        // 跳过格式错误的文件
      }
    }

    // 按更新时间倒序
    summaries.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    return summaries;
  }

  /**
   * 全文搜索所有对话（支持多关键词 AND 匹配）
   *
   * @param query 搜索关键词（空格分隔的多个词为 AND 关系）
   * @returns 匹配结果列表，按相关度排序
   */
  async search(query: string): Promise<ConversationSearchResult[]> {
    if (!query.trim()) return [];

    const keywords = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (keywords.length === 0) return [];

    if (!existsSync(this.conversationsDir)) return [];

    const files = await readdir(this.conversationsDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    const results: ConversationSearchResult[] = [];

    for (const file of jsonFiles) {
      try {
        const content = await readFile(path.join(this.conversationsDir, file), 'utf-8');
        const data = JSON.parse(content) as ConversationData;
        const matches = this.searchInConversation(data, keywords);
        if (matches.length > 0) {
          results.push({
            conversationName: data.name,
            updatedAt: data.updatedAt,
            matches,
            totalMatches: matches.length,
          });
        }
      } catch {
        // 跳过格式错误的文件
      }
    }

    // 按匹配数量降序
    results.sort((a, b) => b.totalMatches - a.totalMatches);
    return results;
  }

  /**
   * 在单个对话中搜索匹配的消息
   */
  private searchInConversation(data: ConversationData, keywords: string[]): SearchMatch[] {
    const matches: SearchMatch[] = [];

    for (let i = 0; i < data.messages.length; i++) {
      const msg = data.messages[i];
      const text = getTextContent(msg.content).toLowerCase();

      // 所有关键词都必须匹配
      if (keywords.every((kw) => text.includes(kw))) {
        const rawContent = getTextContent(msg.content);
        // 提取匹配位置周围的上下文片段
        const snippet = this.extractSnippet(rawContent, keywords[0], 100);
        matches.push({
          messageIndex: i,
          role: msg.role,
          snippet,
        });
      }
    }

    return matches;
  }

  /**
   * 提取关键词周围的上下文片段
   */
  private extractSnippet(text: string, keyword: string, contextLen: number): string {
    const lowerText = text.toLowerCase();
    const idx = lowerText.indexOf(keyword.toLowerCase());
    if (idx === -1) return text.slice(0, contextLen);

    const start = Math.max(0, idx - contextLen / 2);
    const end = Math.min(text.length, idx + keyword.length + contextLen / 2);
    let snippet = text.slice(start, end);
    if (start > 0) snippet = '...' + snippet;
    if (end < text.length) snippet = snippet + '...';
    return snippet;
  }

  /**
   * 删除对话
   */
  async remove(name: string): Promise<boolean> {
    const filePath = this._getFilePath(name);
    try {
      await unlink(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 检查对话是否存在
   */
  async exists(name: string): Promise<boolean> {
    return existsSync(this._getFilePath(name));
  }

  /**
   * 从对话中提取上下文用于注入
   *
   * @param name - 源对话名称
   * @param mode - 注入模式：'recent' 取最近消息，'summary' 需要外部 Compactor
   * @param count - recent 模式下取最后几条消息（默认 10）
   * @returns 格式化的上下文字符串，不存在时返回 null
   */
  async extractContext(
    name: string,
    mode: 'recent' | 'summary' = 'recent',
    count: number = 10,
  ): Promise<string | null> {
    const data = await this.load(name);
    if (!data || data.messages.length === 0) {
      return null;
    }

    if (mode === 'recent') {
      return this._formatRecentContext(name, data.messages, count);
    }

    // summary 模式返回所有消息的文本摘要（供外部 Compactor 处理）
    return this._formatRecentContext(name, data.messages, data.messages.length);
  }

  /**
   * 格式化最近消息为注入文本
   */
  private _formatRecentContext(name: string, messages: Message[], count: number): string {
    const recent = messages.slice(-count);
    const parts: string[] = [];

    for (const msg of recent) {
      if (msg.role === 'user') {
        parts.push(`用户: ${msg.content ?? ''}`);
      } else if (msg.role === 'assistant') {
        if (msg.tool_calls && msg.tool_calls.length > 0) {
          const toolNames = msg.tool_calls.map((tc) => tc.function.name).join(', ');
          parts.push(`助手: [调用工具: ${toolNames}]${msg.content ? ' ' + msg.content : ''}`);
        } else {
          parts.push(`助手: ${msg.content ?? ''}`);
        }
      } else if (msg.role === 'tool') {
        const content = msg.content ?? '';
        const truncated = content.length > 200 ? content.slice(0, 200) + '...' : content;
        parts.push(`工具结果 (${msg.name ?? 'unknown'}): ${truncated}`);
      }
    }

    return `[跨对话上下文引用: ${name}]\n\n以下是对话「${name}」中的相关上下文，供你参考：\n\n${parts.join('\n')}`;
  }

  /** 获取对话文件路径 */
  private _getFilePath(name: string): string {
    return path.join(this.conversationsDir, `${name}.json`);
  }
}
