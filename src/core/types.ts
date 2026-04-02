/**
 * MyAgent 核心类型定义
 *
 * 采用 OpenAI 兼容格式作为内部标准，以适配 Kimi / DeepSeek / OpenAI 等多种 Provider。
 */

// ============================================================
// 消息相关类型
// ============================================================

/** 消息角色 */
export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

/** 多模态内容块（OpenAI Vision API 兼容） */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } };

/** 消息内容类型：可以是纯文本或多模态内容块数组 */
export type MessageContent = string | ContentPart[] | null;

/**
 * 从 MessageContent 中提取纯文本
 *
 * - string → 原样返回
 * - ContentPart[] → 拼接所有 text 部分
 * - null → 返回 ''
 */
export function getTextContent(content: MessageContent): string {
  if (content === null) return '';
  if (typeof content === 'string') return content;
  return content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('');
}

/** 基础消息结构 */
export interface Message {
  role: MessageRole;
  content: MessageContent;
  /** assistant 消息中的工具调用列表 */
  tool_calls?: ToolCall[];
  /** tool 消息中关联的 tool_call_id */
  tool_call_id?: string;
  /** tool 消息中工具名称（部分 Provider 要求） */
  name?: string;
}

/** 工具调用（嵌入在 assistant 消息中） */
export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string; // JSON string
  };
}

// ============================================================
// LLM Provider 相关类型
// ============================================================

/** LLM 请求参数 */
export interface ChatRequest {
  model: string;
  messages: Message[];
  tools?: ToolDefinition[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
}

/** LLM 非流式完整响应 */
export interface ChatResponse {
  id: string;
  content: string | null;
  tool_calls: ToolCall[];
  finish_reason: FinishReason;
  usage?: TokenUsage;
}

/** 流式响应增量块 */
export interface StreamChunk {
  /** 增量文本内容 */
  textDelta?: string;
  /** 工具调用增量 */
  toolCallDelta?: {
    index: number;
    id?: string;
    function?: {
      name?: string;
      arguments?: string;
    };
  };
  /** 结束原因（仅在最后一个 chunk 中） */
  finishReason?: FinishReason;
  /** Token 使用量（仅在最后一个 chunk 中） */
  usage?: TokenUsage;
  /**
   * 是否为 extended thinking 内容块（Anthropic claude-3-7-sonnet+ 专属）。
   * 为 true 时表示此 chunk 来自模型的思考过程，REPL 侧可选择不显示或灰色显示。
   */
  isThinking?: boolean;
}

/** 结束原因 */
export type FinishReason = 'stop' | 'tool_calls' | 'length' | 'content_filter' | null;

/** Token 使用量 */
export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  /** Anthropic Prompt Caching: 从缓存读取的 token 数（成本降低 90%） */
  cache_read_tokens?: number;
  /** Anthropic Prompt Caching: 新写入缓存的 token 数（首次缓存成本增加 25%） */
  cache_creation_tokens?: number;
}

/** LLM Provider 抽象接口 */
export interface LLMProvider {
  /** 非流式调用 */
  chat(request: ChatRequest): Promise<ChatResponse>;
  /** 流式调用 */
  chatStream(request: ChatRequest): AsyncIterable<StreamChunk>;
}

// ============================================================
// 工具系统相关类型
// ============================================================

/** 工具权限级别 */
export enum PermissionLevel {
  /** 安全操作（读取类），无需确认 */
  SAFE = 'safe',
  /** 中等风险（写文件），可配置自动批准 */
  MODERATE = 'moderate',
  /** 危险操作（执行命令、删除），必须确认 */
  DANGEROUS = 'dangerous',
}

/** 工具执行结果 */
export interface ToolExecuteResult {
  success: boolean;
  content: string;
  metadata?: Record<string, unknown>;
}

/** 工具定义（传给 LLM 的格式，OpenAI 兼容） */
export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: JsonSchema;
  };
}

