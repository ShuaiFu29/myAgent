/**
 * find_symbol 工具
 *
 * 利用代码库索引快速定位函数、类、接口、变量等符号。
 * 比 search_files 更智能：直接按符号名和类型过滤，不需要写正则表达式。
 * 返回精确的文件路径和行号，方便 AI 直接读取。
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import type { CodeIndexer, SymbolInfo, FileSymbols } from '../core/code-indexer.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: '符号名称或名称前缀，支持大小写不敏感模糊匹配（如 "getUserById"、"User"、"handle"）',
    },
    kind: {
      type: 'string',
      enum: ['function', 'class', 'interface', 'type', 'enum', 'const', 'export', 'method', 'any'],
      description: '符号类型过滤，默认 any（不过滤）',
    },
    exported_only: {
      type: 'boolean',
      description: '是否只返回导出的符号，默认 false',
    },
    file_pattern: {
      type: 'string',
      description: '按文件路径过滤（支持子字符串匹配，如 "src/utils" 或 ".test.ts"）',
    },
    max_results: {
      type: 'number',
      description: '最大返回结果数，默认 20',
      minimum: 1,
      maximum: 100,
    },
  },
  required: ['name'],
};

export function createFindSymbolTool(_workingDir: string, codeIndexer: CodeIndexer): Tool {
  return {
    name: 'find_symbol',
    description:
      '在代码库中按名称查找符号（函数、类、接口、类型、枚举等）。返回文件路径和行号，比 search_files 更快更精确。需要先完成代码库索引（首次启动时自动构建）。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const query = (params.name as string).trim();
      const kindFilter = (params.kind as string | undefined) ?? 'any';
      const exportedOnly = (params.exported_only as boolean | undefined) ?? false;
      const filePattern = params.file_pattern as string | undefined;
      const maxResults = (params.max_results as number | undefined) ?? 20;

      if (!query) {
        return { success: false, content: '错误: name 参数不能为空' };
      }

      // 获取当前索引（不重建，使用缓存）
      let index;
      try {
        index = await codeIndexer.getIndex();
      } catch {
        return {
          success: false,
          content: '代码库索引尚未就绪，请使用 /index 命令重建索引，或等待后台索引完成',
        };
      }

      if (!index || index.files.length === 0) {
        return {
          success: false,
          content: '代码库索引为空，请使用 /index 命令构建索引',
        };
      }

      // 搜索符号
      const queryLower = query.toLowerCase();
      interface Match {
        file: FileSymbols;
        symbol: SymbolInfo;
        score: number; // 匹配得分（越高越靠前）
      }
      const matches: Match[] = [];

      for (const file of index.files) {
        // 文件路径过滤
        if (filePattern && !file.filePath.includes(filePattern)) {
          continue;
        }

        for (const symbol of file.symbols) {
          // 类型过滤
          if (kindFilter !== 'any' && symbol.kind !== kindFilter) {
            continue;
          }

          // 导出过滤
          if (exportedOnly && !symbol.exported) {
            continue;
          }

          // 名称匹配（大小写不敏感）
          const nameLower = symbol.name.toLowerCase();
          if (!nameLower.includes(queryLower)) {
            continue;
          }

          // 计算匹配得分
          let score = 0;
          if (nameLower === queryLower) {
            score = 100; // 完全匹配
          } else if (nameLower.startsWith(queryLower)) {
            score = 80; // 前缀匹配
          } else {
            score = 50; // 包含匹配
          }
          // 导出符号优先
          if (symbol.exported) score += 10;
          // 精确大小写匹配额外加分
          if (symbol.name === query) score += 5;

          matches.push({ file, symbol, score });
        }
      }

      if (matches.length === 0) {
        const kindHint = kindFilter !== 'any' ? ` (类型: ${kindFilter})` : '';
        const fileHint = filePattern ? ` (文件过滤: ${filePattern})` : '';
        return {
          success: true,
          content: `未找到符合条件的符号「${query}」${kindHint}${fileHint}\n\n提示: 尝试简化搜索词，或使用 search_files 进行内容搜索`,
          metadata: { query, count: 0 },
        };
      }

      // 按得分排序
      matches.sort((a, b) => b.score - a.score);
      const limited = matches.slice(0, maxResults);
      const hasMore = matches.length > maxResults;

      // 格式化输出
      const lines: string[] = [];
      lines.push(`找到 ${limited.length}${hasMore ? `（共 ${matches.length}）` : ''} 个符号「${query}」:`);
      lines.push('');

      for (const { file, symbol } of limited) {
        const kindLabel = kindBadge(symbol.kind);
        const exportLabel = symbol.exported ? ' [export]' : '';
        const sigStr = symbol.signature ? `  — ${symbol.signature}` : '';
        lines.push(`  ${kindLabel}${exportLabel} ${symbol.name}`);
        lines.push(`    ${file.filePath}:${symbol.line}${sigStr}`);
      }

      if (hasMore) {
        lines.push('');
        lines.push(`  ... 还有 ${matches.length - maxResults} 个结果（使用 max_results 参数扩大限制）`);
      }

      return {
        success: true,
        content: lines.join('\n'),
        metadata: {
          query,
          count: limited.length,
          total: matches.length,
          truncated: hasMore,
        },
      };
    },
  };
}

function kindBadge(kind: SymbolInfo['kind']): string {
  const badges: Record<SymbolInfo['kind'], string> = {
    function: '[fn]  ',
    class:    '[cls] ',
    interface:'[if]  ',
    type:     '[type]',
    enum:     '[enum]',
    const:    '[const]',
    export:   '[exp] ',
    method:   '[meth]',
  };
  return badges[kind] ?? '[sym] ';
}
