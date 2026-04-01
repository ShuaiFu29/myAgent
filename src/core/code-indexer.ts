/**
 * 代码库索引器
 *
 * 扫描项目源码文件，提取函数/类/导出等符号信息，
 * 生成轻量级索引用于增强 AI 对项目的理解。
 *
 * 特性:
 * - 多语言正则提取（TypeScript/JavaScript/Python/Go/Rust/Java）
 * - 索引持久化（JSON 文件）+ 文件哈希增量更新
 * - fs.watch 实时监听 + debounce 防抖，文件保存后自动刷新
 * - 结果格式化为 System Prompt 补充段
 */

import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

/** 默认忽略目录 */
const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt',
  'coverage', '.cache', '.turbo', '__pycache__', '.venv', 'venv',
  '.idea', '.vscode', '.output', 'vendor', 'target',
]);

/** 支持索引的文件扩展名 */
const INDEXABLE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs', '.java', '.kt',
  '.rb', '.php', '.cs', '.swift', '.vue', '.svelte',
]);

/** 文件符号信息 */
export interface FileSymbols {
  /** 相对路径 */
  filePath: string;
  /** 文件哈希（用于增量更新） */
  hash: string;
  /** 提取的符号 */
  symbols: SymbolInfo[];
  /** 文件的依赖列表（import 声明） */
  dependencies?: FileDependency[];
}

/** 符号信息 */
export interface SymbolInfo {
  /** 符号名称 */
  name: string;
  /** 符号类型 */
  kind: 'function' | 'class' | 'interface' | 'type' | 'enum' | 'const' | 'export' | 'method';
  /** 是否为导出 */
  exported: boolean;
  /** 行号 */
  line: number;
  /** 简短签名（如 "function foo(a: string): boolean"） */
  signature?: string;
  /** 父类名（class extends 时） */
  extends?: string;
  /** 实现接口（class implements 时） */
  implements?: string[];
}

/** 文件依赖信息 */
export interface FileDependency {
  /** 导入来源（模块路径） */
  source: string;
  /** 导入的符号名称列表 */
  importedNames: string[];
  /** 是否为默认导入 */
  hasDefault: boolean;
  /** 是否为整体导入 (import * as ...) */
  hasNamespace: boolean;
}

/** 符号查询结果 */
export interface SymbolSearchResult {
  /** 所在文件 */
  filePath: string;
  /** 符号信息 */
  symbol: SymbolInfo;
  /** 相关性评分 (0-1) */
  score: number;
}

/** 代码库索引 */
export interface CodeIndex {
  /** 项目根目录 */
  rootDir: string;
  /** 索引创建时间 */
  createdAt: string;
  /** 索引更新时间 */
  updatedAt: string;
  /** 索引的文件 */
  files: FileSymbols[];
  /** 文件总数 */
  totalFiles: number;
  /** 符号总数 */
  totalSymbols: number;
}

export interface CodeIndexerOptions {
  /** 项目根目录 */
  workingDir: string;
  /** 索引存储目录（默认 ~/.my-agent/index/） */
  indexDir?: string;
  /** 最大扫描文件数 */
  maxFiles?: number;
  /** 最大单文件大小（字节），超过则跳过 */
  maxFileSize?: number;
}

/** 文件变更回调类型 */
export type IndexChangeCallback = (index: CodeIndex) => void;

export class CodeIndexer {
  private workingDir: string;
  private indexDir: string;
  private maxFiles: number;
  private maxFileSize: number;

  /** 内存中的最新索引（避免每次都读磁盘） */
  private _cachedIndex: CodeIndex | null = null;

  /** fs.watch 返回的 watcher 句柄列表（用于 stop） */
  private _watchers: fsSync.FSWatcher[] = [];

  /** debounce 定时器（防止短时间内多次触发重建） */
  private _debounceTimer: ReturnType<typeof setTimeout> | null = null;

  /** debounce 等待时间（毫秒） */
  private static readonly DEBOUNCE_MS = 800;

