/**
 * ToolRegistry 单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ToolRegistry } from '../../../src/tools/registry.js';
import type { Tool, ToolExecuteResult } from '../../../src/core/types.js';
import { PermissionLevel } from '../../../src/core/types.js';

/** 创建一个简单的 mock 工具 */
function createMockTool(name: string, description = 'A mock tool'): Tool {
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Input value' },
      },
      required: ['input'],
    },
    permissionLevel: PermissionLevel.SAFE,
    execute: async (): Promise<ToolExecuteResult> => ({
      success: true,
      content: 'mock result',
    }),
  };
}

describe('ToolRegistry', () => {
  let registry: ToolRegistry;

  beforeEach(() => {
    registry = new ToolRegistry();
  });

  it('应能注册一个工具后查询到', () => {
    const tool = createMockTool('test_tool');
    registry.register(tool);

    expect(registry.has('test_tool')).toBe(true);
    expect(registry.get('test_tool')).toBe(tool);
    expect(registry.size).toBe(1);
  });

  it('应能注册多个工具后 getAll 返回全部', () => {
    registry.register(createMockTool('tool_a'));
    registry.register(createMockTool('tool_b'));
    registry.register(createMockTool('tool_c'));

    const all = registry.getAll();
    expect(all).toHaveLength(3);

    const names = all.map((t) => t.name);
    expect(names).toContain('tool_a');
    expect(names).toContain('tool_b');
    expect(names).toContain('tool_c');
    expect(registry.size).toBe(3);
  });

  it('查询不存在的工具应返回 undefined', () => {
    expect(registry.get('nonexistent')).toBeUndefined();
    expect(registry.has('nonexistent')).toBe(false);
  });

  it('重复注册同名工具应抛出错误', () => {
    registry.register(createMockTool('duplicate'));

    expect(() => registry.register(createMockTool('duplicate'))).toThrow(
      'Tool "duplicate" is already registered',
    );
  });

  it('getToolDefinitions 应输出符合 OpenAI 格式的定义', () => {
    registry.register(createMockTool('read_file', 'Read a file'));
    registry.register(createMockTool('write_file', 'Write a file'));

    const definitions = registry.getToolDefinitions();

    expect(definitions).toHaveLength(2);

    // 验证格式
    for (const def of definitions) {
      expect(def.type).toBe('function');
      expect(def.function).toBeDefined();
      expect(def.function.name).toBeTruthy();
      expect(def.function.description).toBeTruthy();
      expect(def.function.parameters).toBeDefined();
      expect(def.function.parameters.type).toBe('object');
    }

    expect(definitions[0].function.name).toBe('read_file');
    expect(definitions[0].function.description).toBe('Read a file');
    expect(definitions[1].function.name).toBe('write_file');
    expect(definitions[1].function.description).toBe('Write a file');
  });
});
