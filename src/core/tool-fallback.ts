/**
 * 工具降级策略管理器
 *
 * 当工具执行失败时，按照预定义的降级链尝试备选方案。
 * 支持条件降级（如仅对特定错误类型降级）和自定义消息。
 *
 * 使用场景示例：
 * - web_fetch 失败 → 返回友好提示，建议用户手动提供内容
 * - exec_command 超时 → 返回部分输出 + 重试建议
 * - search_files 失败 → 降级到 glob_files + read_file 组合
 */

import type { ToolExecuteResult } from './types.js';
import { getLogger, type StructuredLogger } from './structured-logger.js';

/** 降级处理器 */
export interface FallbackHandler {
  /** 降级条件：返回 true 时触发此降级 */
  condition: (error: Error, toolName: string) => boolean;
  /** 降级动作：返回替代的 ToolExecuteResult */
  handler: (error: Error, toolName: string, params: Record<string, unknown>) => ToolExecuteResult;
  /** 降级描述（用于日志） */
  description: string;
}

/** 工具降级配置 */
export interface ToolFallbackConfig {
  /** 工具名称 → 降级处理器列表（按优先级排列，第一个匹配的生效） */
  rules: Record<string, FallbackHandler[]>;
  /** 全局降级处理器（所有工具共用，优先级低于工具特定规则） */
  globalFallbacks?: FallbackHandler[];
}

/** 内置错误模式检测 */
const ERROR_PATTERNS = {
  timeout: (err: Error) => err.name === 'TimeoutError' || err.message.includes('超时'),
  network: (err: Error) => err.message.includes('ECONNREFUSED') || err.message.includes('ENOTFOUND') || err.message.includes('fetch failed'),
  permission: (err: Error) => err.message.includes('EACCES') || err.message.includes('permission denied'),
  notFound: (err: Error) => err.message.includes('ENOENT') || err.message.includes('not found'),
  circuitOpen: (err: Error) => err.name === 'CircuitOpenError',
};

/**
 * 工具降级策略管理器
 */
export class ToolFallbackManager {
  private rules: Map<string, FallbackHandler[]> = new Map();
  private globalFallbacks: FallbackHandler[] = [];
  private logger: StructuredLogger;
  /** 降级统计 */
  private fallbackStats: Map<string, { count: number; lastAt: number }> = new Map();

  constructor(config?: Partial<ToolFallbackConfig>) {
    this.logger = getLogger('ToolFallback');

    if (config?.rules) {
      for (const [toolName, handlers] of Object.entries(config.rules)) {
        this.rules.set(toolName, handlers);
      }
    }
    this.globalFallbacks = config?.globalFallbacks ?? [];

    // 注册内置降级规则
    this.registerBuiltinRules();
  }

  /**
   * 尝试降级处理工具执行错误
   *
   * @returns 降级后的结果，或 null（无法降级，应抛出原始错误）
   */
  tryFallback(
    error: Error,
    toolName: string,
    params: Record<string, unknown>,
  ): ToolExecuteResult | null {
    // 1. 查找工具特定降级规则
    const toolRules = this.rules.get(toolName) ?? [];
    for (const rule of toolRules) {
      if (rule.condition(error, toolName)) {
        this.logger.info(`Tool fallback triggered: ${toolName} → ${rule.description}`, {
          error: error.message,
        });
        this.recordFallback(toolName);
        return rule.handler(error, toolName, params);
      }
    }

    // 2. 查找全局降级规则
    for (const rule of this.globalFallbacks) {
      if (rule.condition(error, toolName)) {
        this.logger.info(`Global fallback triggered for ${toolName}: ${rule.description}`, {
          error: error.message,
        });
        this.recordFallback(toolName);
        return rule.handler(error, toolName, params);
      }
    }

    return null; // 无法降级
  }

  /**
   * 为指定工具添加自定义降级规则
   */
  addRule(toolName: string, handler: FallbackHandler): void {
    if (!this.rules.has(toolName)) {
      this.rules.set(toolName, []);
    }
    this.rules.get(toolName)!.push(handler);
  }

  /**
   * 添加全局降级规则
   */
  addGlobalRule(handler: FallbackHandler): void {
    this.globalFallbacks.push(handler);
  }

  /**
   * 获取降级统计
   */
  getStats(): Map<string, { count: number; lastAt: number }> {
    return new Map(this.fallbackStats);
  }

  /** 记录降级次数 */
  private recordFallback(toolName: string): void {
    const existing = this.fallbackStats.get(toolName) ?? { count: 0, lastAt: 0 };
    existing.count++;
    existing.lastAt = Date.now();
    this.fallbackStats.set(toolName, existing);
  }

  /**
   * 注册内置降级规则（覆盖常见的失败场景）
   */
  private registerBuiltinRules(): void {
    // ── web_fetch 网络错误 → 友好提示 ──
    this.addRule('web_fetch', {
      description: '网络请求失败，返回友好提示',
      condition: (err) => ERROR_PATTERNS.network(err) || ERROR_PATTERNS.timeout(err),
      handler: (err, _toolName, params) => ({
        success: false,
        content: `网页获取失败: ${err.message}\n\n` +
          `目标 URL: ${params.url ?? '未知'}\n\n` +
          `建议：\n` +
          `1. 请检查 URL 是否可访问\n` +
          `2. 如果您已在浏览器中打开了该页面，可以直接复制内容给我\n` +
          `3. 如果是网络代理问题，请检查 HTTPS_PROXY 环境变量`,
      }),
    });

    // ── exec_command 超时 → 返回已收到的输出 ──
    this.addRule('exec_command', {
      description: '命令执行超时，返回部分输出',
      condition: (err) => ERROR_PATTERNS.timeout(err),
      handler: (err) => ({
        success: false,
        content: `命令执行超时: ${err.message}\n\n` +
          `建议：\n` +
          `1. 尝试添加超时参数（如 timeout 5 command）\n` +
          `2. 将命令拆分为更小的步骤\n` +
          `3. 对于长时间运行的命令，可以使用后台任务（/tasks）`,
      }),
    });

    // ── 文件操作权限错误 → 友好提示 ──
    const fileTools = ['read_file', 'write_file', 'delete_file', 'move_file', 'apply_diff', 'patch_file'];
    for (const tool of fileTools) {
      this.addRule(tool, {
        description: '文件权限不足，返回友好提示',
        condition: (err) => ERROR_PATTERNS.permission(err),
        handler: (err, _toolName, params) => ({
          success: false,
          content: `文件操作权限不足: ${err.message}\n` +
            `文件: ${params.path ?? params.file_path ?? '未知'}\n\n` +
            `建议：检查文件权限或尝试使用 sudo`,
        }),
      });
    }

    // ── 全局：断路器打开 → 友好提示 ──
    this.addGlobalRule({
      description: '断路器打开，工具被暂时禁用',
      condition: (err) => ERROR_PATTERNS.circuitOpen(err),
      handler: (err, toolName) => ({
        success: false,
        content: `工具 "${toolName}" 因连续失败已被暂时禁用。${err.message}\n` +
          `请稍后重试或使用其他工具完成任务。`,
      }),
    });
  }
}
