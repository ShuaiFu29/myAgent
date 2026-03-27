/**
 * write_file 工具
 *
 * 创建或覆写文件，自动创建不存在的父目录。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import type { EditTracker } from '../core/edit-tracker.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: '要写入的文件路径（相对于工作目录）',
    },
    content: {
      type: 'string',
      description: '要写入的文件内容',
    },
  },
  required: ['path', 'content'],
};

/**
 * 创建 write_file 工具实例
 *
 * @param workingDir - 当前工作目录
 */
export function createWriteFileTool(workingDir: string, editTracker?: EditTracker): Tool {
  return {
    name: 'write_file',
    description:
      '创建新文件或覆写已有文件的完整内容。如果文件的父目录不存在会自动创建。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const filePath = params.path as string;
      const content = params.content as string;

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
        // 检查文件是否已存在，并读取原内容（用于 EditTracker）
        let isNew = true;
        let previousContent: string | null = null;
        try {
          previousContent = await fs.readFile(fullPath, 'utf-8');
          isNew = false;
        } catch {
          // 文件不存在，是新建
        }

        // 确保父目录存在
        const dir = path.dirname(fullPath);
        await fs.mkdir(dir, { recursive: true });

        // 写入文件
        await fs.writeFile(fullPath, content, 'utf-8');

        // 记录编辑（用于 /undo）
        if (editTracker) {
          editTracker.recordEdit({
            timestamp: Date.now(),
            filePath: fullPath,
            previousContent,
            newContent: content,
            operation: 'write',
          });
        }

        const lineCount = content.split('\n').length;
        const action = isNew ? '创建' : '覆写';

        return {
          success: true,
          content: `文件已${action}: ${filePath} (${lineCount} 行)`,
          metadata: {
            path: filePath,
            isNew,
            lines: lineCount,
            bytes: Buffer.byteLength(content, 'utf-8'),
          },
        };
      } catch (error) {
        return {
          success: false,
          content: `错误: 写入文件失败 - ${(error as Error).message}`,
        };
      }
    },
  };
}
