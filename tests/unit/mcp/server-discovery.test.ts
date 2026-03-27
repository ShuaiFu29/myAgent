import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { MCPServerDiscovery, MCPServerConfig } from '../../../src/mcp/server-discovery';

describe('MCPServerDiscovery', () => {
  let discovery: MCPServerDiscovery;
  let tempDir: string;

  beforeEach(() => {
    tempDir = path.join(process.cwd(), '.test-mcp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
    discovery = new MCPServerDiscovery([tempDir]);
  });

  afterEach(() => {
    discovery.clear();
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true });
    }
  });

  describe('初始化', () => {
    it('应该创建 MCPServerDiscovery 实例', () => {
      expect(discovery).toBeDefined();
    });

    it('应该初始化默认配置路径', () => {
      const defaultDiscovery = new MCPServerDiscovery();
      expect(defaultDiscovery).toBeDefined();
    });
  });

  describe('Server 发现', () => {
    it('应该发现 JSON 配置文件', async () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'node',
        args: ['server.js'],
      };

      const configPath = path.join(tempDir, 'test-server.json');
      fs.writeFileSync(configPath, JSON.stringify(config));

      const result = await discovery.discover();
      expect(result.servers.length).toBeGreaterThan(0);
    });

    it('应该返回发现结果', async () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'node',
      };

      const configPath = path.join(tempDir, 'test-server.json');
      fs.writeFileSync(configPath, JSON.stringify(config));

      const result = await discovery.discover();
      expect(result).toHaveProperty('servers');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('totalFound');
      expect(result).toHaveProperty('totalAvailable');
    });

    it('应该处理无效的配置文件', async () => {
      const configPath = path.join(tempDir, 'invalid.json');
      fs.writeFileSync(configPath, 'invalid json');

      const result = await discovery.discover();
      expect(result.servers).toBeDefined();
    });
  });

  describe('Server 管理', () => {
    it('应该添加自定义 Server', () => {
      const config: MCPServerConfig = {
        name: 'custom-server',
        command: 'custom-command',
      };

      const server = discovery.addServer(config);
      expect(server.id).toBe('custom-server');
      expect(server.name).toBe('custom-server');
    });

    it('应该获取所有 Server', () => {
      const config1: MCPServerConfig = {
        name: 'server-1',
        command: 'cmd1',
      };
      const config2: MCPServerConfig = {
        name: 'server-2',
        command: 'cmd2',
      };

      discovery.addServer(config1);
      discovery.addServer(config2);

      const servers = discovery.getServers();
      expect(servers.length).toBe(2);
    });

    it('应该获取指定 ID 的 Server', () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'test-cmd',
      };

      discovery.addServer(config);
      const server = discovery.getServer('test-server');
      expect(server).toBeDefined();
      expect(server?.name).toBe('test-server');
    });

    it('应该移除 Server', () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'test-cmd',
      };

      discovery.addServer(config);
      const removed = discovery.removeServer('test-server');
      expect(removed).toBe(true);
      expect(discovery.getServer('test-server')).toBeUndefined();
    });

    it('应该清空所有 Server', () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'test-cmd',
      };

      discovery.addServer(config);
      discovery.clear();
      expect(discovery.getServers().length).toBe(0);
    });
  });

  describe('Server 可用性', () => {
    it('应该获取可用的 Server', () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'node',
      };

      const server = discovery.addServer(config);
      server.available = true;

      const available = discovery.getAvailableServers();
      expect(available.length).toBeGreaterThan(0);
    });

    it('应该刷新 Server 可用性', async () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'node',
      };

      const server = discovery.addServer(config);
      const result = await discovery.refreshServerAvailability('test-server');
      expect(result).toBeDefined();
    });

    it('应该刷新所有 Server 可用性', async () => {
      const config1: MCPServerConfig = {
        name: 'server-1',
        command: 'node',
      };
      const config2: MCPServerConfig = {
        name: 'server-2',
        command: 'node',
      };

      discovery.addServer(config1);
      discovery.addServer(config2);

      await discovery.refreshAllAvailability();
      const servers = discovery.getServers();
      expect(servers.length).toBe(2);
    });
  });

  describe('统计信息', () => {
    it('应该获取发现统计', () => {
      const config1: MCPServerConfig = {
        name: 'server-1',
        command: 'cmd1',
      };
      const config2: MCPServerConfig = {
        name: 'server-2',
        command: 'cmd2',
      };

      const server1 = discovery.addServer(config1);
      const server2 = discovery.addServer(config2);
      server1.available = true;

      const stats = discovery.getStats();
      expect(stats.totalServers).toBe(2);
      expect(stats.availableServers).toBe(1);
      expect(stats.unavailableServers).toBe(1);
    });

    it('应该记录最后发现时间', async () => {
      const config: MCPServerConfig = {
        name: 'test-server',
        command: 'node',
      };

      const configPath = path.join(tempDir, 'test-server.json');
      fs.writeFileSync(configPath, JSON.stringify(config));

      const result = await discovery.discover();
      expect(result.timestamp).toBeGreaterThan(0);
    });
  });
});
