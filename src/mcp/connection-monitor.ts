/* eslint-disable no-console */
/**
 * MCP 连接监控和自动恢复模块
 * 监控 MCP 连接状态，自动恢复失败连接
 */

/**
 * 连接状态枚举
 */
export enum ConnectionState {
  IDLE = 'idle',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  DISCONNECTING = 'disconnecting',
  DISCONNECTED = 'disconnected',
  ERROR = 'error',
  RECOVERING = 'recovering',
}

/**
 * 连接事件接口
 */
export interface ConnectionEvent {
  type: 'connected' | 'disconnected' | 'error' | 'recovering' | 'recovered';
  serverId: string;
  timestamp: number;
  error?: Error;
  attempt?: number;
}

/**
 * 连接配置接口
 */
export interface ConnectionConfig {
  serverId: string;
  maxRetries: number;
  retryDelay: number;
  retryBackoff: number;
  healthCheckInterval: number;
  healthCheckTimeout: number;
}

/**
 * 连接信息接口
 */
export interface ConnectionInfo {
  serverId: string;
  state: ConnectionState;
  connectedAt?: number;
  disconnectedAt?: number;
  lastHealthCheck?: number;
  failureCount: number;
  successCount: number;
  lastError?: Error;
}

/**
 * MCP 连接监控类
 */
export class MCPConnectionMonitor {
  private connections: Map<string, ConnectionInfo> = new Map();
  private configs: Map<string, ConnectionConfig> = new Map();
  private listeners: Map<string, Set<(event: ConnectionEvent) => void>> = new Map();
  private healthCheckTimers: Map<string, NodeJS.Timeout> = new Map();
  private recoveryTimers: Map<string, NodeJS.Timeout> = new Map();

  /**
   * 注册连接
   */
  public registerConnection(config: ConnectionConfig): ConnectionInfo {
    const info: ConnectionInfo = {
      serverId: config.serverId,
      state: ConnectionState.IDLE,
      failureCount: 0,
      successCount: 0,
    };

    this.connections.set(config.serverId, info);
    this.configs.set(config.serverId, config);

    return info;
  }

  /**
   * 注销连接
   */
  public unregisterConnection(serverId: string): boolean {
    this.stopHealthCheck(serverId);
    this.stopRecovery(serverId);
    this.connections.delete(serverId);
    this.configs.delete(serverId);
    return true;
  }

  /**
   * 获取连接信息
   */
  public getConnection(serverId: string): ConnectionInfo | undefined {
    return this.connections.get(serverId);
  }

  /**
   * 获取所有连接
   */
  public getAllConnections(): ConnectionInfo[] {
    return Array.from(this.connections.values());
  }

  /**
   * 标记连接已建立
   */
  public markConnected(serverId: string): boolean {
    const info = this.connections.get(serverId);
    if (!info) {
      return false;
    }

    info.state = ConnectionState.CONNECTED;
    info.connectedAt = Date.now();
    info.failureCount = 0;
    info.successCount++;

    this.emitEvent({
      type: 'connected',
      serverId,
      timestamp: Date.now(),
    });

    // 启动健康检查
    this.startHealthCheck(serverId);

    return true;
  }

  /**
   * 标记连接已断开
   */
  public markDisconnected(serverId: string): boolean {
    const info = this.connections.get(serverId);
    if (!info) {
      return false;
    }

    info.state = ConnectionState.DISCONNECTED;
    info.disconnectedAt = Date.now();

    this.emitEvent({
      type: 'disconnected',
      serverId,
      timestamp: Date.now(),
    });

    // 停止健康检查
    this.stopHealthCheck(serverId);

    return true;
  }

  /**
   * 标记连接错误
   */
  public markError(serverId: string, error: Error): boolean {
    const info = this.connections.get(serverId);
    if (!info) {
      return false;
    }

    info.failureCount++;
    info.lastError = error;

    // 只有在不是已经在恢复状态时，才设置为 ERROR
    if (info.state !== ConnectionState.RECOVERING) {
      info.state = ConnectionState.ERROR;
    }

    this.emitEvent({
      type: 'error',
      serverId,
      timestamp: Date.now(),
      error,
    });

    // 停止健康检查
    this.stopHealthCheck(serverId);

    // 尝试恢复连接
    this.attemptRecovery(serverId);

    return true;
  }

