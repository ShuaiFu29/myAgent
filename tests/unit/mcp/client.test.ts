/**
 * MCPClientManager 单元测试
 *
 * 通过 mock @modelcontextprotocol/sdk 来测试 MCP Client 的核心逻辑：
 * 连接、断开、工具桥接、错误处理等。
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PermissionLevel } from '../../../src/core/types.js';

// ====== 使用 vi.hoisted 在 mock 提升后仍能引用 ======

const { mockClose, mockConnect, mockListTools, mockCallTool } = vi.hoisted(() => ({
  mockClose: vi.fn().mockResolvedValue(undefined),
  mockConnect: vi.fn().mockResolvedValue(undefined),
  mockListTools: vi.fn().mockResolvedValue({ tools: [] }),
  mockCallTool: vi.fn().mockResolvedValue({ content: [] }),
}));

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: vi.fn().mockImplementation(() => ({
    connect: mockConnect,
    listTools: mockListTools,
    callTool: mockCallTool,
    close: mockClose,
  })),
}));

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: vi.fn(),
}));

// 在 mock 设置完毕后再导入被测模块
import { MCPClientManager, type MCPServerConfig } from '../../../src/mcp/client.js';

describe('MCPClientManager', () => {
  let manager: MCPClientManager;

  const sampleConfig: MCPServerConfig = {
    name: 'test-server',
    command: 'node',
    args: ['server.js'],
    env: { API_KEY: 'test-key' },
    cwd: '/tmp/test',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    manager = new MCPClientManager();
    mockListTools.mockResolvedValue({ tools: [] });
    mockCallTool.mockResolvedValue({ content: [] });
    mockConnect.mockResolvedValue(undefined);
    mockClose.mockResolvedValue(undefined);
  });

  // ====== 基础状态 ======

  describe('初始状态', () => {
    it('初始 connectedCount 为 0', () => {
      expect(manager.connectedCount).toBe(0);
    });

    it('初始 getAllTools 返回空数组', () => {
      expect(manager.getAllTools()).toEqual([]);
    });

    it('初始 getConnectedServerNames 返回空数组', () => {
      expect(manager.getConnectedServerNames()).toEqual([]);
    });
  });

  // ====== 连接 ======

  describe('connect', () => {
    it('应成功连接 Server 并返回桥接后的工具列表', async () => {
      mockListTools.mockResolvedValue({
        tools: [
          {
            name: 'get_weather',
            description: 'Get weather info',
            inputSchema: {
              type: 'object',
              properties: {
                city: { type: 'string', description: 'City name' },
              },
              required: ['city'],
            },
          },
          {
            name: 'search',
            description: 'Search the web',
          },
        ],
      });

      const tools = await manager.connect(sampleConfig);

      expect(tools).toHaveLength(2);
      expect(manager.connectedCount).toBe(1);
      expect(manager.getConnectedServerNames()).toContain('test-server');
    });

    it('桥接工具名称应使用 mcp__{server}__{tool} 格式', async () => {
      mockListTools.mockResolvedValue({
        tools: [
          { name: 'get_weather', description: 'Weather' },
        ],
      });

      const tools = await manager.connect(sampleConfig);

      expect(tools[0].name).toBe('mcp__test-server__get_weather');
    });

    it('桥接工具的 description 应使用原始描述', async () => {
      mockListTools.mockResolvedValue({
        tools: [
          { name: 'my_tool', description: 'My custom tool description' },
        ],
      });

      const tools = await manager.connect(sampleConfig);

      expect(tools[0].description).toBe('My custom tool description');
    });

    it('无 description 的工具应使用默认描述', async () => {
      mockListTools.mockResolvedValue({
        tools: [
          { name: 'unnamed_tool' },
        ],
      });

      const tools = await manager.connect(sampleConfig);

      expect(tools[0].description).toBe('MCP tool: unnamed_tool (from test-server)');
    });

    it('桥接工具的权限级别应为 MODERATE', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'tool1', description: 'A tool' }],
      });

      const tools = await manager.connect(sampleConfig);

      expect(tools[0].permissionLevel).toBe(PermissionLevel.MODERATE);
    });

    it('Server 无工具时应返回空数组', async () => {
      mockListTools.mockResolvedValue({ tools: [] });

      const tools = await manager.connect(sampleConfig);

      expect(tools).toEqual([]);
      expect(manager.connectedCount).toBe(1);
    });

    it('tools 为 undefined 时应返回空数组', async () => {
      mockListTools.mockResolvedValue({});

      const tools = await manager.connect(sampleConfig);

      expect(tools).toEqual([]);
    });

    it('重复连接同名 Server 应先断开再重新连接', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'toolA', description: 'A' }],
      });

      await manager.connect(sampleConfig);
      expect(manager.connectedCount).toBe(1);

      // 再次连接
      await manager.connect(sampleConfig);
      expect(manager.connectedCount).toBe(1);
      expect(mockClose).toHaveBeenCalledTimes(1); // 旧连接应被 close
    });

    it('可连接多个不同的 Server', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'tool1', description: 'Tool' }],
      });

      await manager.connect({ ...sampleConfig, name: 'server-a' });
      await manager.connect({ ...sampleConfig, name: 'server-b' });

      expect(manager.connectedCount).toBe(2);
      expect(manager.getConnectedServerNames()).toContain('server-a');
      expect(manager.getConnectedServerNames()).toContain('server-b');
    });
  });

  // ====== getAllTools ======

  describe('getAllTools', () => {
    it('应返回所有 Server 的所有工具', async () => {
      mockListTools
        .mockResolvedValueOnce({
          tools: [
            { name: 'tool1', description: 'T1' },
            { name: 'tool2', description: 'T2' },
          ],
        })
        .mockResolvedValueOnce({
          tools: [
            { name: 'tool3', description: 'T3' },
          ],
        });

      await manager.connect({ ...sampleConfig, name: 'serverA' });
      await manager.connect({ ...sampleConfig, name: 'serverB' });

      const allTools = manager.getAllTools();
      expect(allTools).toHaveLength(3);

      const names = allTools.map((t) => t.name);
      expect(names).toContain('mcp__serverA__tool1');
      expect(names).toContain('mcp__serverA__tool2');
      expect(names).toContain('mcp__serverB__tool3');
    });
  });

  // ====== Schema 转换 ======

  describe('Schema 转换', () => {
    it('应正确转换带 properties 的 inputSchema', async () => {
      mockListTools.mockResolvedValue({
        tools: [
          {
            name: 'query',
            description: 'Query something',
            inputSchema: {
              type: 'object',
              description: 'Query params',
              properties: {
                keyword: { type: 'string', description: 'Search keyword' },
                limit: { type: 'number', description: 'Max results' },
              },
              required: ['keyword'],
            },
          },
        ],
      });

      const tools = await manager.connect(sampleConfig);
      const params = tools[0].parameters;

      expect(params.type).toBe('object');
      expect(params.description).toBe('Query params');
      expect(params.properties).toBeDefined();
      expect(params.properties!.keyword).toEqual({ type: 'string', description: 'Search keyword' });
      expect(params.properties!.limit).toEqual({ type: 'number', description: 'Max results' });
      expect(params.required).toEqual(['keyword']);
    });

    it('无 inputSchema 时应返回空 object schema', async () => {
      mockListTools.mockResolvedValue({
        tools: [
          { name: 'no_schema', description: 'No schema tool' },
        ],
      });

      const tools = await manager.connect(sampleConfig);
      const params = tools[0].parameters;

      expect(params.type).toBe('object');
      expect(params.properties).toEqual({});
      expect(params.required).toEqual([]);
    });
  });

  // ====== 工具执行 ======

  describe('工具执行 (bridged tool execute)', () => {
    it('应调用 client.callTool 并返回成功结果', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'greet', description: 'Say hello' }],
      });
      mockCallTool.mockResolvedValue({
        content: [{ type: 'text', text: 'Hello, World!' }],
      });

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({ name: 'Alice' });

      expect(result.success).toBe(true);
      expect(result.content).toBe('Hello, World!');
      expect(mockCallTool).toHaveBeenCalledWith({
        name: 'greet',
        arguments: { name: 'Alice' },
      });
    });

    it('应拼接多个 text content 部分', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'multi', description: 'Multi output' }],
      });
      mockCallTool.mockResolvedValue({
        content: [
          { type: 'text', text: 'Line 1' },
          { type: 'text', text: 'Line 2' },
          { type: 'text', text: 'Line 3' },
        ],
      });

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({});

      expect(result.success).toBe(true);
      expect(result.content).toBe('Line 1\nLine 2\nLine 3');
    });

    it('content 为字符串时应直接使用', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'str_tool', description: 'String result' }],
      });
      mockCallTool.mockResolvedValue({
        content: 'plain string result',
      });

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({});

      expect(result.success).toBe(true);
      expect(result.content).toBe('plain string result');
    });

    it('content 包含字符串项时应处理', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'mixed', description: 'Mixed' }],
      });
      mockCallTool.mockResolvedValue({
        content: ['item1', 'item2'],
      });

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({});

      expect(result.success).toBe(true);
      expect(result.content).toBe('item1\nitem2');
    });

    it('content 为空时应返回 "(无输出)"', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'empty', description: 'Empty' }],
      });
      mockCallTool.mockResolvedValue({
        content: [],
      });

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({});

      expect(result.success).toBe(true);
      expect(result.content).toBe('(无输出)');
    });

    it('isError 为 true 时应返回失败结果', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'err_tool', description: 'Error tool' }],
      });
      mockCallTool.mockResolvedValue({
        content: [{ type: 'text', text: 'something went wrong' }],
        isError: true,
      });

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({});

      expect(result.success).toBe(false);
      expect(result.content).toContain('MCP 工具错误');
      expect(result.content).toContain('something went wrong');
    });

    it('callTool 抛出异常时应返回失败结果', async () => {
      mockListTools.mockResolvedValue({
        tools: [{ name: 'crash_tool', description: 'Crash' }],
      });
      mockCallTool.mockRejectedValue(new Error('connection lost'));

      const tools = await manager.connect(sampleConfig);
      const result = await tools[0].execute({});

      expect(result.success).toBe(false);
      expect(result.content).toContain('MCP 工具调用失败');
      expect(result.content).toContain('test-server');
      expect(result.content).toContain('crash_tool');
      expect(result.content).toContain('connection lost');
    });
  });

  // ====== 断开连接 ======

  describe('disconnect', () => {
    it('应成功断开已连接的 Server', async () => {
      mockListTools.mockResolvedValue({ tools: [] });
      await manager.connect(sampleConfig);

      expect(manager.connectedCount).toBe(1);

      await manager.disconnect('test-server');

      expect(manager.connectedCount).toBe(0);
      expect(manager.getConnectedServerNames()).toEqual([]);
      expect(mockClose).toHaveBeenCalledTimes(1);
    });

    it('断开不存在的 Server 不应报错', async () => {
      await expect(manager.disconnect('nonexistent')).resolves.not.toThrow();
    });

    it('client.close() 异常不应阻塞断开', async () => {
      mockListTools.mockResolvedValue({ tools: [] });
      mockClose.mockRejectedValue(new Error('close failed'));

      await manager.connect(sampleConfig);
      await expect(manager.disconnect('test-server')).resolves.not.toThrow();

      expect(manager.connectedCount).toBe(0);
    });
  });

  // ====== 全部断开 ======

  describe('disconnectAll', () => {
    it('应断开所有已连接的 Server', async () => {
      mockListTools.mockResolvedValue({ tools: [] });

      await manager.connect({ ...sampleConfig, name: 'server1' });
      await manager.connect({ ...sampleConfig, name: 'server2' });
      await manager.connect({ ...sampleConfig, name: 'server3' });

      expect(manager.connectedCount).toBe(3);

      await manager.disconnectAll();

      expect(manager.connectedCount).toBe(0);
      expect(manager.getAllTools()).toEqual([]);
    });

    it('无连接时 disconnectAll 不应报错', async () => {
      await expect(manager.disconnectAll()).resolves.not.toThrow();
    });

    it('部分 close 失败时应仍然断开所有连接', async () => {
      mockListTools.mockResolvedValue({ tools: [] });

      await manager.connect({ ...sampleConfig, name: 's1' });
      await manager.connect({ ...sampleConfig, name: 's2' });

      // 第一次 close 失败
      mockClose.mockRejectedValueOnce(new Error('fail')).mockResolvedValueOnce(undefined);

      await manager.disconnectAll();

      expect(manager.connectedCount).toBe(0);
    });
  });
});
