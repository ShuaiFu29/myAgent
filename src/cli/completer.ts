/**
 * Tab 补全引擎
 *
 * 为 REPL 提供 readline completer 函数，支持：
 * - 斜杠命令补全（/help, /clear, /status, ...）
 * - @file: 文件路径补全
 * - @dir: 目录路径补全
 * - @image: 图片路径补全
 * - @symbol: 代码符号补全（从代码索引中查询）
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CodeIndexer } from '../core/code-indexer.js';

/** 所有已知的斜杠命令 */
const SLASH_COMMANDS = [
  '/help',
  '/clear',
  '/status',
  '/exit',
  '/quit',
  '/save',
  '/sessions',
  '/provider',
  '/mcp',
  '/compact',
  '/undo',
  '/memory',
  '/conv',
  '/branch',
  '/init',
  '/run',
  '/plan',
  '/model',
  '/export',
  '/import',
  '/tasks',
  '/index',
  '/cost',
  '/doctor',
];

/** /run 子命令 */
const RUN_SUBCOMMANDS = [
  'review',
  'test',
  'explain',
  'fix',
  'refactor',
  'doc',
];

/** /conv 子命令 */
const CONV_SUBCOMMANDS = [
  'list',
  'save',
  'switch',
  'inject',
  'new',
  'delete',
];

/** /memory 子命令 */
const MEMORY_SUBCOMMANDS = [
  'add',
  'edit',
  'reload',
  'global',
];

/** /tasks 子命令 */
const TASKS_SUBCOMMANDS = [
  'cancel',
  'clear',
];

/** /branch 子命令 */
const BRANCH_SUBCOMMANDS = [
  'list',
  'tree',
  'new',
  'switch',
  'checkout',
  'delete',
];

/** 支持的图片扩展名 */
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg']);

export interface CompleterOptions {
  workingDir: string;
  /** 代码索引器（用于 @symbol: 补全，可选，支持延迟注入） */
  codeIndexer?: CodeIndexer | null;
}

/**
 * 创建 readline completer 函数
 *
 * readline 的 completer 签名: (line: string) => [completions: string[], linePartial: string]
 */
export function createCompleter(options: CompleterOptions) {
  const workingDir = options.workingDir;
  /** 内部持有索引器引用，支持通过 setCodeIndexer 延迟注入 */
  let codeIndexer: CodeIndexer | null = options.codeIndexer ?? null;

  function completer(line: string): [string[], string] {
    // 1. 斜杠命令补全
    if (line.startsWith('/')) {
      return completeSlashCommand(line);
    }

    // 2. @file: 路径补全
    const fileMatch = line.match(/@file:(\S*)$/);
    if (fileMatch) {
      return completeFilePath(fileMatch[1], '@file:', workingDir, false);
    }

    // 3. @dir: 路径补全
    const dirMatch = line.match(/@dir:(\S*)$/);
    if (dirMatch) {
      return completeFilePath(dirMatch[1], '@dir:', workingDir, true);
    }

    // 4. @image: 图片路径补全（仅限图片文件）
    const imageMatch = line.match(/@image:(\S*)$/);
    if (imageMatch) {
      return completeFilePath(imageMatch[1], '@image:', workingDir, false, IMAGE_EXTENSIONS);
    }

    // 5. @symbol: 代码符号补全
    const symbolMatch = line.match(/@symbol:(\S*)$/);
    if (symbolMatch) {
      return completeSymbol(symbolMatch[1], codeIndexer);
    }

    // 无补全
    return [[], line];
  }

  /** 注入/更新代码索引器 */
  completer.setCodeIndexer = (indexer: CodeIndexer | null) => {
    codeIndexer = indexer;
  };

  return completer;
}

