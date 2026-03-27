/**
 * read_file 工具
 *
 * 读取指定文件的内容，支持行号范围截取，返回带行号的格式化内容。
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
      description: '要读取的文件路径（相对于工作目录）',
    },
    offset: {
      type: 'number',
      description: '起始行号（1-based），可选',
      minimum: 1,
    },
    limit: {
      type: 'number',
      description: '要读取的行数，可选',
      minimum: 1,
    },
  },
  required: ['path'],
};

/**
 * 创建 read_file 工具实例
 *
 * @param workingDir - 当前工作目录，所有路径相对于此目录解析
 */
export function createReadFileTool(workingDir: string): Tool {
  return {
    name: 'read_file',
    description:
      '读取指定文件的内容。可以通过 offset 和 limit 参数指定读取的行范围。返回带行号的文件内容。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const filePath = params.path as string;
      const offset = params.offset as number | undefined;
      const limit = params.limit as number | undefined;

      // 解析完整路径
      const fullPath = path.resolve(workingDir, filePath);

      // 安全检查：不允许越出工作目录
      const resolvedWorkingDir = path.resolve(workingDir);
      if (!fullPath.startsWith(resolvedWorkingDir)) {
        return {
          success: false,
          content: `错误: 路径 "${filePath}" 超出了工作目录范围`,
        };
      }

      try {
        const content = await fs.readFile(fullPath, 'utf-8');

        if (content.length === 0) {
          return {
            success: true,
            content: '(文件为空)',
            metadata: { lines: 0, path: filePath },
          };
        }

        const allLines = content.split('\n');
        const totalLines = allLines.length;

        // 计算行范围
        const startLine = offset ? Math.min(offset, totalLines) : 1;
        const endLine = limit
          ? Math.min(startLine + limit - 1, totalLines)
          : totalLines;

        // 截取指定范围（转换为 0-based index）
        const selectedLines = allLines.slice(startLine - 1, endLine);

        // 格式化为带行号的输出
        const maxLineNumWidth = String(endLine).length;
        const formatted = selectedLines
          .map((line, i) => {
            const lineNum = String(startLine + i).padStart(maxLineNumWidth, ' ');
            return `${lineNum} | ${line}`;
          })
          .join('\n');

        return {
          success: true,
          content: formatted,
          metadata: {
            path: filePath,
            totalLines,
            startLine,
            endLine,
            linesRead: selectedLines.length,
          },
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return {
            success: false,
            content: `错误: 文件不存在 "${filePath}"`,
          };
        }
        if ((error as NodeJS.ErrnoException).code === 'EISDIR') {
          return {
            success: false,
            content: `错误: "${filePath}" 是一个目录，不是文件`,
          };
        }
        return {
          success: false,
          content: `错误: 读取文件失败 - ${(error as Error).message}`,
        };
      }
    },
  };
}
