/**
 * 工具注册中心
 *
 * 管理所有可用工具的注册、查询和定义导出。
 */

import type { Tool, ToolDefinition } from '../core/types.js';

export class ToolRegistry {
  private tools: Map<string, Tool> = new Map();

  /** 注册一个工具 */
  register(tool: Tool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered`);
    }
    this.tools.set(tool.name, tool);
  }

  /** 按名称获取工具 */
  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  /** 判断工具是否已注册 */
  has(name: string): boolean {
    return this.tools.has(name);
  }

  /** 获取所有已注册的工具 */
  getAll(): Tool[] {
    return Array.from(this.tools.values());
  }

  /** 获取已注册工具数量 */
  get size(): number {
    return this.tools.size;
  }

  /**
   * 生成 OpenAI 兼容的工具定义列表
   * 用于传入 LLM API 的 tools 参数
   */
  getToolDefinitions(): ToolDefinition[] {
    return this.getAll().map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }
}
