/**
 * MCP Discovery 单元测试
 *
 * 测试 MCP Server 配置文件的发现、合并、优先级逻辑。
 * 使用真实的临时文件系统进行测试。
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { discoverMCPServers, ensureMCPConfigExists, getMCPConfigPath } from '../../../src/mcp/discovery.js';
import type { MCPConfigFile } from '../../../src/mcp/discovery.js';

describe('MCP Discovery', () => {
  let tmpDir: string;

  beforeEach(async () => {
    // 每个测试创建独立的临时目录
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-discovery-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  /**
   * 在指定路径创建 MCP 配置文件
   */
  async function writeConfig(filePath: string, config: MCPConfigFile): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(config, null, 2), 'utf-8');
  }

  // ====== discoverMCPServers ======

  describe('discoverMCPServers', () => {
    it('无配置文件时应返回空数组', async () => {
      const servers = await discoverMCPServers(tmpDir);
      expect(servers).toEqual([]);
    });

    it('项目配置文件存在但 mcpServers 为空时返回空数组', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, { mcpServers: {} });

      const servers = await discoverMCPServers(tmpDir);
      expect(servers).toEqual([]);
    });

    it('应读取项目配置文件中的 Server', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, {
        mcpServers: {
          'my-server': {
            command: 'node',
            args: ['server.js'],
            env: { TOKEN: 'abc123' },
          },
        },
      });

      const servers = await discoverMCPServers(tmpDir);

      expect(servers).toHaveLength(1);
      expect(servers[0].name).toBe('my-server');
      expect(servers[0].command).toBe('node');
      expect(servers[0].args).toEqual(['server.js']);
      expect(servers[0].env).toEqual({ TOKEN: 'abc123' });
    });

    it('项目配置中的 Server 默认 cwd 为 workingDir', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, {
        mcpServers: {
          'local-server': {
            command: 'npx',
            args: ['-y', 'some-server'],
          },
        },
      });

      const servers = await discoverMCPServers(tmpDir);

      expect(servers[0].cwd).toBe(tmpDir);
    });

    it('项目配置中显式设置 cwd 时应优先使用', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, {
        mcpServers: {
          'custom-cwd': {
            command: 'node',
            cwd: '/custom/path',
          },
        },
      });

      const servers = await discoverMCPServers(tmpDir);

      expect(servers[0].cwd).toBe('/custom/path');
    });

    it('应过滤掉 disabled 的 Server', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, {
        mcpServers: {
          'active-server': {
            command: 'node',
            args: ['active.js'],
          },
          'disabled-server': {
            command: 'node',
            args: ['disabled.js'],
            disabled: true,
          },
        },
      });

      const servers = await discoverMCPServers(tmpDir);

      expect(servers).toHaveLength(1);
      expect(servers[0].name).toBe('active-server');
    });

    it('应正确解析多个 Server 配置', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, {
        mcpServers: {
          'server-a': { command: 'node', args: ['a.js'] },
          'server-b': { command: 'python', args: ['b.py'] },
          'server-c': { command: 'npx', args: ['-y', '@org/c'] },
        },
      });

      const servers = await discoverMCPServers(tmpDir);

      expect(servers).toHaveLength(3);
      const names = servers.map((s) => s.name);
      expect(names).toContain('server-a');
      expect(names).toContain('server-b');
      expect(names).toContain('server-c');
    });

    it('配置文件 JSON 格式错误时应返回空数组（不崩溃）', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await fs.mkdir(path.dirname(configPath), { recursive: true });
      await fs.writeFile(configPath, '{ invalid json }', 'utf-8');

      const servers = await discoverMCPServers(tmpDir);
      expect(servers).toEqual([]);
    });

    it('配置文件无 mcpServers 字段时应返回空数组', async () => {
      const configPath = path.join(tmpDir, '.my-claude-code', 'mcp.json');
      await writeConfig(configPath, {});

      const servers = await discoverMCPServers(tmpDir);
      expect(servers).toEqual([]);
    });
  });

  // ====== getMCPConfigPath ======

  describe('getMCPConfigPath', () => {
    it('应返回全局配置路径', () => {
      const configPath = getMCPConfigPath();
      expect(configPath).toContain('.my-claude-code');
      expect(configPath).toContain('mcp.json');
      expect(configPath).toContain(os.homedir());
    });
  });

  // ====== ensureMCPConfigExists ======

  describe('ensureMCPConfigExists', () => {
    it('应返回全局配置文件路径', async () => {
      const configPath = await ensureMCPConfigExists();
      expect(configPath).toContain('.my-claude-code');
      expect(configPath).toContain('mcp.json');
    });

    it('全局配置文件应存在（已创建或之前测试创建）', async () => {
      const configPath = await ensureMCPConfigExists();
      const stat = await fs.stat(configPath);
      expect(stat.isFile()).toBe(true);
    });

    it('创建的模板文件应是合法的 JSON', async () => {
      const configPath = await ensureMCPConfigExists();
      const content = await fs.readFile(configPath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed).toHaveProperty('mcpServers');
    });
  });
});
