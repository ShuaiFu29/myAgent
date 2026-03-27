/**
 * create_directory 工具
 *
 * 创建目录，支持递归创建多层路径（类似 mkdir -p）。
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
      description: '要创建的目录路径（相对于工作目录），支持多层路径如 src/components/ui',
    },
  },
  required: ['path'],
};

export function createDirectoryTool(workingDir: string): Tool {
  return {
    name: 'create_directory',
    description:
      '创建目录（包括所有必要的父目录，等同于 mkdir -p）。如果目录已存在则不报错。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const dirPath = params.path as string;

      const resolvedWorkingDir = path.resolve(workingDir);
      const fullPath = path.resolve(workingDir, dirPath);

      // 安全检查
      if (!fullPath.startsWith(resolvedWorkingDir)) {
        return { success: false, content: `错误: 路径 "${dirPath}" 超出工作目录范围` };
      }

      try {
        const stat = await fs.stat(fullPath).catch(() => null);
        if (stat?.isDirectory()) {
          return {
            success: true,
            content: `目录已存在: ${dirPath}`,
            metadata: { path: dirPath, existed: true },
          };
        }
        if (stat?.isFile()) {
          return {
            success: false,
            content: `错误: "${dirPath}" 是一个文件，不能创建为目录`,
          };
        }

        await fs.mkdir(fullPath, { recursive: true });

        return {
          success: true,
          content: `✓ 已创建目录: ${dirPath}`,
          metadata: { path: dirPath, existed: false },
        };
      } catch (error) {
        return {
          success: false,
          content: `创建目录失败: ${(error as Error).message}`,
        };
      }
    },
  };
}
