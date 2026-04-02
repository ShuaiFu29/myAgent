/**
 * Tab 补全引擎单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { createCompleter } from '../../../src/cli/completer.js';
import type { CodeIndexer } from '../../../src/core/code-indexer.js';

describe('createCompleter', () => {
  let tmpDir: string;
  let completer: ReturnType<typeof createCompleter>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'completer-'));
    completer = createCompleter({ workingDir: tmpDir });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // =======================
  //  斜杠命令补全
  // =======================
  describe('斜杠命令补全', () => {
    it('应补全匹配的命令', () => {
      const [hits, partial] = completer('/he');
      expect(hits).toEqual(['/help']);
      expect(partial).toBe('/he');
    });

    it('应返回多个匹配结果', () => {
      const [hits] = completer('/s');
      expect(hits).toContain('/save');
      expect(hits).toContain('/status');
      expect(hits).toContain('/sessions');
      expect(hits.length).toBeGreaterThanOrEqual(3);
    });

    it('无匹配时返回空数组', () => {
      const [hits] = completer('/zzz');
      expect(hits).toEqual([]);
    });

    it('单独 / 应返回所有命令', () => {
      const [hits] = completer('/');
      expect(hits.length).toBeGreaterThanOrEqual(14); // 至少 14 个斜杠命令
    });

    it('应匹配 /exit 和 /quit', () => {
      // /ex 现在同时匹配 /exit 和 /export
      const [hits1] = completer('/ex');
      expect(hits1).toContain('/exit');
      expect(hits1).toContain('/export');
      const [hits2] = completer('/qu');
      expect(hits2).toEqual(['/quit']);
    });
  });

  // =======================
  //  子命令补全
  // =======================
  describe('子命令补全', () => {
    it('/run 应补全子命令', () => {
      const [hits, partial] = completer('/run re');
      expect(hits).toContain('/run review');
      expect(hits).toContain('/run refactor');
      expect(hits.length).toBe(2);
      expect(partial).toBe('/run re');
    });

    it('/run 空子命令应返回所有子命令', () => {
      const [hits] = completer('/run ');
      expect(hits.length).toBeGreaterThanOrEqual(5);
      expect(hits).toContain('/run review');
      expect(hits).toContain('/run test');
      expect(hits).toContain('/run explain');
      expect(hits).toContain('/run fix');
      expect(hits).toContain('/run refactor');
      expect(hits).toContain('/run doc');
    });

    it('/conv 应补全子命令', () => {
      const [hits] = completer('/conv s');
      expect(hits).toContain('/conv save');
      expect(hits).toContain('/conv switch');
    });

    it('/conversation 也应补全子命令', () => {
      const [hits] = completer('/conversation l');
      expect(hits).toEqual(['/conversation list']);
    });

    it('/memory 应补全子命令', () => {
      const [hits] = completer('/memory a');
      expect(hits).toEqual(['/memory add']);
    });

    it('无匹配子命令时返回空', () => {
      const [hits] = completer('/run zzz');
      expect(hits).toEqual([]);
    });

    it('不支持子命令的命令返回空', () => {
      const [hits] = completer('/help foo');
      expect(hits).toEqual([]);
    });
  });

  // =======================
  //  @file: 路径补全
  // =======================
  describe('@file: 路径补全', () => {
    beforeEach(() => {
      // 创建测试目录结构
      fs.writeFileSync(path.join(tmpDir, 'readme.md'), 'hello');
      fs.writeFileSync(path.join(tmpDir, 'readme.txt'), 'world');
      fs.writeFileSync(path.join(tmpDir, 'package.json'), '{}');
      fs.mkdirSync(path.join(tmpDir, 'src'));
      fs.writeFileSync(path.join(tmpDir, 'src', 'index.ts'), '');
      fs.writeFileSync(path.join(tmpDir, 'src', 'utils.ts'), '');
      fs.mkdirSync(path.join(tmpDir, 'src', 'lib'));
      fs.writeFileSync(path.join(tmpDir, 'src', 'lib', 'helper.ts'), '');
      // 隐藏文件 — 应被过滤
      fs.writeFileSync(path.join(tmpDir, '.gitignore'), '');
    });

    it('应补全根目录下的文件', () => {
      const [hits, partial] = completer('@file:read');
      expect(hits).toContain('@file:readme.md');
      expect(hits).toContain('@file:readme.txt');
      expect(partial).toBe('@file:read');
    });

    it('应补全子目录路径', () => {
      const [hits] = completer('@file:src/');
      expect(hits).toContain('@file:src/index.ts');
      expect(hits).toContain('@file:src/utils.ts');
      expect(hits).toContain('@file:src/lib/');
    });

    it('应补全子目录中的文件', () => {
      const [hits] = completer('@file:src/in');
      expect(hits).toEqual(['@file:src/index.ts']);
    });

    it('应补全嵌套目录中的文件', () => {
      const [hits] = completer('@file:src/lib/h');
      expect(hits).toEqual(['@file:src/lib/helper.ts']);
    });

    it('空路径应列出根目录下所有非隐藏文件', () => {
      const [hits] = completer('@file:');
      expect(hits).toContain('@file:readme.md');
      expect(hits).toContain('@file:package.json');
      expect(hits).toContain('@file:src/');
      // 不包含隐藏文件
      expect(hits).not.toContain('@file:.gitignore');
    });

    it('应跳过隐藏文件', () => {
      const [hits] = completer('@file:.');
      expect(hits).toEqual([]);
    });

    it('无匹配时返回空数组', () => {
      const [hits] = completer('@file:nonexistent');
      expect(hits).toEqual([]);
    });

    it('目录项应带尾斜杠后缀', () => {
      const [hits] = completer('@file:sr');
      expect(hits).toEqual(['@file:src/']);
    });

    it('行中间包含 @file: 也应补全', () => {
      const [hits] = completer('请读取 @file:read');
      expect(hits).toContain('@file:readme.md');
    });
  });

  // =======================
  //  @dir: 路径补全
  // =======================
  describe('@dir: 路径补全', () => {
    beforeEach(() => {
      fs.mkdirSync(path.join(tmpDir, 'src'));
      fs.mkdirSync(path.join(tmpDir, 'src', 'components'));
      fs.mkdirSync(path.join(tmpDir, 'docs'));
      fs.writeFileSync(path.join(tmpDir, 'readme.md'), '');
    });

    it('应只补全目录', () => {
      const [hits] = completer('@dir:');
      // 只包含目录
      expect(hits).toContain('@dir:src/');
      expect(hits).toContain('@dir:docs/');
      // 不包含文件
      expect(hits).not.toContain('@dir:readme.md');
    });

    it('应补全子目录', () => {
      const [hits] = completer('@dir:src/');
      expect(hits).toContain('@dir:src/components/');
    });

    it('应补全部分匹配', () => {
      const [hits] = completer('@dir:do');
      expect(hits).toEqual(['@dir:docs/']);
    });
  });

  // =======================
  //  安全边界检查
  // =======================
  describe('安全边界检查', () => {
    it('不应补全工作目录之外的路径 (..)', () => {
      const [hits] = completer('@file:../');
      expect(hits).toEqual([]);
    });

    it('不应补全绝对路径', () => {
      const [hits] = completer('@file:/etc/');
      // 由于 @file: 后面跟 /etc 不会匹配 \S*$ 中的正确分组
      // 实际上 path.resolve(workingDir, '/etc') 是绝对路径,
      // relative 会包含 '..' 或是绝对路径
      expect(hits).toEqual([]);
    });
  });

  // =======================
  //  普通文本（无补全）
  // =======================
  describe('普通文本输入', () => {
    it('非斜杠、非引用文本不触发补全', () => {
      const [hits] = completer('hello world');
      expect(hits).toEqual([]);
    });

    it('空输入不触发补全', () => {
      const [hits] = completer('');
      expect(hits).toEqual([]);
    });
  });

  // =======================
  //  @symbol: 代码符号补全
  // =======================
  describe('@symbol: 代码符号补全', () => {
    it('无 codeIndexer 时应返回空结果', () => {
      const [hits, partial] = completer('@symbol:Agent');
      expect(hits).toEqual([]);
      expect(partial).toBe('@symbol:Agent');
    });

    it('空 partial 时应返回空结果', () => {
      const [hits] = completer('@symbol:');
      expect(hits).toEqual([]);
    });

    it('有 codeIndexer 但无缓存时应返回空结果', () => {
      const mockIndexer = {} as CodeIndexer;
      const comp = createCompleter({ workingDir: tmpDir, codeIndexer: mockIndexer });
      const [hits] = comp('@symbol:Agent');
      expect(hits).toEqual([]);
    });

    it('应从缓存索引中补全符号', () => {
      const mockIndexer = {
        _cachedIndex: {
          files: [
            {
              symbols: [
                { name: 'AgentLoop', kind: 'class', exported: true, line: 10 },
                { name: 'AgentConfig', kind: 'interface', exported: true, line: 1 },
                { name: 'privateHelper', kind: 'function', exported: false, line: 20 },
                { name: 'AgentError', kind: 'class', exported: true, line: 30 },
              ],
            },
          ],
        },
      } as unknown as CodeIndexer;

      const comp = createCompleter({ workingDir: tmpDir, codeIndexer: mockIndexer });
      const [hits, partial] = comp('@symbol:Agent');
      expect(partial).toBe('@symbol:Agent');
      expect(hits).toContain('@symbol:AgentLoop');
      expect(hits).toContain('@symbol:AgentConfig');
      expect(hits).toContain('@symbol:AgentError');
      // 非 exported 的不应出现
      expect(hits).not.toContain('@symbol:privateHelper');
    });

    it('应去重相同名称的符号', () => {
      const mockIndexer = {
        _cachedIndex: {
          files: [
            { symbols: [{ name: 'Foo', kind: 'class', exported: true, line: 1 }] },
            { symbols: [{ name: 'Foo', kind: 'class', exported: true, line: 5 }] },
          ],
        },
      } as unknown as CodeIndexer;

      const comp = createCompleter({ workingDir: tmpDir, codeIndexer: mockIndexer });
      const [hits] = comp('@symbol:Fo');
      expect(hits).toEqual(['@symbol:Foo']);
    });

    it('应限制最多 15 个结果', () => {
      const symbols = Array.from({ length: 20 }, (_, i) => ({
        name: `Symbol${i}`,
        kind: 'class',
        exported: true,
        line: i + 1,
      }));
      const mockIndexer = {
        _cachedIndex: { files: [{ symbols }] },
      } as unknown as CodeIndexer;

      const comp = createCompleter({ workingDir: tmpDir, codeIndexer: mockIndexer });
      const [hits] = comp('@symbol:Symbol');
      expect(hits.length).toBeLessThanOrEqual(15);
    });

    it('setCodeIndexer 应支持延迟注入', () => {
      const comp = createCompleter({ workingDir: tmpDir });

      // 初始无 indexer
      const [hits1] = comp('@symbol:Agent');
      expect(hits1).toEqual([]);

      // 注入 indexer
      const mockIndexer = {
        _cachedIndex: {
          files: [
            { symbols: [{ name: 'AgentLoop', kind: 'class', exported: true, line: 10 }] },
          ],
        },
      } as unknown as CodeIndexer;
      comp.setCodeIndexer(mockIndexer);

      const [hits2] = comp('@symbol:Agent');
      expect(hits2).toContain('@symbol:AgentLoop');
    });

    it('行中间包含 @symbol: 也应补全', () => {
      const mockIndexer = {
        _cachedIndex: {
          files: [
            { symbols: [{ name: 'MyClass', kind: 'class', exported: true, line: 1 }] },
          ],
        },
      } as unknown as CodeIndexer;

      const comp = createCompleter({ workingDir: tmpDir, codeIndexer: mockIndexer });
      const [hits] = comp('解释 @symbol:My');
      expect(hits).toContain('@symbol:MyClass');
    });
  });
});
