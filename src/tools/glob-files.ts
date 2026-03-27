/**
 * glob_files 工具
 *
 * 按文件名 glob 模式搜索文件，支持 **\/*.ts 等通配符。
 * 与 search_files（搜索内容）互补，专注于搜索文件名/路径。
 */

import * as path from 'node:path';
import { globby } from 'globby';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    pattern: {
      type: 'string',
      description:
        'Glob 模式，如 "**/*.ts"、"src/**/*.test.ts"、"*.json"。支持 ** 递归通配符。',
    },
    ignore: {
      type: 'array',
      items: { type: 'string' },
      description: '要忽略的 glob 模式列表，如 ["node_modules/**", "dist/**"]',
    },
    max_results: {
      type: 'number',
      description: '最大返回文件数，默认 100',
      minimum: 1,
      maximum: 1000,
    },
  },
  required: ['pattern'],
};

export function createGlobFilesTool(workingDir: string): Tool {
  return {
    name: 'glob_files',
    description:
      '按文件名 glob 模式搜索文件（如 **/*.ts、src/**/*.test.ts）。返回匹配的文件路径列表。用于查找特定类型的文件，与 search_files（搜索文件内容）互补。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const pattern = params.pattern as string;
      const ignore = (params.ignore as string[] | undefined) ?? [];
      const maxResults = (params.max_results as number | undefined) ?? 100;

      // 默认忽略常见的噪音目录
      const defaultIgnore = ['node_modules/**', 'dist/**', '.git/**', 'coverage/**', '.next/**'];
      const allIgnore = [...defaultIgnore, ...ignore];

      try {
        const files = await globby(pattern, {
          cwd: workingDir,
          ignore: allIgnore,
          dot: false,
          absolute: false,
          onlyFiles: true,
          followSymbolicLinks: false,
        });

        const sorted = files.sort();
        const limited = sorted.slice(0, maxResults);
        const hasMore = sorted.length > maxResults;

        if (limited.length === 0) {
          return {
            success: true,
            content: `没有找到匹配 "${pattern}" 的文件`,
            metadata: { pattern, count: 0 },
          };
        }

        const lines: string[] = [];
        lines.push(`找到 ${limited.length}${hasMore ? `（共 ${sorted.length}）` : ''} 个文件:`);
        lines.push('');
        for (const file of limited) {
          lines.push(`  ${file}`);
        }
        if (hasMore) {
          lines.push('');
          lines.push(`  ... 还有 ${sorted.length - maxResults} 个文件未显示（使用 max_results 参数扩大限制）`);
        }

        return {
          success: true,
          content: lines.join('\n'),
          metadata: {
            pattern,
            count: limited.length,
            total: sorted.length,
            truncated: hasMore,
          },
        };
      } catch (error) {
        return {
          success: false,
          content: `glob 搜索失败: ${(error as Error).message}`,
        };
      }
    },
  };
}

/**
 * 解析相对于工作目录的绝对路径（用于安全检查）
 */
export function resolveAndCheck(workingDir: string, filePath: string): string | null {
  const fullPath = path.resolve(workingDir, filePath);
  if (!fullPath.startsWith(path.resolve(workingDir))) {
    return null;
  }
  return fullPath;
}
