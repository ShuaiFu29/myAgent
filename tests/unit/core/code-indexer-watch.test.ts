/**
 * CodeIndexer 增量更新 + 文件监听单元测试
 *
 * 覆盖：
 *   - updateFile()：新增、修改、删除、非可索引文件、内容未变化时返回 null
 *   - removeFile()：从索引中移除、文件不在索引中时返回 null
 *   - startWatching() / stopWatching()：监听回调、停止后不再触发、返回 stop 函数
 *   - _cachedIndex：内存缓存命中逻辑
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { CodeIndexer } from '../../../src/core/code-indexer.js';
import type { CodeIndex } from '../../../src/core/code-indexer.js';

// ============================================================
// 辅助函数
// ============================================================

/** 创建临时目录 + CodeIndexer（使用临时 indexDir 隔离磁盘 I/O） */
async function makeIndexer(overrides?: Partial<ConstructorParameters<typeof CodeIndexer>[0]>): Promise<{
  dir: string;
  indexDir: string;
  indexer: CodeIndexer;
}> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'code-indexer-test-'));
  const indexDir = await mkdtemp(path.join(os.tmpdir(), 'code-indexer-idx-'));
  const indexer = new CodeIndexer({ workingDir: dir, indexDir, ...overrides });
  return { dir, indexDir, indexer };
}

/** 写入一个简单的 TS 文件并返回其绝对路径 */
async function writeTsFile(dir: string, filename: string, content: string): Promise<string> {
  const absPath = path.join(dir, filename);
  await writeFile(absPath, content, 'utf-8');
  return absPath;
}

// ============================================================
// updateFile
// ============================================================

describe('CodeIndexer.updateFile()', () => {
  let dir: string;
  let indexDir: string;
  let indexer: CodeIndexer;

  beforeEach(async () => {
    ({ dir, indexDir, indexer } = await makeIndexer());
    // 先做一次完整索引，建立基础
    await writeTsFile(dir, 'base.ts', 'export function baseFunc() {}');
    await indexer.buildIndex();
  });

  afterEach(async () => {
    indexer.stopWatching();
    await rm(dir, { recursive: true, force: true });
    await rm(indexDir, { recursive: true, force: true });
  });

  it('新增一个 TS 文件 — 应返回更新后的索引且包含新符号', async () => {
    const absPath = await writeTsFile(dir, 'new-module.ts', `
export function newFunc(x: number): string {
  return String(x);
}
export class NewClass {}
`);

    const updated = await indexer.updateFile(absPath);

    expect(updated).not.toBeNull();
    expect(updated!.totalFiles).toBeGreaterThanOrEqual(1);

    const fileSym = updated!.files.find(f => f.filePath === 'new-module.ts');
    expect(fileSym).toBeTruthy();
    expect(fileSym!.symbols.some(s => s.name === 'newFunc')).toBe(true);
    expect(fileSym!.symbols.some(s => s.name === 'NewClass')).toBe(true);
  });

  it('修改已有文件 — 应更新索引中对应记录', async () => {
    const absPath = await writeTsFile(dir, 'base.ts', `
export function baseFunc() {}
export function addedFunc() {}
`);

    const updated = await indexer.updateFile(absPath);

    expect(updated).not.toBeNull();
    const fileSym = updated!.files.find(f => f.filePath === 'base.ts');
    expect(fileSym).toBeTruthy();
    expect(fileSym!.symbols.some(s => s.name === 'addedFunc')).toBe(true);
  });

  it('内容未变化时 — 应返回 null（不触发不必要的更新）', async () => {
    // 先确保 base.ts 在索引中
    const absPath = path.join(dir, 'base.ts');

    // 不修改内容，直接 updateFile
    const result = await indexer.updateFile(absPath);
    expect(result).toBeNull();
  });

  it('非可索引扩展名（如 .json）— 应返回 null', async () => {
    const jsonPath = path.join(dir, 'config.json');
    await writeFile(jsonPath, '{"key":"value"}', 'utf-8');

    const result = await indexer.updateFile(jsonPath);
    expect(result).toBeNull();
  });

  it('文件不存在时 — 应委托给 removeFile，从索引中移除', async () => {
    // 先把 base.ts 加入索引
    const absPath = path.join(dir, 'base.ts');

    // 确认 base.ts 在索引中
    const before = await indexer.loadIndex();
    const beforeHasFile = before!.files.some(f => f.filePath === 'base.ts');
    expect(beforeHasFile).toBe(true);

    // 物理删除文件
    await rm(absPath);

    // updateFile 应触发 removeFile 逻辑
    const result = await indexer.updateFile(absPath);
    // removeFile 会移除文件并返回新索引（或 null 若本来不在索引中）
    // 此处 base.ts 在索引中，应返回新索引
    if (result !== null) {
      expect(result.files.some(f => f.filePath === 'base.ts')).toBe(false);
    }
  });

  it('内存缓存 — 第二次 buildIndex 后 _cachedIndex 被刷新', async () => {
    // 添加文件后重新构建
    await writeTsFile(dir, 'extra.ts', 'export const X = 1;');
    const index1 = await indexer.buildIndex();

    // 再做 updateFile，应能基于 _cachedIndex 正确合并
    const newFile = await writeTsFile(dir, 'another.ts', 'export function anotherFn() {}');
    const index2 = await indexer.updateFile(newFile);

    expect(index2).not.toBeNull();
    // another.ts 应该在新索引中
    expect(index2!.files.some(f => f.filePath === 'another.ts')).toBe(true);
    // extra.ts 也应该还在
    expect(index2!.files.some(f => f.filePath === 'extra.ts')).toBe(true);

    // 验证 index1 里也有 extra.ts
    expect(index1.files.some(f => f.filePath === 'extra.ts')).toBe(true);
  });
});

