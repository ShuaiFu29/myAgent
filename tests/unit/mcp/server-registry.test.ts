import { describe, it, expect, beforeEach } from 'vitest';
import { MCPServerRegistry, ServerStatus } from '../../../src/mcp/server-registry';
import { MCPServerInfo } from '../../../src/mcp/server-discovery';

describe('MCPServerRegistry', () => {
  let registry: MCPServerRegistry;

  beforeEach(() => {
    registry = new MCPServerRegistry();
  });

  describe('初始化', () => {
    it('应该创建 MCPServerRegistry 实例', () => {
      expect(registry).toBeDefined();
    });
  });

  describe('Server 注册', () => {
    it('应该注册 Server', () => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };

      const instance = registry.registerServer(config);
      expect(instance.id).toBe('test-server');
      expect(instance.status).toBe(ServerStatus.IDLE);
    });

    it('应该注销 Server', () => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };

      registry.registerServer(config);
      const removed = registry.unregisterServer('test-server');
      expect(removed).toBe(true);
    });

    it('应该获取 Server', () => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };

      registry.registerServer(config);
      const server = registry.getServer('test-server');
      expect(server).toBeDefined();
      expect(server?.name).toBe('Test Server');
    });

    it('应该获取所有 Server', () => {
      const config1: MCPServerInfo = {
        id: 'server-1',
        name: 'Server 1',
        command: 'cmd1',
        path: '/path/1',
        available: true,
        lastChecked: Date.now(),
      };
      const config2: MCPServerInfo = {
        id: 'server-2',
        name: 'Server 2',
        command: 'cmd2',
        path: '/path/2',
        available: true,
        lastChecked: Date.now(),
      };

      registry.registerServer(config1);
      registry.registerServer(config2);

      const servers = registry.getAllServers();
      expect(servers.length).toBe(2);
    });
  });

  describe('Server 状态管理', () => {
    beforeEach(() => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };
      registry.registerServer(config);
    });

    it('应该更新 Server 状态', () => {
      const result = registry.updateServerStatus('test-server', ServerStatus.CONNECTED);
      expect(result).toBe(true);

      const server = registry.getServer('test-server');
      expect(server?.status).toBe(ServerStatus.CONNECTED);
    });

    it('应该标记 Server 已连接', () => {
      registry.markConnected('test-server');
      const server = registry.getServer('test-server');
      expect(server?.status).toBe(ServerStatus.CONNECTED);
      expect(server?.connectedAt).toBeDefined();
    });

    it('应该标记 Server 已断开', () => {
      registry.markDisconnected('test-server');
      const server = registry.getServer('test-server');
      expect(server?.status).toBe(ServerStatus.DISCONNECTED);
      expect(server?.disconnectedAt).toBeDefined();
    });

    it('应该标记 Server 错误', () => {
      const error = new Error('Connection failed');
      registry.markError('test-server', error);
      const server = registry.getServer('test-server');
      expect(server?.status).toBe(ServerStatus.ERROR);
      expect(server?.errorMessage).toBe('Connection failed');
      expect(server?.connectionAttempts).toBe(1);
    });

    it('应该获取指定状态的 Server', () => {
      registry.markConnected('test-server');
      const connected = registry.getServersByStatus(ServerStatus.CONNECTED);
      expect(connected.length).toBe(1);
      expect(connected[0].id).toBe('test-server');
    });
  });

  describe('事件监听', () => {
    beforeEach(() => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };
      registry.registerServer(config);
    });

    it('应该监听状态变化事件', (done) => {
      registry.on('status-changed', (event) => {
        expect(event.type).toBe('status-changed');
        expect(event.serverId).toBe('test-server');
        done();
      });

      registry.markConnected('test-server');
    });

    it('应该取消监听事件', () => {
      const listener = vi.fn();
      registry.on('status-changed', listener);
      registry.off('status-changed', listener);

      registry.markConnected('test-server');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('统计信息', () => {
    it('应该获取连接统计', () => {
      const config1: MCPServerInfo = {
        id: 'server-1',
        name: 'Server 1',
        command: 'cmd1',
        path: '/path/1',
        available: true,
        lastChecked: Date.now(),
      };
      const config2: MCPServerInfo = {
        id: 'server-2',
        name: 'Server 2',
        command: 'cmd2',
        path: '/path/2',
        available: true,
        lastChecked: Date.now(),
      };

      registry.registerServer(config1);
      registry.registerServer(config2);

      registry.markConnected('server-1');
      registry.markDisconnected('server-2');

      const stats = registry.getConnectionStats();
      expect(stats.total).toBe(2);
      expect(stats.connected).toBe(1);
      expect(stats.disconnected).toBe(1);
    });

    it('应该获取 Server 摘要', () => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };

      registry.registerServer(config);
      const summary = registry.getSummary();

      expect(summary.totalServers).toBe(1);
      expect(summary.servers.length).toBe(1);
      expect(summary.servers[0].id).toBe('test-server');
    });
  });

  describe('清空', () => {
    it('应该清空所有 Server', () => {
      const config: MCPServerInfo = {
        id: 'test-server',
        name: 'Test Server',
        command: 'test-cmd',
        path: '/path/to/config',
        available: true,
        lastChecked: Date.now(),
      };

      registry.registerServer(config);
      registry.clear();

      expect(registry.getAllServers().length).toBe(0);
    });
  });
});
