/**
 * MCP Server 发现与注册
 *
 * 从配置文件读取 MCP Server 配置，支持：
 * 1. 全局配置：~/.my-claude-code/mcp.json
 * 2. 项目配置：.my-claude-code/mcp.json（项目目录下）
 *
 * 配置格式：
 * {
 *   "mcpServers": {
 *     "server-name": {
 *       "command": "npx",
 *       "args": ["-y", "@some/mcp-server"],
 *       "env": { "API_KEY": "xxx" }
 *     }
 *   }
 * }
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import type { MCPServerConfig } from './client.js';

/** MCP 配置文件结构 */
export interface MCPConfigFile {
  mcpServers?: Record<string, {
    command: string;
    args?: string[];
    env?: Record<string, string>;
    cwd?: string;
    /** 是否禁用此 Server */
    disabled?: boolean;
  }>;
}

/** 全局配置目录 */
const GLOBAL_CONFIG_DIR = path.join(os.homedir(), '.my-claude-code');
/** 全局 MCP 配置文件路径 */
const GLOBAL_MCP_CONFIG = path.join(GLOBAL_CONFIG_DIR, 'mcp.json');
/** 项目级配置目录名 */
const PROJECT_CONFIG_DIR = '.my-claude-code';
/** 项目级 MCP 配置文件名 */
const PROJECT_MCP_CONFIG = 'mcp.json';

/**
 * 读取并解析 JSON 配置文件
 */
async function readConfigFile(filePath: string): Promise<MCPConfigFile | null> {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content) as MCPConfigFile;
  } catch {
    return null;
  }
}

/**
 * 发现所有可用的 MCP Server 配置
 *
 * 合并全局配置和项目配置，项目配置优先级高于全局配置。
 *
 * @param workingDir - 当前工作目录（用于查找项目级配置）
 * @returns MCP Server 配置列表
 */
export async function discoverMCPServers(workingDir: string): Promise<MCPServerConfig[]> {
  const serverMap = new Map<string, MCPServerConfig>();

  // 1. 读取全局配置
  const globalConfig = await readConfigFile(GLOBAL_MCP_CONFIG);
  if (globalConfig?.mcpServers) {
    for (const [name, config] of Object.entries(globalConfig.mcpServers)) {
      if (config.disabled) continue;
      serverMap.set(name, {
        name,
        command: config.command,
        args: config.args,
        env: config.env,
        cwd: config.cwd,
      });
    }
  }

  // 2. 读取项目级配置（覆盖同名的全局配置）
  const projectConfigPath = path.join(workingDir, PROJECT_CONFIG_DIR, PROJECT_MCP_CONFIG);
  const projectConfig = await readConfigFile(projectConfigPath);
  if (projectConfig?.mcpServers) {
    for (const [name, config] of Object.entries(projectConfig.mcpServers)) {
      if (config.disabled) {
        // 项目级显式禁用，移除全局的
        serverMap.delete(name);
        continue;
      }
      serverMap.set(name, {
        name,
        command: config.command,
        args: config.args,
        env: config.env,
        cwd: config.cwd ?? workingDir,
      });
    }
  }

  return Array.from(serverMap.values());
}

/**
 * 确保全局 MCP 配置文件存在
 * 如果不存在，创建一个空的模板
 */
export async function ensureMCPConfigExists(): Promise<string> {
  try {
    await fs.mkdir(GLOBAL_CONFIG_DIR, { recursive: true });

    try {
      await fs.access(GLOBAL_MCP_CONFIG);
    } catch {
      // 文件不存在，创建模板
      const template: MCPConfigFile = {
        mcpServers: {},
      };
      await fs.writeFile(GLOBAL_MCP_CONFIG, JSON.stringify(template, null, 2) + '\n', 'utf-8');
    }
  } catch {
    // 创建失败不阻塞
  }

  return GLOBAL_MCP_CONFIG;
}

/**
 * 获取全局 MCP 配置文件路径
 */
export function getMCPConfigPath(): string {
  return GLOBAL_MCP_CONFIG;
}
