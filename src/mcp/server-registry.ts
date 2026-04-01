/* eslint-disable no-console */
/**
 * MCP Server 注册表
 * 管理 MCP Server 的生命周期和查询
 */

import { MCPServerInfo } from './server-discovery';

/**
 * Server 状态枚举
 */
export enum ServerStatus {
  IDLE = 'idle',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  DISCONNECTING = 'disconnecting',
  DISCONNECTED = 'disconnected',
  ERROR = 'error',
}

/**
 * Server 实例接口
 */
export interface ServerInstance extends MCPServerInfo {
  status: ServerStatus;
  connectedAt?: number;
  disconnectedAt?: number;
  errorMessage?: string;
  connectionAttempts: number;
  lastConnectionError?: Error;
}

/**
 * Server 事件接口
 */
export interface ServerEvent {
  type: 'connected' | 'disconnected' | 'error' | 'status-changed';
  serverId: string;
  timestamp: number;
  data?: unknown;
}

/**
 * MCP Server 注册表类
 */
export class MCPServerRegistry {
  private servers: Map<string, ServerInstance> = new Map();
  private listeners: Map<string, Set<(event: ServerEvent) => void>> = new Map();

  /**
   * 注册 Server
   */
  public registerServer(config: MCPServerInfo): ServerInstance {
    const instance: ServerInstance = {
      ...config,
      status: ServerStatus.IDLE,
      connectionAttempts: 0,
    };

    this.servers.set(config.id, instance);
    return instance;
  }

  /**
   * 注销 Server
   */
  public unregisterServer(id: string): boolean {
    return this.servers.delete(id);
  }

  /**
   * 获取 Server
   */
  public getServer(id: string): ServerInstance | undefined {
    return this.servers.get(id);
  }

  /**
   * 获取所有 Server
   */
  public getAllServers(): ServerInstance[] {
    return Array.from(this.servers.values());
  }

  /**
   * 获取指定状态的 Server
   */
  public getServersByStatus(status: ServerStatus): ServerInstance[] {
    return Array.from(this.servers.values()).filter(s => s.status === status);
  }

  /**
   * 更新 Server 状态
   */
  public updateServerStatus(id: string, status: ServerStatus, data?: Record<string, unknown>): boolean {
    const server = this.servers.get(id);
    if (!server) {
      return false;
    }

    const oldStatus = server.status;
    server.status = status;

    if (status === ServerStatus.CONNECTED) {
      server.connectedAt = Date.now();
      server.connectionAttempts = 0;
    } else if (status === ServerStatus.DISCONNECTED) {
      server.disconnectedAt = Date.now();
    } else if (status === ServerStatus.ERROR) {
      server.errorMessage = data?.message as string | undefined;
      server.lastConnectionError = data?.error as Error | undefined;
      server.connectionAttempts++;
    }

    // 触发事件
    this.emitEvent({
      type: 'status-changed',
      serverId: id,
      timestamp: Date.now(),
      data: { oldStatus, newStatus: status },
    });

    return true;
  }

  /**
   * 标记 Server 已连接
   */
  public markConnected(id: string): boolean {
    return this.updateServerStatus(id, ServerStatus.CONNECTED);
  }

  /**
   * 标记 Server 已断开
   */
  public markDisconnected(id: string): boolean {
    return this.updateServerStatus(id, ServerStatus.DISCONNECTED);
  }

  /**
   * 标记 Server 错误
   */
  public markError(id: string, error: Error): boolean {
    return this.updateServerStatus(id, ServerStatus.ERROR, { error, message: error.message });
  }

  /**
   * 获取连接统计
   */
  public getConnectionStats(): {
    total: number;
    connected: number;
    disconnected: number;
    connecting: number;
    error: number;
  } {
    const servers = Array.from(this.servers.values());
    return {
      total: servers.length,
      connected: servers.filter(s => s.status === ServerStatus.CONNECTED).length,
      disconnected: servers.filter(s => s.status === ServerStatus.DISCONNECTED).length,
      connecting: servers.filter(s => s.status === ServerStatus.CONNECTING).length,
      error: servers.filter(s => s.status === ServerStatus.ERROR).length,
    };
  }

  /**
   * 监听事件
   */
  public on(eventType: string, listener: (event: ServerEvent) => void): void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(listener);
  }

  /**
   * 取消监听事件
   */
  public off(eventType: string, listener: (event: ServerEvent) => void): void {
    const listeners = this.listeners.get(eventType);
    if (listeners) {
      listeners.delete(listener);
    }
  }

  /**
   * 触发事件
   */
  private emitEvent(event: ServerEvent): void {
    const listeners = this.listeners.get(event.type);
    if (listeners) {
      listeners.forEach(listener => {
        try {
          listener(event);
        } catch (error) {
          console.error(`Error in event listener for ${event.type}:`, error);
        }
      });
    }
  }

  /**
   * 清空所有 Server
   */
  public clear(): void {
    this.servers.clear();
    this.listeners.clear();
  }

  /**
   * 获取 Server 信息摘要
   */
  public getSummary(): {
    totalServers: number;
    connectedServers: number;
    disconnectedServers: number;
    errorServers: number;
    servers: Array<{
      id: string;
      name: string;
      status: ServerStatus;
      available: boolean;
    }>;
  } {
    const servers = Array.from(this.servers.values());
    return {
      totalServers: servers.length,
      connectedServers: servers.filter(s => s.status === ServerStatus.CONNECTED).length,
      disconnectedServers: servers.filter(s => s.status === ServerStatus.DISCONNECTED).length,
      errorServers: servers.filter(s => s.status === ServerStatus.ERROR).length,
      servers: servers.map(s => ({
        id: s.id,
        name: s.name,
        status: s.status,
        available: s.available,
      })),
    };
  }
}