/** JSON Schema 子集（用于工具参数定义） */
export interface JsonSchema {
  type: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: (string | number | boolean)[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
}

/** 工具接口 */
export interface Tool {
  /** 工具名称（唯一标识） */
  name: string;
  /** 工具描述（展示给 LLM） */
  description: string;
  /** 参数 JSON Schema */
  parameters: JsonSchema;
  /** 权限级别 */
  permissionLevel: PermissionLevel;
  /** 执行工具 */
  execute(params: Record<string, unknown>): Promise<ToolExecuteResult>;
}

// ============================================================
// Agent 相关类型
// ============================================================

/** Agent 事件回调 */
export interface AgentCallbacks {
  /** 流式文本输出 */
  onTextChunk: (text: string) => void;
  /** 工具开始执行（支持异步，如 diff 预览） */
  onToolStart: (name: string, params: Record<string, unknown>) => void | Promise<void>;
  /** 工具执行完成 */
  onToolEnd: (name: string, result: ToolExecuteResult, durationMs?: number) => void;
  /** 错误事件 */
  onError: (error: Error) => void;
  /** 本轮完成 */
  onComplete: () => void;
  /** 权限确认请求 */
  onPermissionRequest: (
    toolName: string,
    params: Record<string, unknown>,
  ) => Promise<boolean>;
  /** LLM 开始思考（可选，用于显示 spinner） */
  onThinkingStart?: () => void;
  /** LLM 思考内容流式输出（可选，Anthropic Extended Thinking） */
  onThinkingChunk?: (text: string) => void;
  /** LLM 思考结束（可选） */
  onThinkingEnd?: () => void;
  /**
   * 批量并发工具组开始（可选）
   * 当多个 SAFE 工具同时并发执行时触发，替代多次 onToolStart。
   * names: 所有并发工具的名称列表
   */
  onBatchToolStart?: (names: string[]) => void;
  /**
   * 批量并发工具组全部完成（可选）
   * results: 每个工具的执行结果（按 names 顺序）
   */
  onBatchToolEnd?: (
    results: Array<{ name: string; result: ToolExecuteResult; durationMs: number }>,
  ) => void;
  /**
   * Token 占用达到阈值时触发（可选）
   *
   * 当本轮结束后上下文 token 超过 maxTokens 的指定百分比时调用。
   * Agent Loop 自身不会暂停——此回调仅作通知，由 REPL 侧决定是否触发压缩。
   *
   * @param usagePercent - 当前占用百分比（0-100）
   * @param estimatedTokens - 当前估算 token 数
   * @param maxTokens - 配置的最大 token 上限
   */
  onTokenThreshold?: (usagePercent: number, estimatedTokens: number, maxTokens: number) => void;
}

/** Agent Loop 配置 */
export interface AgentLoopConfig {
  /** 最大工具调用迭代次数 */
  maxIterations: number;
  /** LLM Provider 实例 */
  provider: LLMProvider;
  /** 模型名称 */
  model: string;
  /** 是否使用流式调用，默认 true */
  useStreaming?: boolean;
  /**
   * 是否允许并发执行多个 SAFE 级别的工具，默认 true。
   *
   * 当 LLM 在同一次响应中返回多个工具调用时，协议上表示这些调用互相独立，
   * 可以安全并发执行。但部分弱模型（如小参数量本地模型）可能错误地将有
   * 依赖关系的工具放在同一响应里，此时可将此选项设为 false 强制串行。
   */
  allowParallelTools?: boolean;
  /**
   * Token 占用超过此百分比时触发 onTokenThreshold 回调，默认 80（%）。
   * 设为 0 或负数可禁用此功能。
   */
  tokenThresholdPercent?: number;
}

// ============================================================
// 应用配置类型
// ============================================================

/** Provider 类型标识 */
export type ProviderType = 'openai-compat' | 'anthropic';

/** Provider 配置 */
export interface ProviderConfig {
  apiKey: string;
  baseURL: string;
  model: string;
  /**
   * Provider 类型，决定使用哪个 SDK 调用 LLM。
   * - 'openai-compat'（默认）：使用 OpenAI 兼容 API（适用于 Kimi/DeepSeek/OpenAI/Local 等）
   * - 'anthropic'：使用 Anthropic 原生 SDK（直连 claude-* 系列模型）
   */
  type?: ProviderType;
  /** 是否启用 Anthropic Extended Thinking（仅 type='anthropic' 时有效） */
  enableThinking?: boolean;
  /** Extended Thinking token 预算（默认 4000） */
  thinkingBudget?: number;
}

/** 应用全局配置 */
export interface AppConfig {
  /** 当前使用的 Provider 名称 */
  provider: string;
  /** Provider 配置映射 */
  providers: Record<string, ProviderConfig>;
  /** 是否自动批准中等风险操作 */
  autoApprove: boolean;
  /** 最大迭代次数 */
  maxIterations: number;
  /**
   * 是否允许并发执行多个 SAFE 工具，默认 true。
   * 对于不能正确处理并行工具调用语义的弱模型，可设为 false。
   */
  allowParallelTools?: boolean;
}

// ============================================================
// 会话类型
// ============================================================

/** 会话数据结构 */
export interface Session {
  id: string;
  title: string;
  description: string;
  messages: Message[];
  metadata: {
    createdAt: string;
    updatedAt: string;
    tags: string[];
    archived: boolean;
    starred: boolean;
  };
  stats: {
    messageCount: number;
    tokenCount: number;
    duration: number;
  };
  /** Provider 名称（可选，用于 SessionDatabase） */
  name?: string;
  createdAt?: number;
  provider?: string;
  model?: string;
}

// ============================================================
// 错误类型
// ============================================================

/** LLM API 错误类型 */
export enum LLMErrorType {
  /** 认证错误（401） */
  AUTH_ERROR = 'auth_error',
  /** 限流（429） */
  RATE_LIMIT = 'rate_limit',
  /** 服务端错误（5xx） */
  SERVER_ERROR = 'server_error',
  /** 网络错误 */
  NETWORK_ERROR = 'network_error',
  /** 未知错误 */
  UNKNOWN = 'unknown',
}

/** LLM API 自定义错误 */
export class LLMError extends Error {
  constructor(
    message: string,
    public readonly type: LLMErrorType,
    public readonly statusCode?: number,
    public readonly retryable: boolean = false,
  ) {
    super(message);
    this.name = 'LLMError';
  }
}