  constructor(options: CodeIndexerOptions) {
    this.workingDir = options.workingDir;
    this.indexDir = options.indexDir ?? path.join(
      process.env.HOME ?? process.env.USERPROFILE ?? '.',
      '.my-agent',
      'index',
    );
    this.maxFiles = options.maxFiles ?? 200;
    this.maxFileSize = options.maxFileSize ?? 100_000; // 100KB
  }

  /**
   * 对项目建立/更新索引
   * @returns 索引结果
   */
  async buildIndex(): Promise<CodeIndex> {
    // 尝试加载已有索引（用于增量更新）
    const existing = await this.loadIndex();
    const existingMap = new Map<string, FileSymbols>();
    if (existing) {
      for (const f of existing.files) {
        existingMap.set(f.filePath, f);
      }
    }

    // 扫描所有可索引文件
    const filePaths = await this.discoverFiles();

    // 解析每个文件
    const files: FileSymbols[] = [];
    let totalSymbols = 0;

    for (const filePath of filePaths) {
      const relPath = path.relative(this.workingDir, filePath);

      try {
        const content = await fs.readFile(filePath, 'utf-8');
        const hash = this.computeHash(content);

        // 增量更新：如果文件未变化，复用已有索引
        const cached = existingMap.get(relPath);
        if (cached && cached.hash === hash) {
          files.push(cached);
          totalSymbols += cached.symbols.length;
          continue;
        }

        // 解析新文件
        const ext = path.extname(filePath).toLowerCase();
        const symbols = this.extractSymbols(content, ext);
        const dependencies = this.extractDependencies(content, ext);

        if (symbols.length > 0) {
          files.push({
            filePath: relPath,
            hash,
            symbols,
            dependencies: dependencies.length > 0 ? dependencies : undefined,
          });
          totalSymbols += symbols.length;
        }
      } catch {
        // 文件读取或解析失败，跳过
      }
    }

    const index: CodeIndex = {
      rootDir: this.workingDir,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      files,
      totalFiles: files.length,
      totalSymbols,
    };

    // 写入内存缓存
    this._cachedIndex = index;

    // 持久化索引
    await this.saveIndex(index);

    return index;
  }

  /**
   * 增量更新单个文件的索引（文件新增或修改时使用）。
   *
   * 比 buildIndex 轻量得多：只重新解析一个文件，
   * 其余文件的符号从内存缓存中保留。
   *
   * @param absolutePath - 文件绝对路径
   * @returns 更新后的完整索引，如无变化返回 null
   */
  async updateFile(absolutePath: string): Promise<CodeIndex | null> {
    const relPath = path.relative(this.workingDir, absolutePath);
    const ext = path.extname(absolutePath).toLowerCase();

    // 跳过不可索引的文件
    if (!INDEXABLE_EXTENSIONS.has(ext)) return null;

    // 确保有基础索引
    const base = this._cachedIndex ?? await this.loadIndex();

    let content: string;
    let stat: Awaited<ReturnType<typeof fs.stat>>;
    try {
      stat = await fs.stat(absolutePath);
      if (stat.size > this.maxFileSize) return null; // 超大文件跳过
      content = await fs.readFile(absolutePath, 'utf-8');
    } catch {
      // 文件不存在（可能已被删除），转为删除处理
      return this.removeFile(absolutePath);
    }

    const hash = this.computeHash(content);

    // 查找已有记录
    const existingEntry = base?.files.find(f => f.filePath === relPath);
    if (existingEntry && existingEntry.hash === hash) {
      return null; // 内容未变化，无需更新
    }

    // 重新解析符号
    const symbols = this.extractSymbols(content, ext);
    const dependencies = this.extractDependencies(content, ext);

    const newEntry: FileSymbols = {
      filePath: relPath,
      hash,
      symbols,
      dependencies: dependencies.length > 0 ? dependencies : undefined,
    };

    // 合并到现有文件列表
    const existingFiles = base?.files ?? [];
    const filteredFiles = existingFiles.filter(f => f.filePath !== relPath);
    const newFiles = symbols.length > 0
      ? [...filteredFiles, newEntry]
      : filteredFiles; // 无符号的文件不加入索引

    const newIndex: CodeIndex = {
      rootDir: this.workingDir,
      createdAt: base?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      files: newFiles,
      totalFiles: newFiles.length,
      totalSymbols: newFiles.reduce((sum, f) => sum + f.symbols.length, 0),
    };

    this._cachedIndex = newIndex;
    await this.saveIndex(newIndex);
    return newIndex;
  }

