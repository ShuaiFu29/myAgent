/**
 * search_files 工具
 *
 * 在指定目录下递归搜索文件内容，支持正则表达式和文件名模式过滤。
 * 返回匹配行及其上下文。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    pattern: {
      type: 'string',
      description: '搜索模式（正则表达式字符串）',
    },
    directory: {
      type: 'string',
      description: '要搜索的目录路径（相对于工作目录），默认为 "."',
    },
    filePattern: {
      type: 'string',
      description:
        '文件名过滤模式（glob 风格，如 "*.ts", "*.js"），可选。不指定则搜索所有文本文件',
    },
    contextLines: {
      type: 'number',
      description: '每个匹配项上下文行数，默认为 2',
      minimum: 0,
      maximum: 10,
    },
    maxResults: {
      type: 'number',
      description: '最大返回匹配数，默认为 50',
      minimum: 1,
      maximum: 200,
    },
  },
  required: ['pattern'],
};

/** 需要跳过的目录名 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'build',
  'coverage',
  '__pycache__',
  '.next',
  '.nuxt',
  '.cache',
]);

/** 常见二进制文件扩展名（跳过） */
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.bmp',
  '.ico',
  '.svg',
  '.webp',
  '.mp3',
  '.mp4',
  '.avi',
  '.mov',
  '.wav',
  '.zip',
  '.tar',
  '.gz',
  '.rar',
  '.7z',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.so',
  '.dylib',
  '.dll',
  '.exe',
  '.bin',
  '.dat',
  '.db',
  '.sqlite',
  '.lock',
]);

/** 单次匹配结果 */
interface MatchResult {
  file: string;
  line: number;
  matchText: string;
  context: string[];
}

/**
 * 简单的 glob 模式匹配（仅支持 * 和 ?）
 */
function matchGlob(filename: string, pattern: string): boolean {
  const regexStr = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${regexStr}$`, 'i').test(filename);
}

/**
 * 递归收集目录下的所有文本文件
 */
async function collectFiles(
  dir: string,
  rootDir: string,
  filePattern?: string,
): Promise<string[]> {
  const results: string[] = [];

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const subFiles = await collectFiles(fullPath, rootDir, filePattern);
      results.push(...subFiles);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      if (filePattern && !matchGlob(entry.name, filePattern)) continue;
      results.push(fullPath);
    }
  }

  return results;
}

/**
 * 在单个文件中搜索匹配
 */
async function searchInFile(
  filePath: string,
  regex: RegExp,
  contextLines: number,
  relativeTo: string,
): Promise<MatchResult[]> {
  let content: string;
  try {
    content = await fs.readFile(filePath, 'utf-8');
  } catch {
    return [];
  }

  // 跳过可能的二进制文件（含有大量 NUL 字符）
  if (content.includes('\0')) return [];

  const lines = content.split('\n');
  const matches: MatchResult[] = [];
  const relPath = path.relative(relativeTo, filePath);

  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) {
      const ctxStart = Math.max(0, i - contextLines);
      const ctxEnd = Math.min(lines.length - 1, i + contextLines);
      const context: string[] = [];

      for (let j = ctxStart; j <= ctxEnd; j++) {
        const prefix = j === i ? '>' : ' ';
        context.push(`${prefix} ${j + 1} | ${lines[j]}`);
      }

      matches.push({
        file: relPath,
        line: i + 1,
        matchText: lines[i].trim(),
        context,
      });
    }
  }

  return matches;
}

/**
 * 创建 search_files 工具实例
 *
 * @param workingDir - 当前工作目录
 */
export function createSearchFilesTool(workingDir: string): Tool {
  return {
    name: 'search_files',
    description:
      '在指定目录下递归搜索文件内容。使用正则表达式匹配，返回匹配行及上下文。可通过 filePattern 过滤文件类型。',
    parameters,
    permissionLevel: PermissionLevel.SAFE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const pattern = params.pattern as string;
      const directory = (params.directory as string) ?? '.';
      const filePattern = params.filePattern as string | undefined;
      const contextLines = (params.contextLines as number) ?? 2;
      const maxResults = (params.maxResults as number) ?? 50;

      // 解析搜索目录
      const searchDir = path.resolve(workingDir, directory);

      // 安全检查
      const resolvedWorkingDir = path.resolve(workingDir);
      if (!searchDir.startsWith(resolvedWorkingDir)) {
        return {
          success: false,
          content: `错误: 路径 "${directory}" 超出了工作目录范围`,
        };
      }

      // 验证正则表达式
      try {
        new RegExp(pattern, 'g');
      } catch (err) {
        return {
          success: false,
          content: `错误: 无效的正则表达式 "${pattern}" - ${(err as Error).message}`,
        };
      }

      // 检查目录是否存在
      try {
        const stat = await fs.stat(searchDir);
        if (!stat.isDirectory()) {
          return {
            success: false,
            content: `错误: "${directory}" 不是一个目录`,
          };
        }
      } catch {
        return {
          success: false,
          content: `错误: 目录不存在 "${directory}"`,
        };
      }

      // 收集文件
      const files = await collectFiles(searchDir, resolvedWorkingDir, filePattern);

      // 搜索
      const allMatches: MatchResult[] = [];
      let truncated = false;

      for (const file of files) {
        if (allMatches.length >= maxResults) {
          truncated = true;
          break;
        }

        // 每次搜索需要重新创建 regex（因为 lastIndex 状态）
        const fileRegex = new RegExp(pattern, 'g');
        const fileMatches = await searchInFile(
          file,
          fileRegex,
          contextLines,
          resolvedWorkingDir,
        );

        for (const m of fileMatches) {
          if (allMatches.length >= maxResults) {
            truncated = true;
            break;
          }
          allMatches.push(m);
        }
      }

      if (allMatches.length === 0) {
        return {
          success: true,
          content: `没有找到匹配 "${pattern}" 的内容${filePattern ? ` (文件过滤: ${filePattern})` : ''}`,
          metadata: { matchCount: 0, filesSearched: files.length },
        };
      }

      // 格式化输出
      const outputParts: string[] = [];
      let currentFile = '';

      for (const match of allMatches) {
        if (match.file !== currentFile) {
          currentFile = match.file;
          outputParts.push(`\n── ${currentFile} ──`);
        }
        outputParts.push(match.context.join('\n'));
        outputParts.push(''); // 空行分隔
      }

      const summary = truncated
        ? `找到 ${allMatches.length}+ 个匹配（已截断，搜索了 ${files.length} 个文件）`
        : `找到 ${allMatches.length} 个匹配（搜索了 ${files.length} 个文件）`;

      return {
        success: true,
        content: `${summary}\n${outputParts.join('\n')}`,
        metadata: {
          matchCount: allMatches.length,
          filesSearched: files.length,
          truncated,
          pattern,
        },
      };
    },
  };
}
