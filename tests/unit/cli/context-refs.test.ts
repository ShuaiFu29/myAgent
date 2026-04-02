/**
 * ContextRefParser 单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { ContextRefParser } from '../../../src/cli/context-refs.js';
import type { CodeIndexer, SymbolSearchResult } from '../../../src/core/code-indexer.js';

describe('ContextRefParser', () => {
  let tmpDir: string;
  let parser: ContextRefParser;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'context-refs-'));
    parser = new ContextRefParser({ workingDir: tmpDir });

    // 创建测试文件和目录
    fs.writeFileSync(path.join(tmpDir, 'hello.txt'), 'Hello, world!');
    fs.writeFileSync(path.join(tmpDir, 'code.ts'), 'const x = 1;\nconst y = 2;\n');
    fs.mkdirSync(path.join(tmpDir, 'src'));
    fs.writeFileSync(path.join(tmpDir, 'src', 'index.ts'), 'export default {};');
    fs.writeFileSync(path.join(tmpDir, 'src', 'utils.ts'), 'export function add(a: number, b: number) { return a + b; }');
    fs.mkdirSync(path.join(tmpDir, 'src', 'lib'));
    fs.writeFileSync(path.join(tmpDir, 'src', 'lib', 'helper.ts'), 'export const helper = true;');

    // 创建一个小图片（1x1 PNG）
    const pngHeader = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    fs.writeFileSync(path.join(tmpDir, 'test.png'), pngHeader);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('parse', () => {
    it('应正确解析 @file: 引用', () => {
      const refs = parser.parse('请看 @file:hello.txt 这个文件');
      expect(refs).toHaveLength(1);
      expect(refs[0].type).toBe('file');
      expect(refs[0].path).toBe('hello.txt');
      expect(refs[0].raw).toBe('@file:hello.txt');
      expect(refs[0].resolvedPath).toBe(path.resolve(tmpDir, 'hello.txt'));
    });

    it('应正确解析 @dir: 引用', () => {
      const refs = parser.parse('查看 @dir:src 目录');
      expect(refs).toHaveLength(1);
      expect(refs[0].type).toBe('dir');
      expect(refs[0].path).toBe('src');
    });

    it('应解析多个引用', () => {
      const refs = parser.parse('比较 @file:hello.txt 和 @file:code.ts，目录 @dir:src');
      expect(refs).toHaveLength(3);
      expect(refs[0].type).toBe('file');
      expect(refs[0].path).toBe('hello.txt');
      expect(refs[1].type).toBe('file');
      expect(refs[1].path).toBe('code.ts');
      expect(refs[2].type).toBe('dir');
      expect(refs[2].path).toBe('src');
    });

    it('没有引用时应返回空数组', () => {
      const refs = parser.parse('普通的文本消息');
      expect(refs).toHaveLength(0);
    });

    it('应支持嵌套路径', () => {
      const refs = parser.parse('@file:src/lib/helper.ts');
      expect(refs).toHaveLength(1);
      expect(refs[0].path).toBe('src/lib/helper.ts');
    });
  });

  describe('hasRefs', () => {
    it('包含引用时返回 true', () => {
      expect(parser.hasRefs('看看 @file:hello.txt')).toBe(true);
      expect(parser.hasRefs('@dir:src')).toBe(true);
    });

    it('不包含引用时返回 false', () => {
      expect(parser.hasRefs('普通文本')).toBe(false);
      expect(parser.hasRefs('email@file.com')).toBe(false); // @file 后面不是冒号
    });
  });

  describe('expand', () => {
    it('应正确展开文件引用', async () => {
      const { text, refs } = await parser.expand('内容: @file:hello.txt');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(true);
      expect(refs[0].content).toBe('Hello, world!');
      expect(text).toContain('<file path="hello.txt">');
      expect(text).toContain('Hello, world!');
      expect(text).toContain('</file>');
      expect(text).not.toContain('@file:hello.txt');
    });

    it('应正确展开目录引用', async () => {
      const { text, refs } = await parser.expand('目录: @dir:src');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(true);
      expect(text).toContain('<dir path="src">');
      expect(text).toContain('index.ts');
      expect(text).toContain('utils.ts');
      expect(text).toContain('lib/'); // 子目录应带 /
      expect(text).toContain('</dir>');
    });

    it('文件不存在时应显示错误', async () => {
      const { text, refs } = await parser.expand('看 @file:nonexistent.txt');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('文件不存在');
      expect(text).toContain('[引用失败:');
    });

    it('目录不存在时应显示错误', async () => {
      const { refs } = await parser.expand('看 @dir:nodir');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('目录不存在');
    });

    it('没有引用时应原样返回', async () => {
      const { text, refs } = await parser.expand('普通文本消息');
      expect(text).toBe('普通文本消息');
      expect(refs).toHaveLength(0);
    });

    it('应拒绝越界路径', async () => {
      const { refs } = await parser.expand('@file:../../etc/passwd');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('路径越界');
    });

    it('对目录使用 @file: 应提示错误', async () => {
      const { refs } = await parser.expand('@file:src');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('不是文件');
      expect(refs[0].error).toContain('@dir:');
    });

    it('对文件使用 @dir: 应提示错误', async () => {
      const { refs } = await parser.expand('@dir:hello.txt');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('不是目录');
      expect(refs[0].error).toContain('@file:');
    });

    it('应同时展开多个引用', async () => {
      const { text, refs } = await parser.expand('读 @file:hello.txt 和 @dir:src');
      expect(refs).toHaveLength(2);
      expect(refs[0].success).toBe(true);
      expect(refs[1].success).toBe(true);
      expect(text).toContain('<file path="hello.txt">');
      expect(text).toContain('<dir path="src">');
    });

    it('文件过大时应拒绝', async () => {
      const smallParser = new ContextRefParser({ workingDir: tmpDir, maxFileSize: 5 });
      const { refs } = await smallParser.expand('@file:hello.txt');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('文件过大');
    });
  });

  // =======================
  //  @image: 图片引用
  // =======================
  describe('@image: 图片引用', () => {
    it('应正确解析 @image: 引用', () => {
      const refs = parser.parse('看看 @image:test.png');
      expect(refs).toHaveLength(1);
      expect(refs[0].type).toBe('image');
      expect(refs[0].path).toBe('test.png');
    });

    it('应展开图片为 base64 data URL', async () => {
      const { refs } = await parser.expand('分析 @image:test.png');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(true);
      expect(refs[0].imageDataUrl).toBeDefined();
      expect(refs[0].imageDataUrl).toMatch(/^data:image\/png;base64,/);
    });

    it('不存在的图片应返回错误', async () => {
      const { refs } = await parser.expand('@image:no-such.png');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('图片不存在');
    });

    it('不支持的格式应返回错误', async () => {
      fs.writeFileSync(path.join(tmpDir, 'doc.pdf'), 'fake pdf');
      const { refs } = await parser.expand('@image:doc.pdf');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('不支持的图片格式');
    });

    it('buildContentParts 应生成多模态内容', async () => {
      const { text, refs } = await parser.expand('描述 @image:test.png');
      const parts = ContextRefParser.buildContentParts(text, refs);
      expect(parts).not.toBeNull();
      expect(parts!.length).toBe(2);
      expect(parts![0].type).toBe('text');
      expect(parts![1].type).toBe('image_url');
    });

    it('无图片时 buildContentParts 应返回 null', async () => {
      const { text, refs } = await parser.expand('读 @file:hello.txt');
      const parts = ContextRefParser.buildContentParts(text, refs);
      expect(parts).toBeNull();
    });

    it('应同时支持 @file: 和 @image:', async () => {
      const { refs } = await parser.expand('看 @file:hello.txt 和 @image:test.png');
      expect(refs).toHaveLength(2);
      expect(refs.filter(r => r.type === 'file')).toHaveLength(1);
      expect(refs.filter(r => r.type === 'image')).toHaveLength(1);
      expect(refs.every(r => r.success)).toBe(true);
    });
  });

  // =======================
  //  @symbol: 代码符号引用
  // =======================
  describe('@symbol: 代码符号引用', () => {
    it('应正确解析 @symbol: 引用', () => {
      const refs = parser.parse('解释 @symbol:AgentLoop');
      expect(refs).toHaveLength(1);
      expect(refs[0].type).toBe('symbol');
      expect(refs[0].path).toBe('AgentLoop');
      expect(refs[0].resolvedPath).toBe(''); // symbol 不需要路径解析
    });

    it('应解析含下划线和点号的符号名', () => {
      const refs = parser.parse('查看 @symbol:my_module.init');
      expect(refs).toHaveLength(1);
      expect(refs[0].path).toBe('my_module.init');
    });

    it('无 codeIndexer 时应返回错误', async () => {
      const { text, refs } = await parser.expand('查看 @symbol:AgentLoop');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('代码索引未就绪');
      expect(text).toContain('引用失败');
    });

    it('codeIndexer 找不到符号时应返回错误', async () => {
      const mockIndexer = {
        findSymbol: vi.fn().mockResolvedValue([]),
      } as unknown as CodeIndexer;

      const symbolParser = new ContextRefParser({
        workingDir: tmpDir,
        codeIndexer: mockIndexer,
      });

      const { refs } = await symbolParser.expand('@symbol:NoSuchSymbol');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(false);
      expect(refs[0].error).toContain('未找到符号');
    });

    it('应展开找到的符号为代码片段', async () => {
      // 创建一个源文件
      const sourceFile = path.join(tmpDir, 'agent.ts');
      fs.writeFileSync(sourceFile, [
        'import { something } from "./lib";',
        '',
        'export class AgentLoop {',
        '  private running = false;',
        '',
        '  async run(input: string): Promise<void> {',
        '    this.running = true;',
        '    // do work',
        '  }',
        '}',
      ].join('\n'));

      const mockResult: SymbolSearchResult[] = [{
        filePath: 'agent.ts',
        symbol: {
          name: 'AgentLoop',
          kind: 'class',
          exported: true,
          line: 3,
        },
        score: 1.0,
      }];

      const mockIndexer = {
        findSymbol: vi.fn().mockResolvedValue(mockResult),
      } as unknown as CodeIndexer;

      const symbolParser = new ContextRefParser({
        workingDir: tmpDir,
        codeIndexer: mockIndexer,
      });

      const { text, refs } = await symbolParser.expand('解释 @symbol:AgentLoop');
      expect(refs).toHaveLength(1);
      expect(refs[0].success).toBe(true);
      expect(refs[0].content).toContain('class AgentLoop');
      expect(refs[0].content).toContain('```typescript');
      // 展开的文本应包含 <symbol> 标签
      expect(text).toContain('<symbol name="AgentLoop">');
      expect(text).toContain('</symbol>');
    });

    it('setCodeIndexer 应支持延迟注入', async () => {
      const symbolParser = new ContextRefParser({ workingDir: tmpDir });

      // 初始无 indexer
      const { refs: refs1 } = await symbolParser.expand('@symbol:Foo');
      expect(refs1[0].success).toBe(false);

      // 注入 indexer
      const mockIndexer = {
        findSymbol: vi.fn().mockResolvedValue([]),
      } as unknown as CodeIndexer;
      symbolParser.setCodeIndexer(mockIndexer);

      const { refs: refs2 } = await symbolParser.expand('@symbol:Foo');
      expect(refs2[0].success).toBe(false);
      expect(refs2[0].error).toContain('未找到符号'); // 不再是"未就绪"
      expect(mockIndexer.findSymbol).toHaveBeenCalled();
    });

    it('应同时解析 @file: 和 @symbol: 引用', () => {
      const refs = parser.parse('看 @file:hello.txt 和 @symbol:AgentLoop');
      expect(refs).toHaveLength(2);
      expect(refs[0].type).toBe('file');
      expect(refs[1].type).toBe('symbol');
    });
  });
});
