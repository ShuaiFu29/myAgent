/**
 * SubCommandRegistry 单元测试
 */

import { describe, it, expect } from 'vitest';
import { SubCommandRegistry } from '../../../src/core/sub-commands.js';

describe('SubCommandRegistry', () => {
  it('注册和获取子命令', () => {
    const registry = new SubCommandRegistry();
    registry.register({
      name: 'hello',
      description: '打招呼',
      usage: '/run hello',
      buildPrompt: (args) => `hello ${args}`,
    });

    const cmd = registry.get('hello');
    expect(cmd).toBeDefined();
    expect(cmd!.name).toBe('hello');
    expect(cmd!.buildPrompt('world')).toBe('hello world');
  });

  it('未知子命令返回 undefined', () => {
    const registry = new SubCommandRegistry();
    expect(registry.get('unknown')).toBeUndefined();
    expect(registry.has('unknown')).toBe(false);
  });

  it('内置命令列表完整', () => {
    const registry = SubCommandRegistry.createBuiltins();
    const all = registry.getAll();
    expect(all.length).toBe(6);

    const names = all.map((c) => c.name);
    expect(names).toContain('review');
    expect(names).toContain('test');
    expect(names).toContain('explain');
    expect(names).toContain('fix');
    expect(names).toContain('refactor');
    expect(names).toContain('doc');
  });

  it('review 命令构建 prompt 包含文件路径', () => {
    const registry = SubCommandRegistry.createBuiltins();
    const cmd = registry.get('review')!;
    const prompt = cmd.buildPrompt('src/core/agent-loop.ts');
    expect(prompt).toContain('src/core/agent-loop.ts');
    expect(prompt).toContain('代码质量');
    expect(prompt).toContain('read_file');
  });

  it('review 命令无参数时提供通用提示', () => {
    const registry = SubCommandRegistry.createBuiltins();
    const cmd = registry.get('review')!;
    const prompt = cmd.buildPrompt('');
    expect(prompt).toContain('git_diff');
  });

  it('test 命令构建 prompt 包含文件路径', () => {
    const registry = SubCommandRegistry.createBuiltins();
    const cmd = registry.get('test')!;
    const prompt = cmd.buildPrompt('src/tools/git-status.ts');
    expect(prompt).toContain('src/tools/git-status.ts');
    expect(prompt).toContain('单元测试');
  });

  it('fix 命令构建 prompt 包含描述', () => {
    const registry = SubCommandRegistry.createBuiltins();
    const cmd = registry.get('fix')!;
    const prompt = cmd.buildPrompt('TypeScript 编译报错');
    expect(prompt).toContain('TypeScript 编译报错');
    expect(prompt).toContain('修复');
  });

  it('getAll 返回全部已注册命令', () => {
    const registry = new SubCommandRegistry();
    registry.register({ name: 'a', description: 'A', usage: '/run a', buildPrompt: () => '' });
    registry.register({ name: 'b', description: 'B', usage: '/run b', buildPrompt: () => '' });
    expect(registry.getAll().length).toBe(2);
  });

  it('has 正确检测子命令存在性', () => {
    const registry = SubCommandRegistry.createBuiltins();
    expect(registry.has('review')).toBe(true);
    expect(registry.has('nonexistent')).toBe(false);
  });
});