  /**
   * 从索引中移除一个文件（文件删除时使用）。
   *
   * @param absolutePath - 文件绝对路径
   * @returns 更新后的完整索引，如文件本来就不在索引中返回 null
   */
  async removeFile(absolutePath: string): Promise<CodeIndex | null> {
    const relPath = path.relative(this.workingDir, absolutePath);
    const base = this._cachedIndex ?? await this.loadIndex();
    if (!base) return null;

    const originalCount = base.files.length;
    const newFiles = base.files.filter(f => f.filePath !== relPath);
    if (newFiles.length === originalCount) return null; // 本来就不在索引中

    const newIndex: CodeIndex = {
      ...base,
      updatedAt: new Date().toISOString(),
      files: newFiles,
      totalFiles: newFiles.length,
      totalSymbols: newFiles.reduce((sum, f) => sum + f.symbols.length, 0),
    };

    this._cachedIndex = newIndex;
    await this.saveIndex(newIndex);
    return newIndex;
  }

  /**
   * 启动文件监听器，文件变更时自动增量更新索引。
   *
   * 使用 Node.js 原生 fs.watch 递归监听项目目录，
   * 通过 debounce 防止短时间内多次触发重建。
   * 支持文件新增、修改、删除三种事件。
   *
   * @param onChange - 索引更新后的回调（接收最新 CodeIndex）
   * @returns 停止监听的函数
   */
  startWatching(onChange: IndexChangeCallback): () => void {
    // 停止已有 watcher
    this.stopWatching();

    const scheduleUpdate = (eventType: string, filename: string | null) => {
      if (!filename) return;

      // 过滤掉不需要关注的路径
      const absolutePath = path.resolve(this.workingDir, filename);
      const relative = path.relative(this.workingDir, absolutePath);

      // 忽略目录、忽略文件夹名以 . 开头的路径、忽略 node_modules 等
      const firstSegment = relative.split(path.sep)[0];
      if (IGNORED_DIRS.has(firstSegment) || firstSegment.startsWith('.')) return;

      const ext = path.extname(filename).toLowerCase();
      if (!INDEXABLE_EXTENSIONS.has(ext)) return;

      // debounce：合并 800ms 内的多次变更
      if (this._debounceTimer) {
        clearTimeout(this._debounceTimer);
      }
      this._debounceTimer = setTimeout(async () => {
        this._debounceTimer = null;
        try {
          let updatedIndex: CodeIndex | null = null;
          if (eventType === 'rename') {
            // rename 可能是删除也可能是创建，尝试更新（内部会判断文件是否存在）
            updatedIndex = await this.updateFile(absolutePath);
          } else {
            // change 事件：文件内容修改
            updatedIndex = await this.updateFile(absolutePath);
          }
          if (updatedIndex) {
            onChange(updatedIndex);
          }
        } catch {
          // watcher 回调中的错误静默忽略，不影响主进程
        }
      }, CodeIndexer.DEBOUNCE_MS);
    };

    try {
      // Node.js fs.watch 支持 recursive 选项（macOS/Windows 原生支持，Linux 需注意）
      const watcher = fsSync.watch(
        this.workingDir,
        { recursive: true, persistent: false },
        scheduleUpdate,
      );
      this._watchers.push(watcher);

      // watcher 错误时静默关闭（如目录被删除）
      watcher.on('error', () => {
        this.stopWatching();
      });
    } catch {
      // fs.watch 不支持 recursive 时降级：不监听（已有启动时一次性构建）
    }

    return () => this.stopWatching();
  }