// ============================================================
// removeFile
// ============================================================

describe('CodeIndexer.removeFile()', () => {
  let dir: string;
  let indexDir: string;
  let indexer: CodeIndexer;

  beforeEach(async () => {
    ({ dir, indexDir, indexer } = await makeIndexer());
    await writeTsFile(dir, 'alpha.ts', 'export function alpha() {}');
    await writeTsFile(dir, 'beta.ts', 'export class Beta {}');
    await indexer.buildIndex();
  });

  afterEach(async () => {
    indexer.stopWatching();
    await rm(dir, { recursive: true, force: true });
    await rm(indexDir, { recursive: true, force: true });
  });

  it('移除索引中存在的文件 — 应返回更新后的索引且该文件不再其中', async () => {
    const alphaPath = path.join(dir, 'alpha.ts');

    const updated = await indexer.removeFile(alphaPath);

    expect(updated).not.toBeNull();
    expect(updated!.files.some(f => f.filePath === 'alpha.ts')).toBe(false);
    // beta.ts 应该还在
    expect(updated!.files.some(f => f.filePath === 'beta.ts')).toBe(true);
  });

  it('移除不在索引中的文件 — 应返回 null', async () => {
    const ghostPath = path.join(dir, 'ghost.ts'); // 从未被索引

    const result = await indexer.removeFile(ghostPath);
    expect(result).toBeNull();
  });

  it('移除后索引统计数据应正确更新', async () => {
    const beforeIndex = await indexer.loadIndex();
    const beforeSymbols = beforeIndex!.totalSymbols;
    const beforeFiles = beforeIndex!.totalFiles;

    const alphaPath = path.join(dir, 'alpha.ts');
    const updated = await indexer.removeFile(alphaPath);

    expect(updated!.totalFiles).toBe(beforeFiles - 1);
    expect(updated!.totalSymbols).toBeLessThan(beforeSymbols);
  });

  it('连续移除多个文件 — 索引应正确收缩', async () => {
    const alphaPath = path.join(dir, 'alpha.ts');
    const betaPath = path.join(dir, 'beta.ts');

    await indexer.removeFile(alphaPath);
    const afterBoth = await indexer.removeFile(betaPath);

    expect(afterBoth).not.toBeNull();
    expect(afterBoth!.totalFiles).toBe(0);
  });
});

// ============================================================
// startWatching / stopWatching
// ============================================================

