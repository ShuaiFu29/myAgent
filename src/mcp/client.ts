/**
 * MCP Client
 *
 * 基于 @modelcontextprotocol/sdk 实现的 MCP 客户端。
 * 通过 stdio 传输连接外部 MCP Server，获取其暴露的工具并桥接到 ToolRegistry。
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import { getLogger } from '../core/structured-logger.js';

/** 单个 MCP Server 的配置 */
export interface MCPServerConfig {
  /** Server 名称（唯一标识） */
  name: string;
  /** 启动命令 */
  command: string;
  /** 命令参数 */
  args?: string[];
  /** 环境变量 */
  env?: Record<string, string>;
  /** 工作目录 */
  cwd?: string;
}

/** 已连接的 MCP Server 实例 */
interface ConnectedServer {
  config: MCPServerConfig;
  client: Client;
  transport: StdioClientTransport;
  tools: Tool[];
}

/**
 * MCP Client Manager
 *
 * 管理多个 MCP Server 的连接生命周期，
 * 将远程 MCP 工具桥接为本地 Tool 接口。
 */
export class MCPClientManager {
  private servers: Map<string, ConnectedServer> = new Map();
  private logger = getLogger('MCPClient');

  /** 获取所有已连接 Server 暴露的工具 */
  getAllTools(): Tool[] {
    const tools: Tool[] = [];
    for (const server of this.servers.values()) {
      tools.push(...server.tools);
    }
    return tools;
  }

  /** 获取已连接的 Server 名称列表 */
  getConnectedServerNames(): string[] {
    return Array.from(this.servers.keys());
  }

  /** 获取已连接 Server 数量 */
  get connectedCount(): number {
    return this.servers.size;
  }

  /**
   * 连接一个 MCP Server
   *
   * @param config - Server 配置
   * @throws 连接失败时抛出错误
   */
  async connect(config: MCPServerConfig): Promise<Tool[]> {
    // 已连接则先断开
    if (this.servers.has(config.name)) {
      await this.disconnect(config.name);
    }

    // 创建 transport
    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: config.env ? { ...process.env, ...config.env } as Record<string, string> : undefined,
      cwd: config.cwd,
    });

    // 创建 client
    const client = new Client(
      { name: 'my-agent', version: '0.1.0' },
      { capabilities: {} },
    );

    // 连接
    this.logger.info('Connecting to MCP server', { name: config.name, command: config.command });
    await client.connect(transport);

    // 获取 Server 暴露的工具列表
    const toolsResult = await client.listTools();
    const tools: Tool[] = (toolsResult.tools || []).map((mcpTool) =>
      this.bridgeMCPTool(config.name, client, mcpTool),
    );

    // 存储
    this.servers.set(config.name, { config, client, transport, tools });

    this.logger.info('MCP server connected', {
      name: config.name,
      toolCount: tools.length,
      tools: tools.map((t) => t.name),
    });

    return tools;
  }

  /**
   * 断开一个 MCP Server
   */
  async disconnect(name: string): Promise<void> {
    const server = this.servers.get(name);
    if (!server) return;

    try {
      await server.client.close();
      this.logger.info('MCP server disconnected', { name });
    } catch (error) {
      this.logger.warn('MCP server disconnect failed', { name }, error instanceof Error ? error : undefined);
    }

    this.servers.delete(name);
  }

  /**
   * 断开所有 MCP Server
   */
  async disconnectAll(): Promise<void> {
    const names = Array.from(this.servers.keys());
    await Promise.allSettled(names.map((name) => this.disconnect(name)));
  }

  /**
   * 将 MCP 工具桥接为本地 Tool 接口
   *
   * 工具名称格式：mcp__{serverName}__{toolName}
   * 这样可以避免不同 Server 之间的工具名冲突
   */
  private bridgeMCPTool(
    serverName: string,
    client: Client,
    mcpTool: { name: string; description?: string; inputSchema?: Record<string, unknown> },
  ): Tool {
    const qualifiedName = `mcp__${serverName}__${mcpTool.name}`;

    return {
      name: qualifiedName,
      description: mcpTool.description ?? `MCP tool: ${mcpTool.name} (from ${serverName})`,
      parameters: this.convertSchema(mcpTool.inputSchema),
      permissionLevel: PermissionLevel.MODERATE,
      execute: async (params: Record<string, unknown>): Promise<ToolExecuteResult> => {
        try {
          const result = await client.callTool({
            name: mcpTool.name,
            arguments: params,
          });

          // MCP 工具返回 content 数组，我们将文本部分拼接
          const textParts: string[] = [];
          if (Array.isArray(result.content)) {
            for (const item of result.content) {
              if (typeof item === 'object' && item !== null && 'text' in item) {
                textParts.push(String((item as { text: unknown }).text));
              } else if (typeof item === 'string') {
                textParts.push(item);
              }
            }
          } else if (typeof result.content === 'string') {
            textParts.push(result.content);
          }

          const content = textParts.join('\n') || '(无输出)';
          const isError = result.isError === true;

          return {
            success: !isError,
            content: isError ? `MCP 工具错误: ${content}` : content,
          };
        } catch (error) {
          return {
            success: false,
            content: `MCP 工具调用失败 (${serverName}/${mcpTool.name}): ${(error as Error).message}`,
          };
        }
      },
    };
  }

  /**
   * 将 MCP 的 inputSchema 转换为我们的 JsonSchema 格式
   */
  private convertSchema(inputSchema?: Record<string, unknown>): JsonSchema {
    if (!inputSchema) {
      return { type: 'object', properties: {}, required: [] };
    }

    // MCP 的 inputSchema 本身就是 JSON Schema，直接适配
    return {
      type: (inputSchema.type as string) ?? 'object',
      description: inputSchema.description as string | undefined,
      properties: inputSchema.properties as Record<string, JsonSchema> | undefined,
      required: inputSchema.required as string[] | undefined,
    };
  }
}