  /** 停止所有文件监听器 */
  stopWatching(): void {
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    for (const w of this._watchers) {
      try { w.close(); } catch { /* ignore */ }
    }
    this._watchers = [];
  }

  /** 加载已有索引 */
  async loadIndex(): Promise<CodeIndex | null> {
    // 优先返回内存缓存
    if (this._cachedIndex) return this._cachedIndex;
    try {
      const indexPath = this.getIndexPath();
      const content = await fs.readFile(indexPath, 'utf-8');
      const index = JSON.parse(content) as CodeIndex;
      this._cachedIndex = index;
      return index;
    } catch {
      return null;
    }
  }

  /**
   * 获取当前索引（不重建，优先用内存缓存，其次从磁盘加载）。
   * 供 find_symbol 等工具直接查询，无需触发重新扫描。
   */
  async getIndex(): Promise<CodeIndex | null> {
    return this.loadIndex();
  }

  /** 保存索引 */
  private async saveIndex(index: CodeIndex): Promise<void> {
    try {
      await fs.mkdir(this.indexDir, { recursive: true });
      const indexPath = this.getIndexPath();
      await fs.writeFile(indexPath, JSON.stringify(index, null, 2));
    } catch {
      // 保存失败不阻塞
    }
  }

  /** 获取索引文件路径 */
  private getIndexPath(): string {
    // 用项目路径的哈希作为文件名
    const projectHash = crypto.createHash('md5').update(this.workingDir).digest('hex').slice(0, 12);
    return path.join(this.indexDir, `${projectHash}.json`);
  }

  /** 计算文件内容哈希（用于增量检测） */
  private computeHash(content: string): string {
    return crypto.createHash('md5').update(content).digest('hex').slice(0, 16);
  }

