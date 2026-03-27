/**
 * read_file 工具单元测试
 *
 * 使用临时目录进行真实文件 IO 测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createReadFileTool } from '../../../src/tools/read-file.js';
import type { Tool } from '../../../src/core/types.js';

describe('read_file', () => {
  let tmpDir: string;
  let tool: Tool;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcc-test-read-'));
    tool = createReadFileTool(tmpDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应正常读取文件并返回带行号内容', async () => {
    const content = 'line 1\nline 2\nline 3\n';
    await fs.writeFile(path.join(tmpDir, 'test.txt'), content);

    const result = await tool.execute({ path: 'test.txt' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('1 | line 1');
    expect(result.content).toContain('2 | line 2');
    expect(result.content).toContain('3 | line 3');
  });

  it('应支持 offset+limit 读取部分行', async () => {
    const lines = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n');
    await fs.writeFile(path.join(tmpDir, 'multi.txt'), lines);

    const result = await tool.execute({ path: 'multi.txt', offset: 3, limit: 4 });

    expect(result.success).toBe(true);
    expect(result.content).toContain('line 3');
    expect(result.content).toContain('line 4');
    expect(result.content).toContain('line 5');
    expect(result.content).toContain('line 6');
    expect(result.content).not.toContain('line 2');
    expect(result.content).not.toContain('line 7');
    expect(result.metadata?.startLine).toBe(3);
    expect(result.metadata?.endLine).toBe(6);
  });

  it('文件不存在时应返回错误信息', async () => {
    const result = await tool.execute({ path: 'nonexistent.txt' });

    expect(result.success).toBe(false);
    expect(result.content).toContain('文件不存在');
  });

  it('应能读取空文件', async () => {
    await fs.writeFile(path.join(tmpDir, 'empty.txt'), '');

    const result = await tool.execute({ path: 'empty.txt' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('文件为空');
  });

  it('路径越界时应返回安全错误', async () => {
    const result = await tool.execute({ path: '../../etc/passwd' });

    expect(result.success).toBe(false);
    expect(result.content).toContain('超出了工作目录范围');
  });

  it('应正确处理只有一行的文件', async () => {
    await fs.writeFile(path.join(tmpDir, 'single.txt'), 'only one line');

    const result = await tool.execute({ path: 'single.txt' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('1 | only one line');
    expect(result.metadata?.totalLines).toBe(1);
  });

  it('应能读取子目录中的文件', async () => {
    const subDir = path.join(tmpDir, 'src', 'core');
    await fs.mkdir(subDir, { recursive: true });
    await fs.writeFile(path.join(subDir, 'index.ts'), 'export {};\n');

    const result = await tool.execute({ path: 'src/core/index.ts' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('export {};');
  });
});
