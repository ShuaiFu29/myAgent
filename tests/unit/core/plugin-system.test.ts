/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * plugin-system.ts 单元测试
 *
 * 覆盖：PluginManager loadPlugin / unloadAll / manifest 验证 / 工具注册 / 错误处理
 *
 * 注意：loadAll() 使用硬编码的 PLUGINS_DIR（~/.my-agent/plugins/），
 *       因此我们主要测试 loadPlugin()（接受任意路径）和其他公共方法。
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { PluginManager } from '../../../src/core/plugin-system.js';
import { ToolRegistry } from '../../../src/tools/registry.js';

describe('PluginManager', () => {
  let tempDir: string;
  let pluginsDir: string;
  let toolRegistry: ToolRegistry;
  let pluginManager: PluginManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-agent-test-plugins-'));
    pluginsDir = path.join(tempDir, 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });

    toolRegistry = new ToolRegistry();
    pluginManager = new PluginManager({
      toolRegistry,
      workingDir: tempDir,
    });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  /** 在 pluginsDir 下创建一个插件目录 */
  function createPlugin(
    name: string,
    manifest: Record<string, unknown>,
    entryContent?: string,
  ): string {
    const pluginDir = path.join(pluginsDir, name);
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );
    if (entryContent) {
      fs.writeFileSync(path.join(pluginDir, 'index.js'), entryContent, 'utf-8');
    }
    return pluginDir;
  }

  // ── loadPlugin ────────────────────────────────────────────────

  describe('loadPlugin', () => {
    it('应该加载带有静态工具声明的插件', async () => {
      const pluginDir = createPlugin('test-plugin', {
        name: 'test-plugin',
        version: '1.0.0',
        description: '测试插件',
        entry: 'index.js',
        tools: [
          {
            name: 'hello',
            description: '问候工具',
            parameters: { type: 'object', properties: { name: { type: 'string' } } },
            permissionLevel: 'safe',
          },
        ],
      });

      const loaded = await pluginManager.loadPlugin(pluginDir);

      expect(loaded.name).toBe('test-plugin');
      expect(loaded.version).toBe('1.0.0');
      expect(loaded.status).toBe('active');
      expect(loaded.tools).toHaveLength(1);
      expect(loaded.tools[0]).toBe('plugin__test-plugin__hello');
      // 工具应已注册到 ToolRegistry
      expect(toolRegistry.has('plugin__test-plugin__hello')).toBe(true);
    });

    it('应该加载无工具声明、仅有 systemPrompt 的插件', async () => {
      const pluginDir = createPlugin('prompt-plugin', {
        name: 'prompt-plugin',
        version: '1.0.0',
        entry: 'index.js',
        systemPrompt: '你有一个特殊工具可以使用。',
      });

      const loaded = await pluginManager.loadPlugin(pluginDir);

      expect(loaded.systemPrompt).toBe('你有一个特殊工具可以使用。');
      const prompts = pluginManager.getPluginSystemPrompts();
      expect(prompts).toContain('你有一个特殊工具可以使用。');
    });

    it('无入口文件时也能加载（仅静态工具）', async () => {
      const pluginDir = path.join(pluginsDir, 'static-only');
      fs.mkdirSync(pluginDir, { recursive: true });
      fs.writeFileSync(
        path.join(pluginDir, 'manifest.json'),
        JSON.stringify({
          name: 'static-only',
          version: '1.0.0',
          entry: 'index.js',
          tools: [{ name: 'foo', description: 'foo tool' }],
        }),
        'utf-8',
      );
      // 不创建 index.js

      const loaded = await pluginManager.loadPlugin(pluginDir);
      expect(loaded.status).toBe('active');
      expect(loaded.tools).toHaveLength(1);
    });

    it('缺少 manifest.json 时应抛出错误', async () => {
      const pluginDir = path.join(pluginsDir, 'no-manifest');
      fs.mkdirSync(pluginDir, { recursive: true });

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('缺少 manifest.json');
    });

    it('manifest JSON 语法错误时应抛出错误', async () => {
      const pluginDir = path.join(pluginsDir, 'bad-json');
      fs.mkdirSync(pluginDir, { recursive: true });
      fs.writeFileSync(path.join(pluginDir, 'manifest.json'), '{bad json!!', 'utf-8');

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow();
    });

    it('插件名称为空时应被拒绝', async () => {
      const pluginDir = createPlugin('empty-name', {
        name: '',
        version: '1.0.0',
      });

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('manifest.json 格式错误');
    });

    it('插件名包含大写字母时应被拒绝', async () => {
      const pluginDir = createPlugin('upper-case', {
        name: 'BadName',
        version: '1.0.0',
      });

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('manifest.json 格式错误');
    });

    it('插件名包含特殊字符时应被拒绝', async () => {
      const pluginDir = createPlugin('special-chars', {
        name: 'my plugin!',
        version: '1.0.0',
      });

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('manifest.json 格式错误');
    });

    it('版本号非 semver 格式时应被拒绝', async () => {
      const pluginDir = createPlugin('bad-version', {
        name: 'bad-version',
        version: 'latest',
      });

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('manifest.json 格式错误');
    });

    it('版本号缺少 patch 时应被拒绝', async () => {
      const pluginDir = createPlugin('bad-version2', {
        name: 'bad-version2',
        version: '1.0',
      });

      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('manifest.json 格式错误');
    });

    it('重复加载同名插件应抛出错误', async () => {
      const pluginDir = createPlugin('dup-plugin', {
        name: 'dup-plugin',
        version: '1.0.0',
        entry: 'index.js',
      });

      await pluginManager.loadPlugin(pluginDir);
      await expect(pluginManager.loadPlugin(pluginDir)).rejects.toThrow('已加载');
    });

    it('多个工具应全部注册', async () => {
      const pluginDir = createPlugin('multi-tools', {
        name: 'multi-tools',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          { name: 'tool-a', description: '工具 A' },
          { name: 'tool-b', description: '工具 B' },
          { name: 'tool-c', description: '工具 C' },
        ],
      });

      const loaded = await pluginManager.loadPlugin(pluginDir);

      expect(loaded.tools).toHaveLength(3);
      expect(toolRegistry.has('plugin__multi-tools__tool-a')).toBe(true);
      expect(toolRegistry.has('plugin__multi-tools__tool-b')).toBe(true);
      expect(toolRegistry.has('plugin__multi-tools__tool-c')).toBe(true);
    });
  });

  // ── unloadAll ─────────────────────────────────────────────────

  describe('unloadAll', () => {
    it('应该清空已加载插件列表', async () => {
      const pluginDir = createPlugin('plugin-x', {
        name: 'plugin-x',
        version: '1.0.0',
        entry: 'index.js',
      });
      await pluginManager.loadPlugin(pluginDir);

      expect(pluginManager.getLoadedPlugins()).toHaveLength(1);

      await pluginManager.unloadAll();

      expect(pluginManager.getLoadedPlugins()).toHaveLength(0);
    });

    it('多个插件全部卸载', async () => {
      const dirA = createPlugin('pa', { name: 'pa', version: '1.0.0', entry: 'index.js' });
      const dirB = createPlugin('pb', { name: 'pb', version: '2.0.0', entry: 'index.js' });
      await pluginManager.loadPlugin(dirA);
      await pluginManager.loadPlugin(dirB);

      expect(pluginManager.getLoadedPlugins()).toHaveLength(2);

      await pluginManager.unloadAll();

      expect(pluginManager.getLoadedPlugins()).toHaveLength(0);
    });
  });

  // ── 工具执行 ─────────────────────────────────────────────────

  describe('工具执行', () => {
    it('无 command 的工具应返回占位信息', async () => {
      const pluginDir = createPlugin('exec-test', {
        name: 'exec-test',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          {
            name: 'noop',
            description: '空操作',
            permissionLevel: 'safe',
          },
        ],
      });

      await pluginManager.loadPlugin(pluginDir);

      const tool = toolRegistry.get('plugin__exec-test__noop');
      expect(tool).toBeDefined();

      const result = await tool!.execute({ foo: 'bar' });
      expect(result.success).toBe(true);
      expect(result.content).toContain('exec-test');
      expect(result.content).toContain('noop');
    });

    it('带 command 模板的工具应执行 Shell 命令并插值参数', async () => {
      const pluginDir = createPlugin('cmd-test', {
        name: 'cmd-test',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          {
            name: 'echo',
            description: '回显工具',
            parameters: {
              type: 'object',
              properties: { message: { type: 'string' } },
            },
            command: 'echo {{message}}',
            permissionLevel: 'safe',
          },
        ],
      });

      await pluginManager.loadPlugin(pluginDir);

      const tool = toolRegistry.get('plugin__cmd-test__echo');
      expect(tool).toBeDefined();

      const result = await tool!.execute({ message: 'hello' });
      expect(result.success).toBe(true);
      expect(result.content.trim()).toBe('hello');
    });

    it('多参数模板应全部替换', async () => {
      const pluginDir = createPlugin('multi-param', {
        name: 'multi-param',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          {
            name: 'greet',
            description: '多参数工具',
            command: 'echo {{greeting}} {{name}}',
            permissionLevel: 'safe',
          },
        ],
      });

      await pluginManager.loadPlugin(pluginDir);

      const tool = toolRegistry.get('plugin__multi-param__greet');
      const result = await tool!.execute({ greeting: 'hi', name: 'world' });
      expect(result.success).toBe(true);
      expect(result.content.trim()).toBe('hi world');
    });

    it('命令执行失败应返回错误', async () => {
      const pluginDir = createPlugin('fail-cmd', {
        name: 'fail-cmd',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          {
            name: 'badcmd',
            description: '失败命令',
            command: 'nonexistent-command-xyz-12345',
            permissionLevel: 'safe',
          },
        ],
      });

      await pluginManager.loadPlugin(pluginDir);

      const tool = toolRegistry.get('plugin__fail-cmd__badcmd');
      const result = await tool!.execute({});
      expect(result.success).toBe(false);
      expect(result.content).toContain('命令执行失败');
    });
  });

  // ── 权限级别 ─────────────────────────────────────────────────

  describe('权限级别解析', () => {
    it('应正确映射 safe / moderate / dangerous', async () => {
      const pluginDir = createPlugin('perm-test', {
        name: 'perm-test',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          { name: 'safe-tool', description: 'safe', permissionLevel: 'safe' },
          { name: 'mod-tool', description: 'moderate', permissionLevel: 'moderate' },
          { name: 'danger-tool', description: 'dangerous', permissionLevel: 'dangerous' },
        ],
      });

      await pluginManager.loadPlugin(pluginDir);

      expect(toolRegistry.get('plugin__perm-test__safe-tool')?.permissionLevel).toBe('safe');
      expect(toolRegistry.get('plugin__perm-test__mod-tool')?.permissionLevel).toBe('moderate');
      expect(toolRegistry.get('plugin__perm-test__danger-tool')?.permissionLevel).toBe('dangerous');
    });

    it('未指定权限应默认为 safe', async () => {
      const pluginDir = createPlugin('default-perm', {
        name: 'default-perm',
        version: '1.0.0',
        entry: 'index.js',
        tools: [
          { name: 'no-perm', description: '无权限声明' },
        ],
      });

      await pluginManager.loadPlugin(pluginDir);

      expect(toolRegistry.get('plugin__default-perm__no-perm')?.permissionLevel).toBe('safe');
    });
  });

  // ── getPluginSystemPrompts ────────────────────────────────────

  describe('getPluginSystemPrompts', () => {
    it('无插件时返回空数组', () => {
      expect(pluginManager.getPluginSystemPrompts()).toEqual([]);
    });

    it('应该返回所有 active 插件的 systemPrompt', async () => {
      const dirA = createPlugin('sp-a', {
        name: 'sp-a',
        version: '1.0.0',
        entry: 'index.js',
        systemPrompt: 'Prompt A',
      });
      const dirB = createPlugin('sp-b', {
        name: 'sp-b',
        version: '1.0.0',
        entry: 'index.js',
        systemPrompt: 'Prompt B',
      });
      const dirC = createPlugin('sp-c', {
        name: 'sp-c',
        version: '1.0.0',
        entry: 'index.js',
        // 无 systemPrompt
      });

      await pluginManager.loadPlugin(dirA);
      await pluginManager.loadPlugin(dirB);
      await pluginManager.loadPlugin(dirC);

      const prompts = pluginManager.getPluginSystemPrompts();
      expect(prompts).toHaveLength(2);
      expect(prompts).toContain('Prompt A');
      expect(prompts).toContain('Prompt B');
    });
  });

  // ── getLoadedPlugins ──────────────────────────────────────────

  describe('getLoadedPlugins', () => {
    it('初始为空', () => {
      expect(pluginManager.getLoadedPlugins()).toEqual([]);
    });

    it('加载后应包含插件元信息', async () => {
      const pluginDir = createPlugin('info-test', {
        name: 'info-test',
        version: '3.2.1',
        description: '信息测试',
        entry: 'index.js',
      });

      await pluginManager.loadPlugin(pluginDir);

      const plugins = pluginManager.getLoadedPlugins();
      expect(plugins).toHaveLength(1);
      expect(plugins[0].name).toBe('info-test');
      expect(plugins[0].version).toBe('3.2.1');
      expect(plugins[0].description).toBe('信息测试');
      expect(plugins[0].status).toBe('active');
      expect(plugins[0].path).toBe(pluginDir);
    });
  });

  // ── getPluginsDir ─────────────────────────────────────────────

  describe('getPluginsDir', () => {
    it('应返回包含 plugins 的路径', () => {
      const dir = pluginManager.getPluginsDir();
      expect(dir).toContain('plugins');
      expect(dir).toContain('.my-agent');
    });
  });

  // ── initPluginsDir ────────────────────────────────────────────

  describe('initPluginsDir', () => {
    it('应返回插件目录路径', async () => {
      const dir = await pluginManager.initPluginsDir();
      expect(dir).toContain('plugins');
    });
  });
});
