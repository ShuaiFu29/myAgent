/**
 * CodeIndexer 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { CodeIndexer, type CodeIndex } from '../../../src/core/code-indexer.js';

describe('CodeIndexer', () => {
  let tmpDir: string;
  let indexDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'code-indexer-test-'));
    indexDir = path.join(tmpDir, '.index');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  // ── 符号提取：TypeScript/JavaScript ──

  describe('extractSymbols — TypeScript/JavaScript', () => {
    it('应该提取导出的函数', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
export function hello(name: string): string {
  return \`hello \${name}\`;
}

export async function fetchData(url: string): Promise<Response> {
  return fetch(url);
}

function privateHelper() {}
`;
      const symbols = indexer.extractSymbols(content, '.ts');

      expect(symbols).toHaveLength(3);

      // hello
      expect(symbols[0].name).toBe('hello');
      expect(symbols[0].kind).toBe('function');
      expect(symbols[0].exported).toBe(true);
      expect(symbols[0].signature).toContain('function hello(name: string)');

      // fetchData
      expect(symbols[1].name).toBe('fetchData');
      expect(symbols[1].kind).toBe('function');
      expect(symbols[1].exported).toBe(true);

      // privateHelper
      expect(symbols[2].name).toBe('privateHelper');
      expect(symbols[2].kind).toBe('function');
      expect(symbols[2].exported).toBe(false);
    });

    it('应该提取类和接口', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
export class UserService {
  async getUser(id: string) {}
}

export abstract class BaseHandler extends EventEmitter implements Handler {
}

export interface Config {
  apiKey: string;
}

interface InternalConfig {
  debug: boolean;
}
`;
      const symbols = indexer.extractSymbols(content, '.ts');

      const classSymbols = symbols.filter(s => s.kind === 'class');
      const ifaceSymbols = symbols.filter(s => s.kind === 'interface');

      expect(classSymbols).toHaveLength(2);
      expect(classSymbols[0].name).toBe('UserService');
      expect(classSymbols[0].exported).toBe(true);
      expect(classSymbols[1].name).toBe('BaseHandler');
      expect(classSymbols[1].exported).toBe(true);

      expect(ifaceSymbols).toHaveLength(2);
      expect(ifaceSymbols[0].name).toBe('Config');
      expect(ifaceSymbols[0].exported).toBe(true);
      expect(ifaceSymbols[1].name).toBe('InternalConfig');
      expect(ifaceSymbols[1].exported).toBe(false);
    });

    it('应该提取类型和枚举', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
export type Status = 'active' | 'inactive';
type InternalType = number;
export enum Color { Red, Green, Blue }
`;
      const symbols = indexer.extractSymbols(content, '.tsx');

      expect(symbols).toHaveLength(3);
      expect(symbols[0]).toMatchObject({ name: 'Status', kind: 'type', exported: true });
      expect(symbols[1]).toMatchObject({ name: 'InternalType', kind: 'type', exported: false });
      expect(symbols[2]).toMatchObject({ name: 'Color', kind: 'enum', exported: true });
    });

    it('应该提取 export const', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
export const MAX_RETRIES = 3;
export let counter = 0;
const internal = 'private';
`;
      const symbols = indexer.extractSymbols(content, '.js');

      expect(symbols).toHaveLength(2);
      expect(symbols[0]).toMatchObject({ name: 'MAX_RETRIES', kind: 'const', exported: true });
      expect(symbols[1]).toMatchObject({ name: 'counter', kind: 'const', exported: true });
    });
  });

  // ── 符号提取：Python ──

  describe('extractSymbols — Python', () => {
    it('应该提取函数和类', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
def hello(name):
    return f"hello {name}"

async def fetch_data(url):
    pass

class UserService:
    def get_user(self, id):
        pass

    def _private_method(self):
        pass

class _InternalHelper:
    pass
`;
      const symbols = indexer.extractSymbols(content, '.py');

      expect(symbols.length).toBeGreaterThanOrEqual(5);

      const funcs = symbols.filter(s => s.kind === 'function');
      const methods = symbols.filter(s => s.kind === 'method');
      const classes = symbols.filter(s => s.kind === 'class');

      expect(funcs).toHaveLength(2);
      expect(funcs[0].name).toBe('hello');
      expect(funcs[1].name).toBe('fetch_data');

      expect(classes).toHaveLength(2);
      expect(classes[0].name).toBe('UserService');
      expect(classes[0].exported).toBe(true);
      expect(classes[1].name).toBe('_InternalHelper');
      expect(classes[1].exported).toBe(false);

      expect(methods.length).toBeGreaterThanOrEqual(2);
      const privateMethod = methods.find(m => m.name === '_private_method');
      expect(privateMethod?.exported).toBe(false);
    });
  });

  // ── 符号提取：Go ──

  describe('extractSymbols — Go', () => {
    it('应该提取函数和类型', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
func HandleRequest(w http.ResponseWriter, r *http.Request) {
}

func helper() {
}

type Server struct {
}

type Handler interface {
}
`;
      const symbols = indexer.extractSymbols(content, '.go');

      expect(symbols).toHaveLength(4);

      expect(symbols[0]).toMatchObject({ name: 'HandleRequest', kind: 'function', exported: true });
      expect(symbols[1]).toMatchObject({ name: 'helper', kind: 'function', exported: false });
      expect(symbols[2]).toMatchObject({ name: 'Server', kind: 'class', exported: true });
      expect(symbols[3]).toMatchObject({ name: 'Handler', kind: 'interface', exported: true });
    });
  });

  // ── 符号提取：Java ──

  describe('extractSymbols — Java', () => {
    it('应该提取类和接口', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
public class UserController {
    public void handleRequest(HttpRequest req) {
    }

    private void internalMethod() {
    }
}

public interface UserRepository {
}
`;
      const symbols = indexer.extractSymbols(content, '.java');

      const classes = symbols.filter(s => s.kind === 'class');
      const ifaces = symbols.filter(s => s.kind === 'interface');
      const methods = symbols.filter(s => s.kind === 'method');

      expect(classes).toHaveLength(1);
      expect(classes[0].name).toBe('UserController');

      expect(ifaces).toHaveLength(1);
      expect(ifaces[0].name).toBe('UserRepository');

      expect(methods.length).toBeGreaterThanOrEqual(1);
      expect(methods[0].name).toBe('handleRequest');
    });
  });

  // ── 符号提取：Rust ──

  describe('extractSymbols — Rust', () => {
    it('应该提取函数、结构体、枚举和 trait', () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const content = `
pub fn handle_request(req: Request) -> Response {
}

fn helper() {
}

pub struct Server {
}

pub enum Status {
    Active,
    Inactive,
}

pub trait Handler {
}
`;
      const symbols = indexer.extractSymbols(content, '.rs');

      expect(symbols).toHaveLength(5);
      expect(symbols[0]).toMatchObject({ name: 'handle_request', kind: 'function', exported: true });
      expect(symbols[1]).toMatchObject({ name: 'helper', kind: 'function', exported: false });
      expect(symbols[2]).toMatchObject({ name: 'Server', kind: 'class', exported: true });
      expect(symbols[3]).toMatchObject({ name: 'Status', kind: 'enum', exported: true });
      expect(symbols[4]).toMatchObject({ name: 'Handler', kind: 'interface', exported: true });
    });
  });

  // ── 索引构建和持久化 ──

  describe('buildIndex', () => {
    it('应该扫描项目文件并构建索引', async () => {
      // 创建测试文件
      const srcDir = path.join(tmpDir, 'src');
      await fs.mkdir(srcDir, { recursive: true });

      await fs.writeFile(path.join(srcDir, 'main.ts'), `
export function main() {}
export class App {}
`);

      await fs.writeFile(path.join(srcDir, 'utils.ts'), `
export function formatDate(date: Date): string {
  return date.toISOString();
}
export const VERSION = '1.0.0';
`);

      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const index = await indexer.buildIndex();

      expect(index.totalFiles).toBe(2);
      expect(index.totalSymbols).toBeGreaterThanOrEqual(4); // main, App, formatDate, VERSION
      expect(index.rootDir).toBe(tmpDir);
      expect(index.files.length).toBe(2);
    });

    it('应该忽略 node_modules 和 .git 目录', async () => {
      await fs.mkdir(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, '.git', 'objects'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });

      await fs.writeFile(path.join(tmpDir, 'node_modules', 'pkg', 'index.ts'), 'export function foo() {}');
      await fs.writeFile(path.join(tmpDir, '.git', 'objects', 'test.ts'), 'export function bar() {}');
      await fs.writeFile(path.join(tmpDir, 'src', 'app.ts'), 'export function baz() {}');

      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const index = await indexer.buildIndex();

      expect(index.totalFiles).toBe(1);
      expect(index.files[0].filePath).toContain('app.ts');
    });

    it('应该跳过超大文件', async () => {
      await fs.writeFile(path.join(tmpDir, 'large.ts'), 'export function big() {}\n'.repeat(10000));
      await fs.writeFile(path.join(tmpDir, 'small.ts'), 'export function small() {}');

      // 设置较小的最大文件大小
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir, maxFileSize: 1000 });
      const index = await indexer.buildIndex();

      expect(index.totalFiles).toBe(1);
      expect(index.files[0].filePath).toContain('small.ts');
    });
  });

  // ── 增量更新 ──

  describe('incremental update', () => {
    it('应该对未修改的文件复用缓存', async () => {
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.writeFile(path.join(tmpDir, 'src', 'a.ts'), 'export function foo() {}');
      await fs.writeFile(path.join(tmpDir, 'src', 'b.ts'), 'export function bar() {}');

      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });

      // 第一次构建
      const index1 = await indexer.buildIndex();
      expect(index1.totalFiles).toBe(2);

      // 不修改任何文件，再次构建
      const index2 = await indexer.buildIndex();
      expect(index2.totalFiles).toBe(2);

      // 哈希应该相同
      for (const f1 of index1.files) {
        const f2 = index2.files.find(f => f.filePath === f1.filePath);
        expect(f2).toBeDefined();
        expect(f2!.hash).toBe(f1.hash);
      }
    });

    it('修改文件后应该更新索引', async () => {
      await fs.writeFile(path.join(tmpDir, 'app.ts'), 'export function original() {}');

      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const index1 = await indexer.buildIndex();
      expect(index1.files[0].symbols[0].name).toBe('original');

      // 修改文件
      await fs.writeFile(path.join(tmpDir, 'app.ts'), 'export function modified() {}');

      const index2 = await indexer.buildIndex();
      expect(index2.files[0].symbols[0].name).toBe('modified');
      expect(index2.files[0].hash).not.toBe(index1.files[0].hash);
    });
  });

  // ── 索引持久化 ──

  describe('persistence', () => {
    it('应该在 buildIndex 后持久化，loadIndex 后可读取', async () => {
      await fs.writeFile(path.join(tmpDir, 'app.ts'), 'export function hello() {}');

      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      await indexer.buildIndex();

      // 用新实例加载
      const indexer2 = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const loaded = await indexer2.loadIndex();

      expect(loaded).not.toBeNull();
      expect(loaded!.totalFiles).toBe(1);
      expect(loaded!.totalSymbols).toBe(1);
      expect(loaded!.files[0].symbols[0].name).toBe('hello');
    });

    it('无已有索引时 loadIndex 返回 null', async () => {
      const indexer = new CodeIndexer({ workingDir: tmpDir, indexDir });
      const loaded = await indexer.loadIndex();
      expect(loaded).toBeNull();
    });
  });

  // ── formatIndexContext ──

  describe('formatIndexContext', () => {
    it('应该格式化索引为 Markdown 上下文', () => {
      const index: CodeIndex = {
        rootDir: '/project',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        totalFiles: 2,
        totalSymbols: 3,
        files: [
          {
            filePath: 'src/main.ts',
            hash: 'abc123',
            symbols: [
              { name: 'main', kind: 'function', exported: true, line: 1, signature: 'function main()' },
              { name: 'helper', kind: 'function', exported: false, line: 5 },
            ],
          },
          {
            filePath: 'src/utils.ts',
            hash: 'def456',
            symbols: [
              { name: 'formatDate', kind: 'function', exported: true, line: 1, signature: 'function formatDate(date: Date): string' },
            ],
          },
        ],
      };

      const context = CodeIndexer.formatIndexContext(index);

      expect(context).toContain('## 代码库索引');
      expect(context).toContain('2 个文件');
      expect(context).toContain('3 个符号');
      expect(context).toContain('src/main.ts');
      expect(context).toContain('**main**');
      expect(context).toContain('`function main()`');
      // 不应包含非导出的 helper
      expect(context).not.toContain('**helper**');
      // 应包含 utils
      expect(context).toContain('src/utils.ts');
      expect(context).toContain('**formatDate**');
    });

    it('应该遵守 maxLines 限制', () => {
      const files = [];
      for (let i = 0; i < 50; i++) {
        files.push({
          filePath: `src/file${i}.ts`,
          hash: `hash${i}`,
          symbols: [
            { name: `func${i}`, kind: 'function' as const, exported: true, line: 1 },
          ],
        });
      }

      const index: CodeIndex = {
        rootDir: '/project',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        totalFiles: 50,
        totalSymbols: 50,
        files,
      };

      const context = CodeIndexer.formatIndexContext(index, 20);
      const lines = context.split('\n');
      // 应该在 maxLines 附近截断
      expect(lines.length).toBeLessThanOrEqual(25); // 一些余量
      expect(context).toContain('已省略剩余文件');
    });
  });
});