  /** 发现所有可索引文件 */
  private async discoverFiles(): Promise<string[]> {
    const files: string[] = [];

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 6 || files.length >= this.maxFiles) return;

      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });

        for (const entry of entries) {
          if (files.length >= this.maxFiles) break;

          if (entry.isDirectory()) {
            if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
            await walk(path.join(dir, entry.name), depth + 1);
          } else {
            const ext = path.extname(entry.name).toLowerCase();
            if (!INDEXABLE_EXTENSIONS.has(ext)) continue;

            const fullPath = path.join(dir, entry.name);
            try {
              const stat = await fs.stat(fullPath);
              if (stat.size <= this.maxFileSize) {
                files.push(fullPath);
              }
            } catch {
              // stat 失败跳过
            }
          }
        }
      } catch {
        // readdir 失败跳过
      }
    };

    await walk(this.workingDir, 0);
    return files;
  }

  /**
   * 从文件内容中提取符号
   * 使用正则表达式进行轻量级解析
   */
  extractSymbols(content: string, ext: string): SymbolInfo[] {
    switch (ext) {
      case '.ts':
      case '.tsx':
      case '.js':
      case '.jsx':
        return this.extractTSSymbols(content);
      case '.py':
        return this.extractPythonSymbols(content);
      case '.go':
        return this.extractGoSymbols(content);
      case '.java':
      case '.kt':
        return this.extractJavaSymbols(content);
      case '.rs':
        return this.extractRustSymbols(content);
      default:
        return this.extractTSSymbols(content); // 默认使用 TS 规则
    }
  }

  /** 提取 TypeScript/JavaScript 符号 */
  private extractTSSymbols(content: string): SymbolInfo[] {
    const symbols: SymbolInfo[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      // export function / export async function
      const funcMatch = line.match(/^(export\s+)?(?:async\s+)?function\s+(\w+)\s*(\([^)]*\))/);
      if (funcMatch) {
        const exported = !!funcMatch[1];
        const name = funcMatch[2];
        const params = funcMatch[3];
        // 尝试提取返回类型
        const retMatch = line.match(/\):\s*([^{]+)/);
        const retType = retMatch ? retMatch[1].trim() : '';
        symbols.push({
          name,
          kind: 'function',
          exported,
          line: lineNum,
          signature: `function ${name}${params}${retType ? ': ' + retType : ''}`,
        });
        continue;
      }

      // export class / class
      const classMatch = line.match(/^(export\s+)?(?:abstract\s+)?class\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([^{]+))?/);
      if (classMatch) {
        const implementsList = classMatch[4]
          ? classMatch[4].split(',').map(s => s.trim()).filter(Boolean)
          : undefined;
        symbols.push({
          name: classMatch[2],
          kind: 'class',
          exported: !!classMatch[1],
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
          extends: classMatch[3] || undefined,
          implements: implementsList,
        });
        continue;
      }

      // export interface
      const ifaceMatch = line.match(/^(export\s+)?interface\s+(\w+)(?:\s+extends\s+([^{]+))?/);
      if (ifaceMatch) {
        const extendsList = ifaceMatch[3]
          ? ifaceMatch[3].split(',').map(s => s.trim()).filter(Boolean)
          : undefined;
        symbols.push({
          name: ifaceMatch[2],
          kind: 'interface',
          exported: !!ifaceMatch[1],
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
          extends: extendsList?.[0],
        });
        continue;
      }

      // export type
      const typeMatch = line.match(/^(export\s+)?type\s+(\w+)/);
      if (typeMatch) {
        symbols.push({
          name: typeMatch[2],
          kind: 'type',
          exported: !!typeMatch[1],
          line: lineNum,
        });
        continue;
      }

      // export enum
      const enumMatch = line.match(/^(export\s+)?enum\s+(\w+)/);
      if (enumMatch) {
        symbols.push({
          name: enumMatch[2],
          kind: 'enum',
          exported: !!enumMatch[1],
          line: lineNum,
        });
        continue;
      }

      // export const / export let
      const constMatch = line.match(/^(export\s+)(?:const|let|var)\s+(\w+)/);
      if (constMatch) {
        symbols.push({
          name: constMatch[2],
          kind: 'const',
          exported: true,
          line: lineNum,
        });
        continue;
      }
    }

    return symbols;
  }

  /** 提取 Python 符号 */
  private extractPythonSymbols(content: string): SymbolInfo[] {
    const symbols: SymbolInfo[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      // def function_name(...)
      const funcMatch = line.match(/^(\s*)(?:async\s+)?def\s+(\w+)\s*(\([^)]*\))/);
      if (funcMatch) {
        const indent = funcMatch[1];
        const name = funcMatch[2];
        const params = funcMatch[3];
        const isMethod = indent.length > 0;
        const isPrivate = name.startsWith('_') && !name.startsWith('__');
        symbols.push({
          name,
          kind: isMethod ? 'method' : 'function',
          exported: !isPrivate,
          line: lineNum,
          signature: `def ${name}${params}`,
        });
        continue;
      }

      // class ClassName
      const classMatch = line.match(/^class\s+(\w+)(?:\(([^)]*)\))?/);
      if (classMatch) {
        symbols.push({
          name: classMatch[1],
          kind: 'class',
          exported: !classMatch[1].startsWith('_'),
          line: lineNum,
          signature: line.trim().replace(/:\s*$/, ''),
        });
        continue;
      }
    }

    return symbols;
  }

  /** 提取 Go 符号 */
  private extractGoSymbols(content: string): SymbolInfo[] {
    const symbols: SymbolInfo[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      // func FuncName(...)
      const funcMatch = line.match(/^func\s+(?:\([^)]*\)\s+)?(\w+)\s*(\([^)]*\))/);
      if (funcMatch) {
        const name = funcMatch[1];
        const exported = /^[A-Z]/.test(name);
        symbols.push({
          name,
          kind: 'function',
          exported,
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
        });
        continue;
      }

      // type TypeName struct/interface
      const typeMatch = line.match(/^type\s+(\w+)\s+(struct|interface)/);
      if (typeMatch) {
        const name = typeMatch[1];
        const kind = typeMatch[2] === 'interface' ? 'interface' as const : 'class' as const;
        symbols.push({
          name,
          kind,
          exported: /^[A-Z]/.test(name),
          line: lineNum,
        });
        continue;
      }
    }

    return symbols;
  }

  /** 提取 Java/Kotlin 符号 */
  private extractJavaSymbols(content: string): SymbolInfo[] {
    const symbols: SymbolInfo[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      // public/private class
      const classMatch = line.match(/(?:public|private|protected)?\s*(?:abstract|final)?\s*class\s+(\w+)/);
      if (classMatch) {
        symbols.push({
          name: classMatch[1],
          kind: 'class',
          exported: line.includes('public'),
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
        });
        continue;
      }

      // interface
      const ifaceMatch = line.match(/(?:public)?\s*interface\s+(\w+)/);
      if (ifaceMatch) {
        symbols.push({
          name: ifaceMatch[1],
          kind: 'interface',
          exported: true,
          line: lineNum,
        });
        continue;
      }

      // public method/function
      const methodMatch = line.match(/\s*(public|protected)\s+(?:static\s+)?(?:async\s+)?(\w+)\s+(\w+)\s*\(/);
      if (methodMatch) {
        const name = methodMatch[3];
        if (name !== 'if' && name !== 'for' && name !== 'while' && name !== 'switch') {
          symbols.push({
            name,
            kind: 'method',
            exported: methodMatch[1] === 'public',
            line: lineNum,
          });
        }
        continue;
      }
    }

    return symbols;
  }

  /** 提取 Rust 符号 */
  private extractRustSymbols(content: string): SymbolInfo[] {
    const symbols: SymbolInfo[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      // pub fn / fn
      const funcMatch = line.match(/^(pub\s+)?(?:async\s+)?fn\s+(\w+)/);
      if (funcMatch) {
        symbols.push({
          name: funcMatch[2],
          kind: 'function',
          exported: !!funcMatch[1],
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
        });
        continue;
      }

      // pub struct / struct
      const structMatch = line.match(/^(pub\s+)?struct\s+(\w+)/);
      if (structMatch) {
        symbols.push({
          name: structMatch[2],
          kind: 'class',
          exported: !!structMatch[1],
          line: lineNum,
        });
        continue;
      }

      // pub enum
      const enumMatch = line.match(/^(pub\s+)?enum\s+(\w+)/);
      if (enumMatch) {
        symbols.push({
          name: enumMatch[2],
          kind: 'enum',
          exported: !!enumMatch[1],
          line: lineNum,
        });
        continue;
      }

      // pub trait
      const traitMatch = line.match(/^(pub\s+)?trait\s+(\w+)/);
      if (traitMatch) {
        symbols.push({
          name: traitMatch[2],
          kind: 'interface',
          exported: !!traitMatch[1],
          line: lineNum,
        });
        continue;
      }
    }

    return symbols;
  }

  // ── 查询 API ─────────────────────────────────────────────────

  /**
   * 按名称搜索符号
   *
   * 支持精确匹配和模糊匹配（子串 + 大小写不敏感）。
   *
   * @param query - 搜索查询（符号名称或子串）
   * @param options - 搜索选项
   * @returns 匹配的符号列表，按相关性排序
   */
  async findSymbol(
    query: string,
    options?: {
      /** 只搜索导出的符号 */
      exportedOnly?: boolean;
      /** 限制符号类型 */
      kind?: SymbolInfo['kind'];
      /** 最大结果数 */
      limit?: number;
    },
  ): Promise<SymbolSearchResult[]> {
    const index = await this.getIndex();
    if (!index) return [];

    const results: SymbolSearchResult[] = [];
    const lowerQuery = query.toLowerCase();
    const limit = options?.limit ?? 20;

    for (const file of index.files) {
      for (const symbol of file.symbols) {
        // 过滤条件
        if (options?.exportedOnly && !symbol.exported) continue;
        if (options?.kind && symbol.kind !== options.kind) continue;

        // 计算匹配分数
        const score = this.calculateMatchScore(symbol.name, lowerQuery);
        if (score > 0) {
          results.push({
            filePath: file.filePath,
            symbol,
            score,
          });
        }
      }
    }

    return results
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /**
   * 获取指定文件中的所有符号
   */
  async findSymbolsInFile(filePath: string): Promise<SymbolInfo[]> {
    const index = await this.getIndex();
    if (!index) return [];

    const file = index.files.find(f => f.filePath === filePath);
    return file?.symbols ?? [];
  }

  /**
   * 按类型查找所有符号（如查找所有 class、所有 interface）
   */
  async findSymbolsByKind(kind: SymbolInfo['kind']): Promise<SymbolSearchResult[]> {
    const index = await this.getIndex();
    if (!index) return [];

    const results: SymbolSearchResult[] = [];

    for (const file of index.files) {
      for (const symbol of file.symbols) {
        if (symbol.kind === kind) {
          results.push({
            filePath: file.filePath,
            symbol,
            score: 1.0,
          });
        }
      }
    }

    return results;
  }

  /**
   * 获取指定符号的依赖关系（谁依赖了它，它依赖了谁）
   *
   * @param symbolName - 要查询的符号名称
   * @returns 依赖关系信息
   */
  async findDependencies(symbolName: string): Promise<{
    /** 定义该符号的文件 */
    definedIn: string[];
    /** 依赖（导入）该符号的文件 */
    usedBy: Array<{ filePath: string; importSource: string }>;
  }> {
    const index = await this.getIndex();
    if (!index) return { definedIn: [], usedBy: [] };

    const definedIn: string[] = [];
    const usedBy: Array<{ filePath: string; importSource: string }> = [];

    for (const file of index.files) {
      // 检查定义
      if (file.symbols.some(s => s.name === symbolName)) {
        definedIn.push(file.filePath);
      }

      // 检查导入
      if (file.dependencies) {
        for (const dep of file.dependencies) {
          if (dep.importedNames.includes(symbolName)) {
            usedBy.push({ filePath: file.filePath, importSource: dep.source });
          }
        }
      }
    }

    return { definedIn, usedBy };
  }

  /**
   * 获取指定文件的依赖列表
   */
  async getFileDependencies(filePath: string): Promise<FileDependency[]> {
    const index = await this.getIndex();
    if (!index) return [];

    const file = index.files.find(f => f.filePath === filePath);
    return file?.dependencies ?? [];
  }

  /**
   * 从文件内容中提取依赖关系（import 声明）
   */
  extractDependencies(content: string, ext: string): FileDependency[] {
    switch (ext) {
      case '.ts':
      case '.tsx':
      case '.js':
      case '.jsx':
        return this.extractTSDependencies(content);
      case '.py':
        return this.extractPythonDependencies(content);
      case '.go':
        return this.extractGoDependencies(content);
      default:
        return [];
    }
  }

  /** 提取 TS/JS 的 import 声明 */
  private extractTSDependencies(content: string): FileDependency[] {
    const deps: FileDependency[] = [];
    const lines = content.split('\n');

    for (const line of lines) {
      // import { Foo, Bar } from './module'
      const namedImport = line.match(
        /^import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]+)\})?\s+from\s+['"]([^'"]+)['"]/,
      );
      if (namedImport) {
        const defaultName = namedImport[1];
        const namedStr = namedImport[2] ?? '';
        const source = namedImport[3];
        const importedNames = namedStr
          .split(',')
          .map(s => s.trim().replace(/\s+as\s+\w+$/, ''))
          .filter(Boolean);
        if (defaultName) importedNames.push(defaultName);

        deps.push({
          source,
          importedNames,
          hasDefault: !!defaultName,
          hasNamespace: false,
        });
        continue;
      }

      // import * as Foo from './module'
      const nsImport = line.match(/^import\s+\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"]/);
      if (nsImport) {
        deps.push({
          source: nsImport[2],
          importedNames: [nsImport[1]],
          hasDefault: false,
          hasNamespace: true,
        });
        continue;
      }

      // import './module' (side-effect import)
      const sideEffectImport = line.match(/^import\s+['"]([^'"]+)['"]/);
      if (sideEffectImport) {
        deps.push({
          source: sideEffectImport[1],
          importedNames: [],
          hasDefault: false,
          hasNamespace: false,
        });
        continue;
      }
    }

    return deps;
  }

  /** 提取 Python 的 import 声明 */
  private extractPythonDependencies(content: string): FileDependency[] {
    const deps: FileDependency[] = [];
    const lines = content.split('\n');

    for (const line of lines) {
      // from module import Foo, Bar
      const fromImport = line.match(/^from\s+(\S+)\s+import\s+(.+)/);
      if (fromImport) {
        const source = fromImport[1];
        const names = fromImport[2].split(',').map(s => s.trim().replace(/\s+as\s+\w+$/, '')).filter(Boolean);
        deps.push({
          source,
          importedNames: names,
          hasDefault: false,
          hasNamespace: false,
        });
        continue;
      }

      // import module
      const simpleImport = line.match(/^import\s+(\S+)(?:\s+as\s+\w+)?$/);
      if (simpleImport) {
        deps.push({
          source: simpleImport[1],
          importedNames: [simpleImport[1]],
          hasDefault: false,
          hasNamespace: true,
        });
        continue;
      }
    }

    return deps;
  }

  /** 提取 Go 的 import 声明 */
  private extractGoDependencies(content: string): FileDependency[] {
    const deps: FileDependency[] = [];

    // 单行 import
    const singleImports = content.matchAll(/^import\s+"([^"]+)"/gm);
    for (const m of singleImports) {
      deps.push({
        source: m[1],
        importedNames: [m[1].split('/').pop() ?? m[1]],
        hasDefault: false,
        hasNamespace: true,
      });
    }

    // 多行 import (...)
    const blockMatch = content.match(/import\s*\(([\s\S]*?)\)/);
    if (blockMatch) {
      const lines = blockMatch[1].split('\n');
      for (const line of lines) {
        const impMatch = line.match(/^\s*(?:(\w+)\s+)?"([^"]+)"/);
        if (impMatch) {
          const alias = impMatch[1];
          const source = impMatch[2];
          deps.push({
            source,
            importedNames: [alias ?? source.split('/').pop() ?? source],
            hasDefault: false,
            hasNamespace: true,
          });
        }
      }
    }

    return deps;
  }

  // ── 内部辅助 ────────────────────────────────────────────────

  /** 计算符号名与查询的匹配分数 */
  private calculateMatchScore(symbolName: string, lowerQuery: string): number {
    const lowerName = symbolName.toLowerCase();

    // 精确匹配
    if (lowerName === lowerQuery) return 1.0;
    // 前缀匹配
    if (lowerName.startsWith(lowerQuery)) return 0.9;
    // 后缀匹配
    if (lowerName.endsWith(lowerQuery)) return 0.7;
    // 子串匹配
    if (lowerName.includes(lowerQuery)) return 0.5;
    // 查询是子串匹配
    if (lowerQuery.includes(lowerName)) return 0.3;
    // 不匹配
    return 0;
  }

  /**
   * 将索引格式化为 System Prompt 补充段
   * 只包含导出的符号，按文件分组
   */
  static formatIndexContext(index: CodeIndex, maxLines: number = 100): string {
    const lines: string[] = [
      '## 代码库索引',
      '',
      `已索引 ${index.totalFiles} 个文件，${index.totalSymbols} 个符号。`,
      '',
    ];

    // 按文件分组展示导出符号
    let lineCount = 4;
    for (const file of index.files) {
      if (lineCount >= maxLines) {
        lines.push(`... (已省略剩余文件)`);
        break;
      }

      const exportedSymbols = file.symbols.filter(s => s.exported);
      if (exportedSymbols.length === 0) continue;

      lines.push(`### ${file.filePath}`);
      lineCount++;

      for (const sym of exportedSymbols) {
        if (lineCount >= maxLines) break;
        const sigStr = sym.signature ? ` — \`${sym.signature}\`` : '';
        lines.push(`- ${sym.kind} **${sym.name}**${sigStr}`);
        lineCount++;
      }

      lines.push('');
      lineCount++;
    }

    return lines.join('\n');
  }
}
