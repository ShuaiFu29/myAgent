/* eslint-disable no-console */
/**
 * MCP Server 发现模块
 * 自动扫描、发现和管理 MCP Server
 */

import * as fs from 'fs';
import * as path from 'path';

/**
 * MCP Server 配置接口
 */
export interface MCPServerConfig {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  timeout?: number;
  retryCount?: number;
}

/**
 * MCP Server 信息接口
 */
export interface MCPServerInfo extends MCPServerConfig {
  id: string;
  path: string;
  available: boolean;
  lastChecked: number;
  version?: string;
  description?: string;
}

/**
 * Server 发现结果接口
 */
export interface DiscoveryResult {
  servers: MCPServerInfo[];
  timestamp: number;
  totalFound: number;
  totalAvailable: number;
}

/**
 * MCP Server 发现类
 */
export class MCPServerDiscovery {
  private servers: Map<string, MCPServerInfo> = new Map();
  private configPaths: string[] = [];
  private lastDiscoveryTime: number = 0;
  // 发现间隔（5 分钟），供后续定时刷新功能使用
  // private discoveryInterval: number = 5 * 60 * 1000;

  constructor(configPaths?: string[]) {
    if (configPaths) {
      this.configPaths = configPaths;
    } else {
      this.initializeDefaultPaths();
    }
  }

  /**
   * 初始化默认配置路径
   */
  private initializeDefaultPaths(): void {
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    const configDir = process.env.XDG_CONFIG_HOME || path.join(homeDir, '.config');

    this.configPaths = [
      path.join(configDir, 'mcp'),
      path.join(homeDir, '.mcp'),
      path.join(process.cwd(), '.mcp'),
      '/etc/mcp',
    ];
  }

  /**
   * 发现所有 MCP Server
   */
  public async discover(): Promise<DiscoveryResult> {
    const servers: MCPServerInfo[] = [];

    for (const configPath of this.configPaths) {
      if (fs.existsSync(configPath)) {
        const foundServers = await this.discoverInPath(configPath);
        servers.push(...foundServers);
      }
    }

    // 更新缓存
    servers.forEach(server => {
      this.servers.set(server.id, server);
    });

    this.lastDiscoveryTime = Date.now();

    return {
      servers,
      timestamp: this.lastDiscoveryTime,
      totalFound: servers.length,
      totalAvailable: servers.filter(s => s.available).length,
    };
  }

  /**
   * 在指定路径发现 Server
   */
  private async discoverInPath(configPath: string): Promise<MCPServerInfo[]> {
    const servers: MCPServerInfo[] = [];

    try {
      const entries = fs.readdirSync(configPath, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isFile() && (entry.name.endsWith('.json') || entry.name.endsWith('.yaml'))) {
          const filePath = path.join(configPath, entry.name);
          const server = await this.loadServerConfig(filePath);
          if (server) {
            servers.push(server);
          }
        } else if (entry.isDirectory()) {
          const configFile = path.join(configPath, entry.name, 'config.json');
          if (fs.existsSync(configFile)) {
            const server = await this.loadServerConfig(configFile);
            if (server) {
              servers.push(server);
            }
          }
        }
      }
    } catch (error) {
      console.error(`Error discovering servers in ${configPath}:`, error);
    }

    return servers;
  }

  /**
   * 加载 Server 配置
   */
  private async loadServerConfig(filePath: string): Promise<MCPServerInfo | null> {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      const config = JSON.parse(content) as MCPServerConfig;

      const id = path.basename(filePath, path.extname(filePath));
      const available = await this.checkServerAvailability(config);

      return {
        ...config,
        id,
        path: filePath,
        available,
        lastChecked: Date.now(),
      };
    } catch (error) {
      console.error(`Error loading server config from ${filePath}:`, error);
      return null;
    }
  }

  /**
   * 检查 Server 可用性
   */
  private async checkServerAvailability(config: MCPServerConfig): Promise<boolean> {
    try {
      // 检查命令是否存在
      const command = config.command;
      const timeout = config.timeout || 5000;

      // 简单的可用性检查：检查命令是否可执行
      return await this.isCommandAvailable(command, timeout);
    } catch (error) {
      return false;
    }
  }

  /**
   * 检查命令是否可用
   */
  private async isCommandAvailable(command: string, timeout: number): Promise<boolean> {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        resolve(false);
      }, timeout);

      try {
        // 尝试执行命令的帮助选项
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { execSync } = require('child_process');
        try {
          execSync(`${command} --version`, { timeout, stdio: 'pipe' });
          clearTimeout(timer);
          resolve(true);
        } catch {
          clearTimeout(timer);
          resolve(false);
        }
      } catch {
        clearTimeout(timer);
        resolve(false);
      }
    });
  }

  /**
   * 获取所有已发现的 Server
   */
  public getServers(): MCPServerInfo[] {
    return Array.from(this.servers.values());
  }

  /**
   * 获取指定 ID 的 Server
   */
  public getServer(id: string): MCPServerInfo | undefined {
    return this.servers.get(id);
  }

  /**
   * 获取可用的 Server
   */
  public getAvailableServers(): MCPServerInfo[] {
    return Array.from(this.servers.values()).filter(s => s.available);
  }

  /**
   * 刷新 Server 可用性
   */
  public async refreshServerAvailability(id: string): Promise<boolean> {
    const server = this.servers.get(id);
    if (!server) {
      return false;
    }

    const available = await this.checkServerAvailability(server);
    server.available = available;
    server.lastChecked = Date.now();

    return available;
  }

  /**
   * 刷新所有 Server 可用性
   */
  public async refreshAllAvailability(): Promise<void> {
    const promises = Array.from(this.servers.keys()).map(id =>
      this.refreshServerAvailability(id)
    );
    await Promise.all(promises);
  }

  /**
   * 添加自定义 Server
   */
  public addServer(config: MCPServerConfig): MCPServerInfo {
    const id = config.name.toLowerCase().replace(/\s+/g, '-');
    const server: MCPServerInfo = {
      ...config,
      id,
      path: '',
      available: false,
      lastChecked: Date.now(),
    };

    this.servers.set(id, server);
    return server;
  }

  /**
   * 移除 Server
   */
  public removeServer(id: string): boolean {
    return this.servers.delete(id);
  }

  /**
   * 清空所有 Server
   */
  public clear(): void {
    this.servers.clear();
  }

  /**
   * 获取发现统计
   */
  public getStats(): {
    totalServers: number;
    availableServers: number;
    unavailableServers: number;
    lastDiscoveryTime: number;
  } {
    const servers = Array.from(this.servers.values());
    const available = servers.filter(s => s.available).length;

    return {
      totalServers: servers.length,
      availableServers: available,
      unavailableServers: servers.length - available,
      lastDiscoveryTime: this.lastDiscoveryTime,
    };
  }
}
