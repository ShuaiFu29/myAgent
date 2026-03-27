import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

/**
 * 记忆文件大小超限错误
 */
export class MemorySizeLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MemorySizeLimitError';
  }
}

/**
 * 记忆文件大小信息
 */
export interface MemorySizeInfo {
  filePath: string;
  sizeBytes: number;
  status: 'ok' | 'warn' | 'limit';
}

/**
 * 记忆管理器配置
 */
export interface MemoryManagerOptions {
  /** 全局配置目录（默认 ~/.my-claude-code/） */
  globalDir?: string;
  /** 项目工作目录 */
  workingDir: string;
}

/**
 * 记忆管理器
 *
 * 用于管理跨对话的项目知识和用户偏好。
 * 支持全局记忆（所有项目通用）和项目级记忆（项目特定）。
 */
export class MemoryManager {
  private globalDir: string;
  private workingDir: string;

  constructor(options: MemoryManagerOptions) {
    this.globalDir =
      options.globalDir || path.join(os.homedir(), '.my-claude-code');
    this.workingDir = options.workingDir;
  }

  /**
   * 加载所有记忆内容（全局 + 项目）
   * 返回合并后的字符串，用于注入 System Prompt
   */
  async loadMemory(): Promise<string | null> {
    const globalMemory = await this.getGlobalMemory();
    const projectMemory = await this.getProjectMemory();

    if (!globalMemory && !projectMemory) {
      return null;
    }

    let result = '';

    if (projectMemory) {
      result += '## 项目记忆（MEMORY.md）\n\n';
      result += '以下是用户维护的项目级持久知识，你应始终遵循：\n\n';
      result += '---\n';
      result += projectMemory;
      result += '\n---\n\n';
    }

    if (globalMemory) {
      result += '## 全局偏好\n\n';
      result += '以下是用户的通用偏好：\n\n';
      result += '---\n';
      result += globalMemory;
      result += '\n---\n';
    }

    return result.trim();
  }

  /**
   * 获取全局记忆内容
   */
  async getGlobalMemory(): Promise<string | null> {
    const filePath = this.getGlobalMemoryPath();
    return this.readMemoryFile(filePath);
  }

  /**
   * 获取项目记忆内容
   */
  async getProjectMemory(): Promise<string | null> {
    const filePath = this.getProjectMemoryPath();
    return this.readMemoryFile(filePath);
  }

  /**
   * 追加内容到项目记忆
   */
  async appendToProjectMemory(content: string): Promise<void> {
    const filePath = this.getProjectMemoryPath();
    await this.appendToMemoryFile(filePath, content);
  }

  /**
   * 追加内容到全局记忆
   */
  async appendToGlobalMemory(content: string): Promise<void> {
    const filePath = this.getGlobalMemoryPath();
    await this.appendToMemoryFile(filePath, content);
  }

  /**
   * 确保 MEMORY.md 文件存在（不存在则创建模板）
   */
  async ensureMemoryFiles(): Promise<void> {
    const globalPath = this.getGlobalMemoryPath();
    const projectPath = this.getProjectMemoryPath();

    // 确保全局目录存在
    await fs.mkdir(this.globalDir, { recursive: true });

    // 创建全局 MEMORY.md（如果不存在）
    try {
      await fs.access(globalPath);
    } catch {
      await fs.writeFile(globalPath, this.getMemoryTemplate(), 'utf-8');
    }

    // 确保项目目录存在
    const projectMemoryDir = path.dirname(projectPath);
    await fs.mkdir(projectMemoryDir, { recursive: true });

    // 创建项目 MEMORY.md（如果不存在）
    try {
      await fs.access(projectPath);
    } catch {
      await fs.writeFile(projectPath, this.getMemoryTemplate(), 'utf-8');
    }
  }

  /**
   * 获取全局记忆文件路径
   */
  getGlobalMemoryPath(): string {
    return path.join(this.globalDir, 'MEMORY.md');
  }

  /**
   * 获取项目记忆文件路径
   */
  getProjectMemoryPath(): string {
    return path.join(this.workingDir, '.my-claude-code', 'MEMORY.md');
  }

  /**
   * 检查记忆文件大小
   *
   * @param type 'project' 或 'global'
   * @returns 大小信息，包括状态（ok/warn/limit）
   * @throws MemorySizeLimitError 如果文件超过限制
   */
  async checkMemorySize(type: 'project' | 'global'): Promise<MemorySizeInfo> {
    const filePath = type === 'project' ? this.getProjectMemoryPath() : this.getGlobalMemoryPath();

    // 限制：项目记忆 1MB，全局记忆 500KB
    const limitBytes = type === 'project' ? 1024 * 1024 : 512 * 1024;
    const warnBytes = limitBytes * 0.8; // 80% 时警告

    try {
      const stat = await fs.stat(filePath);
      const sizeBytes = stat.size;

      if (sizeBytes > limitBytes) {
        throw new MemorySizeLimitError(
          `${type === 'project' ? '项目' : '全局'}记忆文件超过 ${Math.round(limitBytes / 1024)} KB 限制，当前 ${Math.round(sizeBytes / 1024)} KB`
        );
      }

      return {
        filePath,
        sizeBytes,
        status: sizeBytes > warnBytes ? 'warn' : 'ok',
      };
    } catch (error) {
      if (error instanceof MemorySizeLimitError) {
        throw error;
      }
      // 文件不存在时返回 0
      return {
        filePath,
        sizeBytes: 0,
        status: 'ok',
      };
    }
  }

  /**
   * 读取记忆文件
   */
  private async readMemoryFile(filePath: string): Promise<string | null> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const trimmed = content.trim();
      return trimmed ? trimmed : null;
    } catch {
      return null;
    }
  }

  /**
   * 追加内容到记忆文件
   */
  private async appendToMemoryFile(
    filePath: string,
    content: string
  ): Promise<void> {
    // 确保目录存在
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });

    // 读取现有内容
    let existing = '';
    try {
      existing = await fs.readFile(filePath, 'utf-8');
    } catch {
      // 文件不存在，使用模板
      existing = this.getMemoryTemplate();
    }

    // 追加新内容
    const newContent = existing.endsWith('\n')
      ? existing + content + '\n'
      : existing + '\n' + content + '\n';

    await fs.writeFile(filePath, newContent, 'utf-8');
  }

  /**
   * 获取 MEMORY.md 模板
   */
  private getMemoryTemplate(): string {
    return `# 项目记忆

> 此文件用于存储跨对话的项目知识和约定。
> AI 助手会在每次启动时读取此文件。
> 你可以手动编辑此文件，也可以通过 /memory add 命令添加内容。

## 项目约定

<!-- 在此记录项目的技术约定 -->

## 踩坑记录

<!-- 在此记录遇到的问题和解决方案 -->

## 架构决策

<!-- 在此记录重要的技术决策 -->
`;
  }
}
