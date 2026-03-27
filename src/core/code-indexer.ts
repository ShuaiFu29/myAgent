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
  /** 索引存储目录（默认 ~/.my-claude-code/index/） */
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
      '.my-claude-code',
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

        if (symbols.length > 0) {
          files.push({ filePath: relPath, hash, symbols });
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

    const newEntry: FileSymbols = { filePath: relPath, hash, symbols };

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
        symbols.push({
          name: classMatch[2],
          kind: 'class',
          exported: !!classMatch[1],
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
        });
        continue;
      }

      // export interface
      const ifaceMatch = line.match(/^(export\s+)?interface\s+(\w+)(?:\s+extends\s+([^{]+))?/);
      if (ifaceMatch) {
        symbols.push({
          name: ifaceMatch[2],
          kind: 'interface',
          exported: !!ifaceMatch[1],
          line: lineNum,
          signature: line.trim().replace(/\s*\{.*$/, ''),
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
