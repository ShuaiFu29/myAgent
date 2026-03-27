/**
 * delete_file 工具
 *
 * 删除文件或空目录。删除前将内容保存到 EditTracker 以便撤销。
 * 不支持递归删除目录（防止误操作），需使用 exec_command 的 rm -rf。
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
      description: '要删除的文件路径（相对于工作目录）',
    },
    recursive: {
      type: 'boolean',
      description: '是否递归删除目录（危险操作，默认 false）。对文件无效。',
    },
  },
  required: ['path'],
};

export function createDeleteFileTool(workingDir: string, editTracker?: EditTracker): Tool {
  return {
    name: 'delete_file',
    description:
      '删除指定文件。若路径是目录，默认只能删除空目录（设置 recursive=true 可递归删除，谨慎使用）。删除文件前会保存内容到撤销历史。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const filePath = params.path as string;
      const recursive = (params.recursive as boolean | undefined) ?? false;

      const resolvedWorkingDir = path.resolve(workingDir);
      const fullPath = path.resolve(workingDir, filePath);

      // 安全检查：不允许越出工作目录
      if (!fullPath.startsWith(resolvedWorkingDir)) {
        return { success: false, content: `错误: 路径 "${filePath}" 超出工作目录范围` };
      }

      // 额外保护：不允许删除工作目录本身
      if (fullPath === resolvedWorkingDir) {
        return { success: false, content: '错误: 不允许删除工作目录本身' };
      }

      // 危险路径黑名单
      const dangerousPaths = ['/etc', '/usr', '/bin', '/sbin', '/lib', '/home', '/root', '/var'];
      for (const danger of dangerousPaths) {
        if (fullPath.startsWith(danger)) {
          return { success: false, content: `错误: 不允许删除系统目录 "${danger}"` };
        }
      }

      try {
        const stat = await fs.stat(fullPath).catch(() => null);
        if (!stat) {
          return { success: false, content: `错误: 路径不存在 "${filePath}"` };
        }

        if (stat.isDirectory()) {
          if (!recursive) {
            // 检查是否为空目录
            const entries = await fs.readdir(fullPath);
            if (entries.length > 0) {
              return {
                success: false,
                content: `错误: 目录 "${filePath}" 非空（含 ${entries.length} 个条目），设置 recursive=true 可递归删除`,
              };
            }
            await fs.rmdir(fullPath);
          } else {
            await fs.rm(fullPath, { recursive: true, force: true });
          }
          return {
            success: true,
            content: `✓ 已删除目录: ${filePath}`,
            metadata: { path: filePath, type: 'directory', recursive },
          };
        } else {
          // 文件：删除前保存内容到 EditTracker（撤销时写回）
          if (editTracker) {
            try {
              const content = await fs.readFile(fullPath, 'utf-8');
              editTracker.recordEdit({
                timestamp: Date.now(),
                filePath: fullPath,
                previousContent: content,
                newContent: '',
                operation: 'write',
              });
            } catch {
              // 追踪失败不阻塞操作
            }
          }

          await fs.unlink(fullPath);
          return {
            success: true,
            content: `✓ 已删除文件: ${filePath}`,
            metadata: { path: filePath, type: 'file' },
          };
        }
      } catch (error) {
        return {
          success: false,
          content: `删除失败: ${(error as Error).message}`,
        };
      }
    },
  };
}
