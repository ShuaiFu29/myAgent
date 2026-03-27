/**
 * move_file 工具
 *
 * 移动或重命名文件/目录。支持跨目录移动，自动创建目标父目录。
 * 同时记录编辑操作到 EditTracker 以便撤销。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import type { EditTracker } from '../core/edit-tracker.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    source: {
      type: 'string',
      description: '源文件/目录路径（相对于工作目录）',
    },
    destination: {
      type: 'string',
      description: '目标路径（相对于工作目录）。如果目标是已存在的目录，文件会移入该目录。',
    },
    overwrite: {
      type: 'boolean',
      description: '若目标已存在是否覆盖，默认 false',
    },
  },
  required: ['source', 'destination'],
};

export function createMoveFileTool(workingDir: string, editTracker?: EditTracker): Tool {
  return {
    name: 'move_file',
    description:
      '移动或重命名文件/目录。自动创建目标路径的父目录。例如：将 src/old.ts 重命名为 src/new.ts，或将文件移动到另一个目录。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const sourcePath = params.source as string;
      const destPath = params.destination as string;
      const overwrite = (params.overwrite as boolean | undefined) ?? false;

      const resolvedWorkingDir = path.resolve(workingDir);
      const fullSource = path.resolve(workingDir, sourcePath);
      const fullDest = path.resolve(workingDir, destPath);

      // 安全检查：不允许越出工作目录
      if (!fullSource.startsWith(resolvedWorkingDir)) {
        return { success: false, content: `错误: 源路径 "${sourcePath}" 超出工作目录范围` };
      }
      if (!fullDest.startsWith(resolvedWorkingDir)) {
        return { success: false, content: `错误: 目标路径 "${destPath}" 超出工作目录范围` };
      }
      if (fullSource === fullDest) {
        return { success: false, content: '错误: 源路径和目标路径相同' };
      }

      try {
        // 检查源路径是否存在
        const sourceStat = await fs.stat(fullSource).catch(() => null);
        if (!sourceStat) {
          return { success: false, content: `错误: 源路径不存在 "${sourcePath}"` };
        }

        // 检查目标路径：如果目标是已存在的目录，将文件移入其中
        let finalDest = fullDest;
        const destStat = await fs.stat(fullDest).catch(() => null);
        if (destStat?.isDirectory()) {
          finalDest = path.join(fullDest, path.basename(fullSource));
        }

        // 检查目标是否已存在
        const finalDestStat = await fs.stat(finalDest).catch(() => null);
        if (finalDestStat && !overwrite) {
          return {
            success: false,
            content: `错误: 目标路径已存在 "${path.relative(workingDir, finalDest)}"，设置 overwrite=true 可覆盖`,
          };
        }

        // 如果有 EditTracker，记录源文件内容（用于撤销：恢复时写回原路径）
        if (editTracker && sourceStat.isFile()) {
          try {
            const content = await fs.readFile(fullSource, 'utf-8');
            editTracker.recordEdit({
              timestamp: Date.now(),
              filePath: fullSource,
              previousContent: content,
              newContent: '',
              operation: 'write',
            });
          } catch {
            // 追踪失败不阻塞操作
          }
        }

        // 创建目标父目录
        await fs.mkdir(path.dirname(finalDest), { recursive: true });

        // 执行移动
        await fs.rename(fullSource, finalDest);

        const relFinalDest = path.relative(workingDir, finalDest);
        return {
          success: true,
          content: `✓ 已移动: ${sourcePath} → ${relFinalDest}`,
          metadata: { source: sourcePath, destination: relFinalDest },
        };
      } catch (error) {
        return {
          success: false,
          content: `移动失败: ${(error as Error).message}`,
        };
      }
    },
  };
}