  /**
   * 尝试恢复连接
   */
  private attemptRecovery(serverId: string): void {
    const info = this.connections.get(serverId);
    const config = this.configs.get(serverId);

    if (!info || !config) {
      return;
    }

    // 如果已经在恢复中，不再尝试
    if (info.state === ConnectionState.RECOVERING) {
      return;
    }

    // 如果超过最大重试次数，停止尝试
    if (info.failureCount > config.maxRetries) {
      return;
    }

    // 计算延迟时间（指数退避）
    const delay = config.retryDelay * Math.pow(config.retryBackoff, info.failureCount - 1);

    this.emitEvent({
      type: 'recovering',
      serverId,
      timestamp: Date.now(),
      attempt: info.failureCount,
    });

    // 设置恢复定时器
    const timer = setTimeout(() => {
      const currentInfo = this.connections.get(serverId);
      if (currentInfo) {
        currentInfo.state = ConnectionState.RECOVERING;
      }

      this.emitEvent({
        type: 'recovered',
        serverId,
        timestamp: Date.now(),
      });
      this.recoveryTimers.delete(serverId);
    }, delay);

    this.recoveryTimers.set(serverId, timer);
  }

  /**
   * 停止恢复
   */
  private stopRecovery(serverId: string): void {
    const timer = this.recoveryTimers.get(serverId);
    if (timer) {
      clearTimeout(timer);
      this.recoveryTimers.delete(serverId);
    }
  }

  /**
   * 启动健康检查
   */
  private startHealthCheck(serverId: string): void {
    const config = this.configs.get(serverId);
    if (!config) {
      return;
    }

    // 停止现有的健康检查
    this.stopHealthCheck(serverId);

    // 启动新的健康检查
    const timer = setInterval(() => {
      this.performHealthCheck(serverId);
    }, config.healthCheckInterval);

    this.healthCheckTimers.set(serverId, timer);
  }

  /**
   * 停止健康检查
   */
  private stopHealthCheck(serverId: string): void {
    const timer = this.healthCheckTimers.get(serverId);
    if (timer) {
      clearInterval(timer);
      this.healthCheckTimers.delete(serverId);
    }
  }

  /**
   * 执行健康检查
   */
  private performHealthCheck(serverId: string): void {
    const info = this.connections.get(serverId);
    if (!info) {
      return;
    }

    info.lastHealthCheck = Date.now();

    // 这里可以添加实际的健康检查逻辑
    // 例如：发送 ping 命令、检查连接状态等
  }

  /**
   * 获取连接统计
   */
  public getStats(): {
    total: number;
    connected: number;
    disconnected: number;
    error: number;
    recovering: number;
    totalFailures: number;
    totalSuccesses: number;
  } {
    const connections = Array.from(this.connections.values());
    const totalFailures = connections.reduce((sum, c) => sum + c.failureCount, 0);
    const totalSuccesses = connections.reduce((sum, c) => sum + c.successCount, 0);

    return {
      total: connections.length,
      connected: connections.filter(c => c.state === ConnectionState.CONNECTED).length,
      disconnected: connections.filter(c => c.state === ConnectionState.DISCONNECTED).length,
      error: connections.filter(c => c.state === ConnectionState.ERROR).length,
      recovering: connections.filter(c => c.state === ConnectionState.RECOVERING).length,
      totalFailures,
      totalSuccesses,
    };
  }

  /**
   * 监听事件
   */
  public on(eventType: string, listener: (event: ConnectionEvent) => void): void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(listener);
  }

  /**
   * 取消监听事件
   */
  public off(eventType: string, listener: (event: ConnectionEvent) => void): void {
    const listeners = this.listeners.get(eventType);
    if (listeners) {
      listeners.delete(listener);
    }
  }

  /**
   * 触发事件
   */
  private emitEvent(event: ConnectionEvent): void {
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
   * 清空所有连接
   */
  public clear(): void {
    // 停止所有定时器
    for (const serverId of this.connections.keys()) {
      this.stopHealthCheck(serverId);
      this.stopRecovery(serverId);
    }

    this.connections.clear();
    this.configs.clear();
    this.listeners.clear();
  }

  /**
   * 获取连接摘要
   */
  public getSummary(): {
    totalConnections: number;
    activeConnections: number;
    failedConnections: number;
    connections: Array<{
      serverId: string;
      state: ConnectionState;
      failureCount: number;
      successCount: number;
    }>;
  } {
    const connections = Array.from(this.connections.values());
    return {
      totalConnections: connections.length,
      activeConnections: connections.filter(c => c.state === ConnectionState.CONNECTED).length,
      failedConnections: connections.filter(c => c.state === ConnectionState.ERROR).length,
      connections: connections.map(c => ({
        serverId: c.serverId,
        state: c.state,
        failureCount: c.failureCount,
        successCount: c.successCount,
      })),
    };
  }
}
