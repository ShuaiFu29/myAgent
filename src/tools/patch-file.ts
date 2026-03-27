/**
 * patch_file 工具
 *
 * 在文件中按行号范围替换内容，比 apply_diff 更直接：
 * 直接指定起始/结束行号，用新内容替换该区间。
 * 适合 AI 在已知行号时进行精确的局部修改。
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
      description: '要编辑的文件路径（相对于工作目录）',
    },
    start_line: {
      type: 'number',
      description: '要替换的起始行号（1-based，含）',
      minimum: 1,
    },
    end_line: {
      type: 'number',
      description: '要替换的结束行号（1-based，含）。若等于 start_line 则替换单行。',
      minimum: 1,
    },
    new_content: {
      type: 'string',
      description: '用于替换的新内容（可以是多行，末尾无需换行符）',
    },
    insert_mode: {
      type: 'string',
      enum: ['replace', 'insert_before', 'insert_after', 'delete'],
      description:
        '编辑模式：replace（替换，默认）、insert_before（在 start_line 前插入）、insert_after（在 end_line 后插入）、delete（删除行范围，忽略 new_content）',
    },
  },
  required: ['path', 'start_line', 'end_line'],
};

export function createPatchFileTool(workingDir: string, editTracker?: EditTracker): Tool {
  return {
    name: 'patch_file',
    description:
      '按行号范围编辑文件。支持替换、插入、删除等操作。比 apply_diff 更直接：直接指定起始/结束行号和新内容即可，无需 SEARCH/REPLACE 块格式。适合已知行号的精确局部修改。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const filePath = params.path as string;
      const startLine = params.start_line as number;
      const endLine = params.end_line as number;
      const newContent = (params.new_content as string | undefined) ?? '';
      const mode = (params.insert_mode as string | undefined) ?? 'replace';

      const resolvedWorkingDir = path.resolve(workingDir);
      const fullPath = path.resolve(workingDir, filePath);

      // 安全检查
      if (!fullPath.startsWith(resolvedWorkingDir)) {
        return { success: false, content: `错误: 路径 "${filePath}" 超出工作目录范围` };
      }

      // 参数校验
      if (startLine < 1) {
        return { success: false, content: '错误: start_line 必须 >= 1' };
      }
      if (endLine < startLine && mode !== 'insert_before') {
        return { success: false, content: `错误: end_line (${endLine}) 不能小于 start_line (${startLine})` };
      }

      try {
        // 读取文件
        let originalContent: string;
        try {
          originalContent = await fs.readFile(fullPath, 'utf-8');
        } catch {
          return { success: false, content: `错误: 文件不存在 "${filePath}"` };
        }

        const lines = originalContent.split('\n');
        const totalLines = lines.length;

        // 行号范围检查（宽松处理：end_line > totalLines 时截断到文件尾）
        const clampedEnd = Math.min(endLine, totalLines);

        if (startLine > totalLines + 1) {
          return {
            success: false,
            content: `错误: start_line (${startLine}) 超出文件总行数 (${totalLines})`,
          };
        }

        // 记录原始内容到 EditTracker（用于撤销）
        if (editTracker) {
          editTracker.recordEdit({
            timestamp: Date.now(),
            filePath: fullPath,
            previousContent: originalContent,
            newContent: '', // 占位，apply 后更新
            operation: 'write',
          });
        }

        // 根据模式执行编辑
        const newLines = newContent === '' ? [] : newContent.split('\n');
        let resultLines: string[];
        let description: string;

        switch (mode) {
          case 'insert_before': {
            // 在 start_line 前插入（start_line 及之后的行保留）
            const before = lines.slice(0, startLine - 1);
            const after = lines.slice(startLine - 1);
            resultLines = [...before, ...newLines, ...after];
            description = `在第 ${startLine} 行前插入了 ${newLines.length} 行`;
            break;
          }

          case 'insert_after': {
            // 在 end_line 后插入
            const before = lines.slice(0, clampedEnd);
            const after = lines.slice(clampedEnd);
            resultLines = [...before, ...newLines, ...after];
            description = `在第 ${clampedEnd} 行后插入了 ${newLines.length} 行`;
            break;
          }

          case 'delete': {
            // 删除 start_line ~ end_line
            const before = lines.slice(0, startLine - 1);
            const after = lines.slice(clampedEnd);
            resultLines = [...before, ...after];
            description = `删除了第 ${startLine}~${clampedEnd} 行（共 ${clampedEnd - startLine + 1} 行）`;
            break;
          }

          case 'replace':
          default: {
            // 替换 start_line ~ end_line 为 newContent
            const before = lines.slice(0, startLine - 1);
            const after = lines.slice(clampedEnd);
            resultLines = [...before, ...newLines, ...after];
            const removedCount = clampedEnd - startLine + 1;
            description = `将第 ${startLine}~${clampedEnd} 行（${removedCount} 行）替换为 ${newLines.length} 行`;
            break;
          }
        }

        const resultContent = resultLines.join('\n');

        // 写回文件
        await fs.writeFile(fullPath, resultContent, 'utf-8');

        const relPath = path.relative(workingDir, fullPath);
        return {
          success: true,
          content: `✓ ${description}\n  文件: ${relPath}  (${totalLines} → ${resultLines.length} 行)`,
          metadata: {
            path: relPath,
            mode,
            startLine,
            endLine: clampedEnd,
            linesAdded: newLines.length,
            linesBefore: totalLines,
            linesAfter: resultLines.length,
          },
        };
      } catch (error) {
        return {
          success: false,
          content: `patch_file 失败: ${(error as Error).message}`,
        };
      }
    },
  };
}
