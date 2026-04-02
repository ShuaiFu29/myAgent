/**
 * 语义分片器 — 上下文智能分片
 *
 * 在压缩对话历史前，将消息按语义主题分组，提取关键实体（文件路径、函数名、决策），
 * 确保压缩时不丢失重要上下文信息。
 *
 * 工作原理：
 * 1. 将连续的消息按"任务边界"分组（检测用户新需求、主题切换）
 * 2. 从每组中提取关键实体（文件路径、代码符号、技术决策）
 * 3. 为 Compactor 提供带有实体标注的分片，使 LLM 摘要更精准
 */

import type { Message } from './types.js';
import { getTextContent } from './types.js';

/** 语义分片 */
export interface SemanticChunk {
  /** 分片中的消息 */
  messages: Message[];
  /** 推断的主题标签 */
  topic: string;
  /** 提取到的关键实体 */
  entities: ExtractedEntities;
  /** 消息数量 */
  messageCount: number;
  /** 估计的重要性评分 (0-1)，越高越重要 */
  importance: number;
}

/** 从对话中提取的关键实体 */
export interface ExtractedEntities {
  /** 文件路径 */
  filePaths: string[];
  /** 代码符号（函数名、类名、变量名） */
  codeSymbols: string[];
  /** 技术决策和关键结论 */
  decisions: string[];
  /** 错误和修复 */
  errors: string[];
}

/** 任务边界检测模式 */
const TOPIC_CHANGE_PATTERNS = [
  /^(好的|OK|接下来|然后|另外|下一个|现在|还有|再)/,
  /^(帮我|请|我想|我要|能不能|能否|你能)/,
  /^(修改|创建|删除|重构|优化|实现|添加|更新)/,
  /^\/\w+/, // 斜杠命令
];

/** 文件路径提取正则 */
const FILE_PATH_REGEX = /(?:^|\s|['"`(])((?:\.{0,2}\/)?(?:[\w.-]+\/)*[\w.-]+\.\w{1,10})(?:\s|['"`),:]|$)/g;

/** 代码符号提取正则（PascalCase 类名、camelCase 函数名、UPPER_SNAKE 常量） */
const CODE_SYMBOL_REGEX = /\b([A-Z][a-zA-Z0-9]+(?:Manager|Service|Controller|Provider|Handler|Factory|Registry|Config|Options|Result|Error|Type|Interface|Tracker|Checker))\b/g;
const FUNCTION_REGEX = /(?:function\s+|(?:const|let|var)\s+)([a-zA-Z_$][\w$]*)\s*(?:=\s*(?:async\s+)?(?:\([^)]*\)\s*=>|\([^)]*\)\s*\{)|(?:\([^)]*\)))/g;
const CONSTANT_REGEX = /\b([A-Z][A-Z0-9_]{2,})\b/g;

/** 决策/结论关键词 */
const DECISION_PATTERNS = [
  /(?:选择|决定|采用|使用|改为|换成|方案|策略|设计|架构)\s*[:：]?\s*(.{10,80})/,
  /(?:因为|所以|原因是|目的是|为了)\s*[:：]?\s*(.{10,80})/,
  /(?:问题|bug|错误|修复|解决|fix)\s*[:：]?\s*(.{10,80})/i,
];

/**
 * 语义分片器
 */
export class SemanticChunker {
  /**
   * 将消息列表按语义主题分片
   *
   * @param messages 消息列表（已排除 system 消息）
   * @returns 语义分片列表
   */
  chunk(messages: Message[]): SemanticChunk[] {
    if (messages.length === 0) return [];

    // 1. 按任务边界分组
    const groups = this.splitByTopicBoundary(messages);

    // 2. 为每组提取实体并计算重要性
    return groups.map((group) => {
      const entities = this.extractEntities(group);
      const topic = this.inferTopic(group);
      const importance = this.calculateImportance(group, entities);

      return {
        messages: group,
        topic,
        entities,
        messageCount: group.length,
        importance,
      };
    });
  }

  /**
   * 将分片格式化为增强的压缩提示（供 Compactor 使用）
   */
  formatForCompaction(chunks: SemanticChunk[]): string {
    const parts: string[] = [];

    for (const chunk of chunks) {
      const header = `## 主题: ${chunk.topic} (重要性: ${Math.round(chunk.importance * 100)}%)`;
      const entityLines: string[] = [];

      if (chunk.entities.filePaths.length > 0) {
        entityLines.push(`涉及文件: ${chunk.entities.filePaths.join(', ')}`);
      }
      if (chunk.entities.codeSymbols.length > 0) {
        entityLines.push(`代码符号: ${chunk.entities.codeSymbols.join(', ')}`);
      }
      if (chunk.entities.decisions.length > 0) {
        entityLines.push(`关键决策: ${chunk.entities.decisions.join('; ')}`);
      }
      if (chunk.entities.errors.length > 0) {
        entityLines.push(`错误/修复: ${chunk.entities.errors.join('; ')}`);
      }

      const conversationText = chunk.messages
        .map((msg) => {
          const role = msg.role === 'user' ? '用户' : msg.role === 'assistant' ? '助手' : '工具';
          const content = getTextContent(msg.content);
          // 截断过长的工具输出
          const truncated = content.length > 500 ? content.slice(0, 500) + '...' : content;
          return `${role}: ${truncated}`;
        })
        .join('\n');

      parts.push(
        header + '\n' +
        (entityLines.length > 0 ? entityLines.join('\n') + '\n' : '') +
        '---\n' + conversationText,
      );
    }

    return parts.join('\n\n');
  }

