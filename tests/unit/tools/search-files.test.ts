/**
 * search_files 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createSearchFilesTool } from '../../../src/tools/search-files.js';

describe('search_files', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createSearchFilesTool>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'search-test-'));
    tool = createSearchFilesTool(tmpDir);

    // 创建测试文件结构
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'utils'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src', 'main.ts'),
      [
        'import { helper } from "./utils/helper";',
        '',
        'function main() {',
        '  const result = helper();',
        '  console.log(result);',
        '}',
        '',
        'main();',
      ].join('\n'),
    );

    await fs.writeFile(
      path.join(tmpDir, 'src', 'utils', 'helper.ts'),
      [
        'export function helper(): string {',
        '  return "hello world";',
        '}',
        '',
        'export function anotherHelper(): number {',
        '  return 42;',
        '}',
      ].join('\n'),
    );

    await fs.writeFile(
      path.join(tmpDir, 'src', 'style.css'),
      'body { color: red; }\n',
    );

    // node_modules 下的文件应该被跳过
    await fs.writeFile(
      path.join(tmpDir, 'node_modules', 'pkg', 'index.js'),
      'export function helper() { return 1; }\n',
    );
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应能搜索到匹配内容并返回上下文', async () => {
    const result = await tool.execute({ pattern: 'helper' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('helper');
    expect(result.metadata?.matchCount).toBeGreaterThan(0);
  });

  it('应支持正则表达式搜索', async () => {
    const result = await tool.execute({ pattern: 'function\\s+\\w+' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('function');
    expect(result.metadata?.matchCount).toBeGreaterThanOrEqual(3); // main, helper, anotherHelper
  });

  it('应支持 filePattern 过滤文件', async () => {
    const result = await tool.execute({
      pattern: 'helper',
      filePattern: '*.css',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('没有找到匹配');
  });

  it('应支持在子目录中搜索', async () => {
    const result = await tool.execute({
      pattern: 'anotherHelper',
      directory: 'src/utils',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('anotherHelper');
    expect(result.metadata?.matchCount).toBe(1);
  });

  it('应跳过 node_modules 目录', async () => {
    // node_modules 中也有 helper, 但应该被跳过
    const result = await tool.execute({ pattern: 'helper' });
    expect(result.success).toBe(true);
    // 不应该包含 node_modules 中的文件
    expect(result.content).not.toContain('node_modules');
  });

  it('没有匹配时应返回提示', async () => {
    const result = await tool.execute({ pattern: 'nonexistent_xyz_123' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('没有找到匹配');
    expect(result.metadata?.matchCount).toBe(0);
  });

  it('无效正则表达式应返回错误', async () => {
    const result = await tool.execute({ pattern: '[invalid' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('无效的正则表达式');
  });

  it('路径越界时应返回安全错误', async () => {
    const result = await tool.execute({
      pattern: 'test',
      directory: '../../etc',
    });
    expect(result.success).toBe(false);
    expect(result.content).toContain('超出了工作目录范围');
  });

  it('搜索不存在的目录应返回错误', async () => {
    const result = await tool.execute({
      pattern: 'test',
      directory: 'nonexistent_dir',
    });
    expect(result.success).toBe(false);
    expect(result.content).toContain('目录不存在');
  });

  it('应支持限制最大结果数', async () => {
    const result = await tool.execute({
      pattern: '\\w+',
      maxResults: 3,
    });
    expect(result.success).toBe(true);
    expect(result.metadata?.matchCount).toBe(3);
    expect(result.metadata?.truncated).toBe(true);
  });

  it('应支持自定义上下文行数', async () => {
    const result = await tool.execute({
      pattern: 'anotherHelper',
      contextLines: 0,
    });
    expect(result.success).toBe(true);
    // 上下文行数为 0，应只有匹配行自身
    const _lines = result.content.split('\n').filter((l) => l.startsWith('>') || l.startsWith(' '));
    // 每个匹配只有一行上下文（匹配行自身）
    const contextLineCount = result.content.split('\n').filter((l) => l.match(/^[> ] \d+/)).length;
    expect(contextLineCount).toBe(1);
  });

  it('应跳过二进制文件', async () => {
    // 创建一个 .png 文件
    await fs.writeFile(path.join(tmpDir, 'src', 'image.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const result = await tool.execute({ pattern: 'PNG' });
    expect(result.success).toBe(true);
    expect(result.content).not.toContain('image.png');
  });
});
