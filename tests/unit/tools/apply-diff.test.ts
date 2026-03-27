/**
 * apply_diff 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createApplyDiffTool, parseDiffBlocks, applyDiffBlock } from '../../../src/tools/apply-diff.js';

describe('apply_diff', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createApplyDiffTool>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'applydiff-test-'));
    tool = createApplyDiffTool(tmpDir);

    // 创建测试文件
    await fs.writeFile(
      path.join(tmpDir, 'test.ts'),
      [
        'function greet(name: string): string {',
        '  return `Hello, ${name}!`;',
        '}',
        '',
        'function add(a: number, b: number): number {',
        '  return a + b;',
        '}',
      ].join('\n'),
    );
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  // === parseDiffBlocks 解析测试 ===

  describe('parseDiffBlocks', () => {
    it('应正确解析单个 SEARCH/REPLACE 块', () => {
      const diff = [
        '<<<<<<< SEARCH',
        'old content',
        '=======',
        'new content',
        '>>>>>>> REPLACE',
      ].join('\n');

      const blocks = parseDiffBlocks(diff);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].search).toBe('old content');
      expect(blocks[0].replace).toBe('new content');
    });

    it('应正确解析多个 SEARCH/REPLACE 块', () => {
      const diff = [
        '<<<<<<< SEARCH',
        'first old',
        '=======',
        'first new',
        '>>>>>>> REPLACE',
        '<<<<<<< SEARCH',
        'second old',
        '=======',
        'second new',
        '>>>>>>> REPLACE',
      ].join('\n');

      const blocks = parseDiffBlocks(diff);
      expect(blocks).toHaveLength(2);
      expect(blocks[0].search).toBe('first old');
      expect(blocks[0].replace).toBe('first new');
      expect(blocks[1].search).toBe('second old');
      expect(blocks[1].replace).toBe('second new');
    });

    it('应支持多行内容', () => {
      const diff = [
        '<<<<<<< SEARCH',
        'line 1',
        'line 2',
        'line 3',
        '=======',
        'new line 1',
        'new line 2',
        '>>>>>>> REPLACE',
      ].join('\n');

      const blocks = parseDiffBlocks(diff);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].search).toBe('line 1\nline 2\nline 3');
      expect(blocks[0].replace).toBe('new line 1\nnew line 2');
    });

    it('缺少 ======= 分隔符应抛出错误', () => {
      const diff = [
        '<<<<<<< SEARCH',
        'old content',
        '>>>>>>> REPLACE',
      ].join('\n');

      // 这里 "old content" 和 ">>>>>>> REPLACE" 都不是 "======="，
      // 所以会一直找不到 =======，最终 i >= lines.length 抛错
      expect(() => parseDiffBlocks(diff)).toThrow('缺少 =======');
    });

    it('缺少 >>>>>>> REPLACE 应抛出错误', () => {
      const diff = [
        '<<<<<<< SEARCH',
        'old content',
        '=======',
        'new content',
      ].join('\n');

      expect(() => parseDiffBlocks(diff)).toThrow('缺少 >>>>>>> REPLACE');
    });

    it('没有 diff 块应返回空数组', () => {
      const blocks = parseDiffBlocks('some random text');
      expect(blocks).toHaveLength(0);
    });

    it('应支持空的 SEARCH 或 REPLACE 内容', () => {
      const diff = [
        '<<<<<<< SEARCH',
        '=======',
        'new content only',
        '>>>>>>> REPLACE',
      ].join('\n');

      const blocks = parseDiffBlocks(diff);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].search).toBe('');
      expect(blocks[0].replace).toBe('new content only');
    });
  });

  // === applyDiffBlock 应用测试 ===

  describe('applyDiffBlock', () => {
    it('应精确匹配并替换内容', () => {
      const content = 'Hello World';
      const block = { search: 'World', replace: 'Universe' };
      const { result, matched } = applyDiffBlock(content, block);
      expect(matched).toBe(true);
      expect(result).toBe('Hello Universe');
    });

    it('无法匹配时应返回 matched=false', () => {
      const content = 'Hello World';
      const block = { search: 'Nonexistent', replace: 'New' };
      const { result, matched } = applyDiffBlock(content, block);
      expect(matched).toBe(false);
      expect(result).toBe('Hello World');
    });

    it('应支持忽略行尾空白的匹配', () => {
      const content = 'Hello World  \nFoo Bar  ';
      const block = { search: 'Hello World\nFoo Bar', replace: 'Hi\nBaz' };
      const { result, matched } = applyDiffBlock(content, block);
      expect(matched).toBe(true);
      expect(result).toContain('Hi');
    });
  });

  // === 完整工具执行测试 ===

  it('应能应用单个修改块', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      '  return `Hello, ${name}!`;',
      '=======',
      '  return `Hi, ${name}! Welcome!`;',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: 'test.ts', diff });
    expect(result.success).toBe(true);
    expect(result.content).toContain('成功应用 1 个修改块');

    // 验证文件确实被修改了
    const fileContent = await fs.readFile(path.join(tmpDir, 'test.ts'), 'utf-8');
    expect(fileContent).toContain('Hi, ${name}! Welcome!');
    expect(fileContent).not.toContain('Hello, ${name}!');
  });

  it('应能应用多个修改块', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      'function greet(name: string): string {',
      '=======',
      'function greet(name: string, greeting?: string): string {',
      '>>>>>>> REPLACE',
      '<<<<<<< SEARCH',
      '  return a + b;',
      '=======',
      '  return a + b + 0; // ensure numeric',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: 'test.ts', diff });
    expect(result.success).toBe(true);
    expect(result.content).toContain('成功应用 2 个修改块');
    expect(result.metadata?.blocksApplied).toBe(2);

    const fileContent = await fs.readFile(path.join(tmpDir, 'test.ts'), 'utf-8');
    expect(fileContent).toContain('greeting?: string');
    expect(fileContent).toContain('ensure numeric');
  });

  it('SEARCH 内容不匹配时应返回错误', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      'nonexistent content here',
      '=======',
      'replacement',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: 'test.ts', diff });
    expect(result.success).toBe(false);
    expect(result.content).toContain('未能匹配');
  });

  it('文件不存在时应返回错误', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      'old',
      '=======',
      'new',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: 'nonexistent.ts', diff });
    expect(result.success).toBe(false);
    expect(result.content).toContain('文件不存在');
  });

  it('路径越界时应返回安全错误', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      'old',
      '=======',
      'new',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: '../../etc/passwd', diff });
    expect(result.success).toBe(false);
    expect(result.content).toContain('超出了工作目录范围');
  });

  it('无效 diff 格式应返回错误', async () => {
    const result = await tool.execute({
      path: 'test.ts',
      diff: '<<<<<<< SEARCH\nold content\nno separator',
    });
    expect(result.success).toBe(false);
    expect(result.content).toContain('格式错误');
  });

  it('没有 SEARCH/REPLACE 块应返回错误', async () => {
    const result = await tool.execute({
      path: 'test.ts',
      diff: 'just some random text',
    });
    expect(result.success).toBe(false);
    expect(result.content).toContain('没有找到有效的 SEARCH/REPLACE 块');
  });

  it('部分块匹配失败时应不写入文件', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      'function greet(name: string): string {',
      '=======',
      'function greet(n: string): string {',
      '>>>>>>> REPLACE',
      '<<<<<<< SEARCH',
      'this does not exist in the file',
      '=======',
      'replacement',
      '>>>>>>> REPLACE',
    ].join('\n');

    const originalContent = await fs.readFile(path.join(tmpDir, 'test.ts'), 'utf-8');
    const result = await tool.execute({ path: 'test.ts', diff });
    expect(result.success).toBe(false);

    // 验证文件没有被修改
    const afterContent = await fs.readFile(path.join(tmpDir, 'test.ts'), 'utf-8');
    expect(afterContent).toBe(originalContent);
  });

  it('应能删除内容（REPLACE 为空）', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      '',
      'function add(a: number, b: number): number {',
      '  return a + b;',
      '}',
      '=======',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: 'test.ts', diff });
    expect(result.success).toBe(true);

    const fileContent = await fs.readFile(path.join(tmpDir, 'test.ts'), 'utf-8');
    expect(fileContent).not.toContain('function add');
  });

  it('应能处理多行替换', async () => {
    const diff = [
      '<<<<<<< SEARCH',
      'function add(a: number, b: number): number {',
      '  return a + b;',
      '}',
      '=======',
      'function add(a: number, b: number): number {',
      '  // Validate inputs',
      '  if (typeof a !== "number" || typeof b !== "number") {',
      '    throw new Error("Invalid inputs");',
      '  }',
      '  return a + b;',
      '}',
      '>>>>>>> REPLACE',
    ].join('\n');

    const result = await tool.execute({ path: 'test.ts', diff });
    expect(result.success).toBe(true);

    const fileContent = await fs.readFile(path.join(tmpDir, 'test.ts'), 'utf-8');
    expect(fileContent).toContain('Validate inputs');
    expect(fileContent).toContain('Invalid inputs');
  });
});
