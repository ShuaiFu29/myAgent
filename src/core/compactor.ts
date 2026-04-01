import type { LLMProvider, Message } from './types.js';
import { getTextContent } from './types.js';
import { estimateTokensForText } from './context-manager.js';

/**
 * 上下文压缩结果
 */
export interface CompactResult {
  /** 生成的摘要消息（作为新的对话起点） */
  summaryMessage: Message;
  /** 保留的最近消息 */
  keptMessages: Message[];
  /** 被压缩的消息数 */
  removedCount: number;
  /** 压缩前的估算 token 数 */
  beforeTokens: number;
  /** 压缩后的估算 token 数 */
  afterTokens: number;
}

/**
 * 上下文压缩器配置
 */
export interface CompactorOptions {
  /** LLM Provider 实例（用于生成摘要） */
  provider: LLMProvider;
  /** 压缩时使用的模型 */
  model: string;
  /** 最大保留的最近消息数（不参与压缩） */
  keepRecentCount?: number;
}

/**
 * 上下文压缩器
 *
 * 用于在对话变长时，将早期的对话历史压缩为摘要，
 * 从而减少 token 消耗同时保留核心上下文。
 */
export class Compactor {
  private provider: LLMProvider;
  private model: string;
  private keepRecentCount: number;

  constructor(options: CompactorOptions) {
    this.provider = options.provider;
    this.model = options.model;
    this.keepRecentCount = options.keepRecentCount ?? 4;
  }

  /**
   * 压缩对话历史
   *
   * 流程：
   * 1. 将 keepRecentCount 之前的所有消息提取出来
   * 2. 构建压缩 Prompt，调用 LLM 生成摘要
   * 3. 返回压缩结果
   *
   * @param messages 完整的消息历史
   * @param systemPrompt 系统提示词
   * @returns 压缩结果，如果消息过少则返回 null
   */
  async compact(
    messages: Message[],
    systemPrompt: string
  ): Promise<CompactResult | null> {
    // 检查消息数是否足够压缩
    if (messages.length <= this.keepRecentCount) {
      return null;
    }

    // 分离要压缩的消息和要保留的消息
    const splitIndex = messages.length - this.keepRecentCount;
    const messagesToCompress = messages.slice(0, splitIndex);
    const keptMessages = messages.slice(splitIndex);

    // 计算压缩前的 token 数
    const beforeTokens = estimateTokensForText(
      systemPrompt + '\n' + messages.map((m) => getTextContent(m.content)).join('\n')
    );

    // 构建压缩 Prompt
    const compactPrompt = this.buildCompactPrompt(messagesToCompress);

    try {
      // 调用 LLM 生成摘要
      const summary = await this.generateSummary(compactPrompt);

      // 创建摘要消息
      const summaryMessage: Message = {
        role: 'user',
        content: `[对话历史摘要]\n\n${summary}`,
      };

      // 计算压缩后的 token 数
      const afterTokens = estimateTokensForText(
        systemPrompt +
          '\n' +
          getTextContent(summaryMessage.content) +
          '\n' +
          keptMessages.map((m) => getTextContent(m.content)).join('\n')
      );

      return {
        summaryMessage,
        keptMessages,
        removedCount: messagesToCompress.length,
        beforeTokens,
        afterTokens,
      };
    } catch (error) {
      throw new Error(
        `上下文压缩失败: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * 构建压缩 Prompt
   */
  private buildCompactPrompt(messages: Message[]): string {
    const conversationText = messages
      .map((msg) => {
        const role = msg.role === 'user' ? '用户' : '助手';
        return `${role}:\n${getTextContent(msg.content)}`;
      })
      .join('\n\n---\n\n');

    return `请将以下对话历史总结为简洁摘要，保留关键信息：
- 文件操作记录（创建、修改、删除了哪些文件）
- 代码变更内容（重要的代码修改）
- 用户的核心需求（用户想要实现什么）
- 重要决策（为什么选择某个方案）
- 已解决的问题（已经完成的任务）

摘要应该简洁但完整，让 AI 能够理解之前的工作进度。

对话历史：
---
${conversationText}
---

请生成摘要（直接输出摘要内容，不需要前缀）：`;
  }

  /**
   * 调用 LLM 生成摘要
   */
  private async generateSummary(prompt: string): Promise<string> {
    const messages: Message[] = [
      {
        role: 'system',
        content: '你是一个专业的对话历史总结助手。',
      },
      {
        role: 'user',
        content: prompt,
      },
    ];

    let summary = '';

    // 使用流式调用获取摘要
    for await (const chunk of this.provider.chatStream({
      model: this.model,
      messages,
      temperature: 0.3, // 降低温度以获得更稳定的摘要
    })) {
      if (chunk.textDelta) {
        summary += chunk.textDelta;
      }
    }

    return summary.trim();
  }
}