/** 斜杠命令补全 */
function completeSlashCommand(line: string): [string[], string] {
  const parts = line.split(' ');

  if (parts.length === 1) {
    // 补全命令名
    const hits = SLASH_COMMANDS.filter((c) => c.startsWith(line));
    return [hits, line];
  }

  // 补全子命令
  const cmd = parts[0].toLowerCase();
  const partial = parts[parts.length - 1].toLowerCase();

  if (cmd === '/run') {
    const hits = RUN_SUBCOMMANDS.filter((s) => s.startsWith(partial)).map((s) => `${parts.slice(0, -1).join(' ')} ${s}`);
    return [hits, line];
  }

  if (cmd === '/conv' || cmd === '/conversation') {
    const hits = CONV_SUBCOMMANDS.filter((s) => s.startsWith(partial)).map((s) => `${parts.slice(0, -1).join(' ')} ${s}`);
    return [hits, line];
  }

  if (cmd === '/memory') {
    const hits = MEMORY_SUBCOMMANDS.filter((s) => s.startsWith(partial)).map((s) => `${parts.slice(0, -1).join(' ')} ${s}`);
    return [hits, line];
  }

  if (cmd === '/tasks') {
    const hits = TASKS_SUBCOMMANDS.filter((s) => s.startsWith(partial)).map((s) => `${parts.slice(0, -1).join(' ')} ${s}`);
    return [hits, line];
  }

  if (cmd === '/branch') {
    const hits = BRANCH_SUBCOMMANDS.filter((s) => s.startsWith(partial)).map((s) => `${parts.slice(0, -1).join(' ')} ${s}`);
    return [hits, line];
  }

  return [[], line];
}

/**
 * 文件/目录路径补全
 *
 * @param allowedExtensions - 可选的扩展名白名单（如图片类型限制）
 */
function completeFilePath(
  partial: string,
  prefix: string,
  workingDir: string,
  dirsOnly: boolean,
  allowedExtensions?: Set<string>,
): [string[], string] {
  try {
    // 当 partial 以 / 结尾时（如 "src/"），表示列出该目录内容
    const endsWithSlash = partial.endsWith('/');
    const resolvedDir = endsWithSlash
      ? path.resolve(workingDir, partial)
      : partial
        ? path.resolve(workingDir, path.dirname(partial))
        : workingDir;

    const basename = endsWithSlash ? '' : (partial ? path.basename(partial) : '');

    // 安全检查：不允许补全工作目录之外
    const relative = path.relative(workingDir, resolvedDir);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return [[], prefix + partial];
    }

    if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
      return [[], prefix + partial];
    }

    const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
    // 当 partial 以 / 结尾时，dirPrefix 就是 partial 去掉末尾 /
    const dirPrefix = endsWithSlash
      ? partial.slice(0, -1)
      : (partial ? path.dirname(partial) : '');

    const hits: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue; // 跳过隐藏文件
      if (!entry.name.startsWith(basename)) continue;
      if (dirsOnly && !entry.isDirectory()) continue;

      // 扩展名过滤（仅非目录条目）
      if (allowedExtensions && !entry.isDirectory()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!allowedExtensions.has(ext)) continue;
      }

      const entryPath = dirPrefix && dirPrefix !== '.'
        ? `${dirPrefix}/${entry.name}`
        : entry.name;

      const suffix = entry.isDirectory() ? '/' : '';
      hits.push(prefix + entryPath + suffix);
    }

    return [hits, prefix + partial];
  } catch {
    return [[], prefix + partial];
  }
}

/**
 * 代码符号补全
 *
 * 从代码索引的内存缓存中同步查找匹配符号。
 * readline completer 要求同步返回，因此使用 getIndex() 的缓存版本
 * （不触发异步 I/O）。
 */
function completeSymbol(
  partial: string,
  codeIndexer: CodeIndexer | null,
): [string[], string] {
  const prefix = '@symbol:';

  if (!codeIndexer || !partial) {
    return [[], prefix + partial];
  }

  try {
    // 同步方式从缓存中获取索引（不触发磁盘读取）
    // CodeIndexer._cachedIndex 是 private，但 loadIndex() 会优先返回缓存
    // 这里通过类型断言访问内部缓存，确保纯同步操作
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cachedIndex = (codeIndexer as any)._cachedIndex;
    if (!cachedIndex) {
      return [[], prefix + partial];
    }

    const lowerPartial = partial.toLowerCase();
    const hits: string[] = [];
    const seen = new Set<string>();

    for (const file of cachedIndex.files) {
      for (const symbol of file.symbols) {
        if (!symbol.exported) continue;
        const lowerName = symbol.name.toLowerCase();
        if (!lowerName.startsWith(lowerPartial)) continue;
        if (seen.has(symbol.name)) continue;

        seen.add(symbol.name);
        hits.push(prefix + symbol.name);

        // 最多补全 15 个结果（避免刷屏）
        if (hits.length >= 15) break;
      }
      if (hits.length >= 15) break;
    }

    return [hits, prefix + partial];
  } catch {
    return [[], prefix + partial];
  }
}
