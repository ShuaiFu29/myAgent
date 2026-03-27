/**
 * list_dir 工具
 *
 * 列出指定目录的内容，支持递归列出。
 * 显示文件/目录标识、文件大小等信息。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: '要列出的目录路径（支持相对路径或绝对路径），默认为 "."',
    },
    recursive: {
      type: 'boolean',
      description: '是否递归列出子目录，默认为 false',
    },
    maxDepth: {
      type: 'number',
      description: '递归最大深度（仅 recursive=true 时生效），默认为 5',
      minimum: 1,
      maximum: 20,
    },
    maxEntries: {
      type: 'number',
      description: '最大返回条目数，默认为 200',
      minimum: 1,
      maximum: 1000,
    },
  },
  required: [],
};

/** 需要跳过的目录名（递归模式下） */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  '__pycache__',
  '.next',
  '.nuxt',
  '.cache',
]);

/** 单个条目信息 */
interface DirEntry {
  /** 相对路径 */
  relativePath: string;
  /** 是否是目录 */
  isDirectory: boolean;
  /** 文件大小（字节），目录为 undefined */
  size?: number;
}

/**
 * 格式化文件大小为人类可读格式
 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/**
 * 递归列出目录内容
 */
async function listDirectory(
  dir: string,
  rootDir: string,
  recursive: boolean,
  maxDepth: number,
  currentDepth: number,
  entries: DirEntry[],
  maxEntries: number,
): Promise<boolean> {
  let dirEntries;
  try {
    dirEntries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }

  // 按名称排序，目录在前
  dirEntries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  for (const entry of dirEntries) {
    if (entries.length >= maxEntries) return true; // truncated

    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(rootDir, fullPath);

    if (entry.isDirectory()) {
      entries.push({ relativePath: relativePath + '/', isDirectory: true });

      if (recursive && currentDepth < maxDepth && !SKIP_DIRS.has(entry.name)) {
        const truncated = await listDirectory(
          fullPath,
          rootDir,
          recursive,
          maxDepth,
          currentDepth + 1,
          entries,
          maxEntries,
        );
        if (truncated) return true;
      }
    } else if (entry.isFile()) {
      let size: number | undefined;
      try {
        const stat = await fs.stat(fullPath);
        size = stat.size;
      } catch {
        // 忽略 stat 错误
      }
      entries.push({ relativePath, isDirectory: false, size });
    }
  }

  return false;
}

/**
 * 创建 list_dir 工具实例
 *
 * @param workingDir - 当前工作目录
 */
export function createListDirTool(workingDir: string): Tool {
  return {
    name: 'list_dir',
    description:
      '列出指定目录的文件和子目录。可以选择递归列出。返回文件名、类型和大小信息。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const dirPath = (params.path as string) ?? '.';
      const recursive = (params.recursive as boolean) ?? false;
      const maxDepth = (params.maxDepth as number) ?? 5;
      const maxEntries = (params.maxEntries as number) ?? 200;

      // 解析完整路径
      // 如果是绝对路径，直接使用；否则相对于工作目录
      const fullPath = path.isAbsolute(dirPath)
        ? path.resolve(dirPath)
        : path.resolve(workingDir, dirPath);

      // 计算工作目录的绝对路径（用于相对路径的安全检查和相对路径计算）
      const resolvedWorkingDir = path.resolve(workingDir);

      // 安全检查：只有相对路径才需要检查是否超出工作目录范围
      if (!path.isAbsolute(dirPath)) {
        if (!fullPath.startsWith(resolvedWorkingDir)) {
          return {
            success: false,
            content: `错误: 路径 "${dirPath}" 超出了工作目录范围`,
          };
        }
      }

      // 检查目录是否存在
      try {
        const stat = await fs.stat(fullPath);
        if (!stat.isDirectory()) {
          return {
            success: false,
            content: `错误: "${dirPath}" 不是一个目录`,
          };
        }
      } catch {
        return {
          success: false,
          content: `错误: 目录不存在 "${dirPath}"`,
        };
      }

      // 列出目录内容
      const entries: DirEntry[] = [];
      const truncated = await listDirectory(
        fullPath,
        resolvedWorkingDir,
        recursive,
        maxDepth,
        1,
        entries,
        maxEntries,
      );

      if (entries.length === 0) {
        return {
          success: true,
          content: `目录 "${dirPath}" 为空`,
          metadata: { entryCount: 0, path: dirPath },
        };
      }

      // 格式化输出
      const lines = entries.map((entry) => {
        if (entry.isDirectory) {
          return `📁 ${entry.relativePath}`;
        }
        const sizeStr = entry.size !== undefined ? ` (${formatSize(entry.size)})` : '';
        return `📄 ${entry.relativePath}${sizeStr}`;
      });

      const summary = truncated
        ? `${dirPath} 目录内容（${entries.length}+ 条，已截断）:`
        : `${dirPath} 目录内容（${entries.length} 条）:`;

      return {
        success: true,
        content: `${summary}\n${lines.join('\n')}`,
        metadata: {
          entryCount: entries.length,
          path: dirPath,
          recursive,
          truncated,
        },
      };
    },
  };
}
