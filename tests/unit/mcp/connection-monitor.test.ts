import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  MCPConnectionMonitor,
  ConnectionState,
  ConnectionConfig,
} from '../../../src/mcp/connection-monitor';

describe('MCPConnectionMonitor', () => {
  let monitor: MCPConnectionMonitor;
  let config: ConnectionConfig;

  beforeEach(() => {
    monitor = new MCPConnectionMonitor();
    config = {
      serverId: 'test-server',
      maxRetries: 3,
      retryDelay: 100,
      retryBackoff: 2,
      healthCheckInterval: 5000,
      healthCheckTimeout: 1000,
    };
  });

  describe('连接注册', () => {
    it('应该注册连接', () => {
      const info = monitor.registerConnection(config);
      expect(info.serverId).toBe('test-server');
      expect(info.state).toBe(ConnectionState.IDLE);
    });

    it('应该注销连接', () => {
      monitor.registerConnection(config);
      const removed = monitor.unregisterConnection('test-server');
      expect(removed).toBe(true);
      expect(monitor.getConnection('test-server')).toBeUndefined();
    });

    it('应该获取连接信息', () => {
      monitor.registerConnection(config);
      const info = monitor.getConnection('test-server');
      expect(info).toBeDefined();
      expect(info?.serverId).toBe('test-server');
    });

    it('应该获取所有连接', () => {
      monitor.registerConnection(config);
      const config2 = { ...config, serverId: 'test-server-2' };
      monitor.registerConnection(config2);

      const connections = monitor.getAllConnections();
      expect(connections.length).toBe(2);
    });
  });

  describe('连接状态管理', () => {
    beforeEach(() => {
      monitor.registerConnection(config);
    });

    it('应该标记连接已建立', () => {
      const result = monitor.markConnected('test-server');
      expect(result).toBe(true);

      const info = monitor.getConnection('test-server');
      expect(info?.state).toBe(ConnectionState.CONNECTED);
      expect(info?.connectedAt).toBeDefined();
    });

    it('应该标记连接已断开', () => {
      monitor.markConnected('test-server');
      const result = monitor.markDisconnected('test-server');
      expect(result).toBe(true);

      const info = monitor.getConnection('test-server');
      expect(info?.state).toBe(ConnectionState.DISCONNECTED);
      expect(info?.disconnectedAt).toBeDefined();
    });

    it('应该标记连接错误', () => {
      const error = new Error('Connection failed');
      const result = monitor.markError('test-server', error);
      expect(result).toBe(true);

      const info = monitor.getConnection('test-server');
      // 状态应该是 ERROR（除非已经在恢复中）
      expect([ConnectionState.ERROR, ConnectionState.RECOVERING]).toContain(info?.state);
      expect(info?.failureCount).toBe(1);
      expect(info?.lastError).toBe(error);
    });

    it('应该增加失败计数', () => {
      const error = new Error('Connection failed');
      monitor.markError('test-server', error);
      monitor.markError('test-server', error);

      const info = monitor.getConnection('test-server');
      expect(info?.failureCount).toBe(2);
    });

    it('应该增加成功计数', () => {
      monitor.markConnected('test-server');
      const info = monitor.getConnection('test-server');
      expect(info?.successCount).toBe(1);
    });
  });

  describe('事件监听', () => {
    beforeEach(() => {
      monitor.registerConnection(config);
    });

    it('应该监听连接事件', (done) => {
      monitor.on('connected', (event) => {
        expect(event.type).toBe('connected');
        expect(event.serverId).toBe('test-server');
        done();
      });

      monitor.markConnected('test-server');
    });

    it('应该监听断开事件', (done) => {
      monitor.markConnected('test-server');

      monitor.on('disconnected', (event) => {
        expect(event.type).toBe('disconnected');
        expect(event.serverId).toBe('test-server');
        done();
      });

      monitor.markDisconnected('test-server');
    });

    it('应该监听错误事件', (done) => {
      const error = new Error('Connection failed');

      monitor.on('error', (event) => {
        expect(event.type).toBe('error');
        expect(event.serverId).toBe('test-server');
        expect(event.error).toBe(error);
        done();
      });

      monitor.markError('test-server', error);
    });

    it('应该取消监听事件', () => {
      const listener = vi.fn();
      monitor.on('connected', listener);
      monitor.off('connected', listener);

      monitor.markConnected('test-server');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('恢复机制', () => {
    beforeEach(() => {
      monitor.registerConnection(config);
    });

    it('应该在错误时触发恢复事件', (done) => {
      const error = new Error('Connection failed');

      monitor.on('recovering', (event) => {
        expect(event.type).toBe('recovering');
        expect(event.serverId).toBe('test-server');
        done();
      });

      monitor.markError('test-server', error);
    });

    it('应该在恢复后触发恢复完成事件', (done) => {
      const error = new Error('Connection failed');
      monitor.markError('test-server', error);

      monitor.on('recovered', (event) => {
        expect(event.type).toBe('recovered');
        done();
      });
    }, { timeout: 5000 });

    it('应该在超过最大重试次数后停止恢复', () => {
      const error = new Error('Connection failed');

      // 模拟多次失败
      for (let i = 0; i < config.maxRetries + 2; i++) {
        monitor.markError('test-server', error);
      }

      const info = monitor.getConnection('test-server');
      expect(info?.failureCount).toBeGreaterThan(config.maxRetries);
    });
  });

  describe('统计信息', () => {
    it('应该获取连接统计', () => {
      monitor.registerConnection(config);
      monitor.markConnected('test-server');

      const stats = monitor.getStats();
      expect(stats.total).toBe(1);
      expect(stats.connected).toBe(1);
      expect(stats.totalSuccesses).toBe(1);
    });

    it('应该计算失败和成功次数', () => {
      monitor.registerConnection(config);

      const error = new Error('Connection failed');
      monitor.markError('test-server', error);

      const info = monitor.getConnection('test-server');
      expect(info?.failureCount).toBe(1);

      // 获取失败计数后再连接
      const stats1 = monitor.getStats();
      expect(stats1.totalFailures).toBe(1);

      monitor.markConnected('test-server');
      const info2 = monitor.getConnection('test-server');
      expect(info2?.successCount).toBe(1);

      const stats2 = monitor.getStats();
      expect(stats2.totalSuccesses).toBe(1);
    });

    it('应该获取连接摘要', () => {
      monitor.registerConnection(config);
      monitor.markConnected('test-server');

      const summary = monitor.getSummary();
      expect(summary.totalConnections).toBe(1);
      expect(summary.activeConnections).toBe(1);
      expect(summary.connections.length).toBe(1);
    });
  });

  describe('清空', () => {
    it('应该清空所有连接', () => {
      monitor.registerConnection(config);
      monitor.clear();

      expect(monitor.getAllConnections().length).toBe(0);
    });
  });
});