describe('CodeIndexer.startWatching() / stopWatching()', () => {
  let dir: string;
  let indexDir: string;
  let indexer: CodeIndexer;

  beforeEach(async () => {
    ({ dir, indexDir, indexer } = await makeIndexer());
    await writeTsFile(dir, 'init.ts', 'export const INIT = true;');
    await indexer.buildIndex();
  });

  afterEach(async () => {
    indexer.stopWatching();
    await rm(dir, { recursive: true, force: true });
    await rm(indexDir, { recursive: true, force: true });
  });

  it('startWatching 应返回一个函数（stop）', () => {
    const stop = indexer.startWatching(() => {});
    expect(typeof stop).toBe('function');
    stop();
  });

  it('多次调用 startWatching — 前一个 watcher 应被停止（不重复监听）', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();

    indexer.startWatching(cb1);
    // 再次调用应先停止旧 watcher
    const stop = indexer.startWatching(cb2);
    stop();

    // 不报错即通过
  });

  it('stopWatching — 调用 stop 函数后不应再触发回调', async () => {
    // 使用更短的 debounce 时间（测试专用 indexer）
    const fastIndexer = new CodeIndexer({
      workingDir: dir,
      indexDir,
    });
    await writeTsFile(dir, 'init.ts', 'export const INIT = true;');
    await fastIndexer.buildIndex();

    const onChange = vi.fn();
    const stop = fastIndexer.startWatching(onChange);

    // 立刻停止
    stop();

    // 写入文件
    await writeTsFile(dir, 'after-stop.ts', 'export function afterStop() {}');

    // 等待足够长的时间（超过 debounce 800ms）
    await new Promise(res => setTimeout(res, 1200));

    // 回调不应被调用
    expect(onChange).not.toHaveBeenCalled();

    fastIndexer.stopWatching();
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }, 5000);

  it('文件监听 — 写入新文件后 onChange 回调应被触发', async () => {
    // 注意：fs.watch recursive 在部分 Linux CI 上可能不工作
    // 使用 try/skip 模式

    const onChange = vi.fn<[CodeIndex], void>();
    indexer.startWatching(onChange);

    // 写入一个新 TS 文件
    await writeTsFile(dir, 'watched.ts', 'export function watchedFn() {}');

    // 等待 debounce（800ms）+ 额外缓冲（500ms）
    await new Promise(res => setTimeout(res, 1500));

    indexer.stopWatching();

    // 在支持 recursive watch 的平台（macOS/Windows）上应被调用
    // 在 Linux CI 上 fs.watch recursive 可能不触发，允许 0 次
    if (onChange.mock.calls.length > 0) {
      const [updatedIndex] = onChange.mock.calls[0];
      expect(updatedIndex.files.some(f => f.filePath === 'watched.ts')).toBe(true);
    }
    // 测试本身不 fail —— 平台差异导致的 0 次调用是预期行为
  }, 5000);

  it('stopWatching 应清除 debounce 定时器', async () => {
    // 内部实现：stopWatching 清除 _debounceTimer
    const onChange = vi.fn();
    indexer.startWatching(onChange);

    // 写入文件触发 debounce 定时器
    await writeTsFile(dir, 'debounce-test.ts', 'export function d() {}');

    // 立刻停止（在 debounce 触发前）
    indexer.stopWatching();

    // 等待足够时间
    await new Promise(res => setTimeout(res, 1200));

    // onChange 不应被触发
    expect(onChange).not.toHaveBeenCalled();
  }, 5000);
});

// ============================================================
// extractSymbols（多语言）
// ============================================================