  /**
   * 按任务边界将消息分组
   */
  private splitByTopicBoundary(messages: Message[]): Message[][] {
    const groups: Message[][] = [];
    let currentGroup: Message[] = [];

    for (const msg of messages) {
      if (msg.role === 'user' && currentGroup.length > 0) {
        const content = getTextContent(msg.content);
        // 检测是否是新的任务开始
        if (this.isTopicChange(content) && currentGroup.length >= 2) {
          groups.push(currentGroup);
          currentGroup = [];
        }
      }
      currentGroup.push(msg);
    }

    if (currentGroup.length > 0) {
      groups.push(currentGroup);
    }

    return groups;
  }

  /**
   * 检测用户消息是否表示主题切换
   */
  private isTopicChange(content: string): boolean {
    const trimmed = content.trim();
    return TOPIC_CHANGE_PATTERNS.some((p) => p.test(trimmed));
  }

  /**
   * 从消息组中提取关键实体
   */
  private extractEntities(messages: Message[]): ExtractedEntities {
    const allText = messages.map((m) => getTextContent(m.content)).join('\n');

    // 提取文件路径
    const filePaths = new Set<string>();
    let match: RegExpExecArray | null;
    FILE_PATH_REGEX.lastIndex = 0;
    while ((match = FILE_PATH_REGEX.exec(allText)) !== null) {
      const p = match[1];
      // 过滤常见误判
      if (p && !p.startsWith('http') && !p.startsWith('//') && p.includes('.')) {
        filePaths.add(p);
      }
    }

    // 提取代码符号
    const codeSymbols = new Set<string>();
    CODE_SYMBOL_REGEX.lastIndex = 0;
    while ((match = CODE_SYMBOL_REGEX.exec(allText)) !== null) {
      if (match[1]) codeSymbols.add(match[1]);
    }
    FUNCTION_REGEX.lastIndex = 0;
    while ((match = FUNCTION_REGEX.exec(allText)) !== null) {
      if (match[1]) codeSymbols.add(match[1]);
    }
    CONSTANT_REGEX.lastIndex = 0;
    while ((match = CONSTANT_REGEX.exec(allText)) !== null) {
      // 过滤太短或常见的非代码常量
      if (match[1] && match[1].length > 3) codeSymbols.add(match[1]);
    }

    // 提取决策
    const decisions: string[] = [];
    const errors: string[] = [];
    for (const pattern of DECISION_PATTERNS) {
      pattern.lastIndex = 0;
      const m = pattern.exec(allText);
      if (m?.[1]) {
        const text = m[1].trim();
        if (pattern.source.includes('问题|bug|错误|修复')) {
          errors.push(text);
        } else {
          decisions.push(text);
        }
      }
    }

    return {
      filePaths: [...filePaths].slice(0, 20), // 最多 20 个
      codeSymbols: [...codeSymbols].slice(0, 15),
      decisions: decisions.slice(0, 5),
      errors: errors.slice(0, 5),
    };
  }

  /**
   * 推断分片的主题标签
   */
  private inferTopic(messages: Message[]): string {
    // 取第一条用户消息的前 60 个字符作为主题
    const firstUser = messages.find((m) => m.role === 'user');
    if (firstUser) {
      const content = getTextContent(firstUser.content).trim();
      if (content.length <= 60) return content;
      return content.slice(0, 57) + '...';
    }
    return '(工具交互)';
  }

  /**
   * 计算分片的重要性评分
   *
   * 因素：
   * - 包含文件修改操作 → 高重要性
   * - 包含错误/修复 → 高重要性
   * - 包含技术决策 → 中高重要性
   * - 消息越多 → 相对越重要
   */
  private calculateImportance(messages: Message[], entities: ExtractedEntities): number {
    let score = 0.3; // 基础分

    // 包含文件操作
    if (entities.filePaths.length > 0) score += 0.2;
    if (entities.filePaths.length > 3) score += 0.1;

    // 包含代码符号
    if (entities.codeSymbols.length > 0) score += 0.1;

    // 包含决策
    if (entities.decisions.length > 0) score += 0.15;

    // 包含错误修复
    if (entities.errors.length > 0) score += 0.15;

    // 消息数量加成（最多 0.1）
    score += Math.min(messages.length / 20, 0.1);

    // 包含工具调用 → 可能是实际操作（重要）
    const hasToolCalls = messages.some((m) => m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0);
    if (hasToolCalls) score += 0.1;

    return Math.min(score, 1.0);
  }
}