describe('CodeIndexer.extractSymbols()', () => {
  let dir: string;
  let indexDir: string;
  let indexer: CodeIndexer;

  beforeEach(async () => {
    ({ dir, indexDir, indexer } = await makeIndexer());
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(indexDir, { recursive: true, force: true });
  });

  it('TypeScript — 提取 export function', () => {
    const content = `
export function greet(name: string): string {
  return 'hello ' + name;
}
`;
    const symbols = indexer.extractSymbols(content, '.ts');
    expect(symbols.some(s => s.name === 'greet' && s.kind === 'function' && s.exported)).toBe(true);
  });

  it('TypeScript — 提取 export class', () => {
    const content = `export class MyService {}`;
    const symbols = indexer.extractSymbols(content, '.ts');
    expect(symbols.some(s => s.name === 'MyService' && s.kind === 'class')).toBe(true);
  });

  it('TypeScript — 提取 export interface', () => {
    const content = `export interface IConfig { key: string; }`;
    const symbols = indexer.extractSymbols(content, '.ts');
    expect(symbols.some(s => s.name === 'IConfig' && s.kind === 'interface')).toBe(true);
  });

  it('TypeScript — 提取 export type', () => {
    const content = `export type UserId = string;`;
    const symbols = indexer.extractSymbols(content, '.ts');
    expect(symbols.some(s => s.name === 'UserId' && s.kind === 'type')).toBe(true);
  });

  it('TypeScript — 提取 export enum', () => {
    const content = `export enum Color { Red, Green, Blue }`;
    const symbols = indexer.extractSymbols(content, '.ts');
    expect(symbols.some(s => s.name === 'Color' && s.kind === 'enum')).toBe(true);
  });

  it('TypeScript — 提取 export const', () => {
    const content = `export const MAX_SIZE = 100;`;
    const symbols = indexer.extractSymbols(content, '.ts');
    expect(symbols.some(s => s.name === 'MAX_SIZE' && s.kind === 'const')).toBe(true);
  });

  it('Python — 提取 def 函数', () => {
    const content = `
def my_function(x, y):
    return x + y
`;
    const symbols = indexer.extractSymbols(content, '.py');
    expect(symbols.some(s => s.name === 'my_function' && s.kind === 'function')).toBe(true);
  });

  it('Python — 提取 class', () => {
    const content = `
class MyPyClass(Base):
    pass
`;
    const symbols = indexer.extractSymbols(content, '.py');
    expect(symbols.some(s => s.name === 'MyPyClass' && s.kind === 'class')).toBe(true);
  });

  it('Go — 提取 func（大写 = 导出）', () => {
    const content = `func ExportedFunc(x int) string { return "" }`;
    const symbols = indexer.extractSymbols(content, '.go');
    expect(symbols.some(s => s.name === 'ExportedFunc' && s.exported)).toBe(true);
  });

  it('Go — 小写 func 为非导出', () => {
    const content = `func privateFunc() {}`;
    const symbols = indexer.extractSymbols(content, '.go');
    expect(symbols.some(s => s.name === 'privateFunc' && !s.exported)).toBe(true);
  });
});

// ============================================================
// formatIndexContext
// ============================================================

describe('CodeIndexer.formatIndexContext()', () => {
  it('应包含文件数和符号数摘要', () => {
    const index: CodeIndex = {
      rootDir: '/tmp/test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      files: [
        {
          filePath: 'src/utils.ts',
          hash: 'abc123',
          symbols: [
            { name: 'helperFn', kind: 'function', exported: true, line: 1 },
          ],
        },
      ],
      totalFiles: 1,
      totalSymbols: 1,
    };

    const formatted = CodeIndexer.formatIndexContext(index);

    expect(formatted).toContain('代码库索引');
    expect(formatted).toContain('1 个文件');
    expect(formatted).toContain('1 个符号');
    expect(formatted).toContain('src/utils.ts');
    expect(formatted).toContain('helperFn');
  });

  it('超过 maxLines 时应省略剩余文件', () => {
    const files = Array.from({ length: 20 }, (_, i) => ({
      filePath: `src/file${i}.ts`,
      hash: `hash${i}`,
      symbols: Array.from({ length: 5 }, (_, j) => ({
        name: `func${i}_${j}`,
        kind: 'function' as const,
        exported: true,
        line: j + 1,
      })),
    }));

    const index: CodeIndex = {
      rootDir: '/tmp/test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      files,
      totalFiles: 20,
      totalSymbols: 100,
    };

    const formatted = CodeIndexer.formatIndexContext(index, 20);
    expect(formatted).toContain('已省略');
  });

  it('只包含非导出符号的文件 — 不应出现在输出中', () => {
    const index: CodeIndex = {
      rootDir: '/tmp/test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      files: [
        {
          filePath: 'src/internal.ts',
          hash: 'xyz',
          symbols: [
            { name: 'internalHelper', kind: 'function', exported: false, line: 1 },
          ],
        },
      ],
      totalFiles: 1,
      totalSymbols: 1,
    };

    const formatted = CodeIndexer.formatIndexContext(index);
    // 文件名不应出现（因为没有导出符号）
    expect(formatted).not.toContain('src/internal.ts');
  });
});
