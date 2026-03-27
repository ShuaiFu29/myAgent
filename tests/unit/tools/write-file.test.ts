/**
 * write_file 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createWriteFileTool } from '../../../src/tools/write-file.js';
import type { Tool } from '../../../src/core/types.js';

describe('write_file', () => {
  let tmpDir: string;
  let tool: Tool;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcc-test-write-'));
    tool = createWriteFileTool(tmpDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应能创建新文件', async () => {
    const result = await tool.execute({
      path: 'hello.txt',
      content: 'Hello World!\n',
    });

    expect(result.success).toBe(true);
    expect(result.content).toContain('创建');
    expect(result.metadata?.isNew).toBe(true);

    // 验证文件内容
    const written = await fs.readFile(path.join(tmpDir, 'hello.txt'), 'utf-8');
    expect(written).toBe('Hello World!\n');
  });

  it('应能覆写已有文件', async () => {
    // 先创建文件
    await fs.writeFile(path.join(tmpDir, 'existing.txt'), 'old content');

    const result = await tool.execute({
      path: 'existing.txt',
      content: 'new content',
    });

    expect(result.success).toBe(true);
    expect(result.content).toContain('覆写');
    expect(result.metadata?.isNew).toBe(false);

    const written = await fs.readFile(path.join(tmpDir, 'existing.txt'), 'utf-8');
    expect(written).toBe('new content');
  });

  it('应自动创建不存在的父目录', async () => {
    const result = await tool.execute({
      path: 'src/utils/helpers.ts',
      content: 'export function helper() {}',
    });

    expect(result.success).toBe(true);
    expect(result.metadata?.isNew).toBe(true);

    const written = await fs.readFile(
      path.join(tmpDir, 'src/utils/helpers.ts'),
      'utf-8',
    );
    expect(written).toBe('export function helper() {}');
  });

  it('应能写入空内容', async () => {
    const result = await tool.execute({
      path: 'empty.txt',
      content: '',
    });

    expect(result.success).toBe(true);

    const written = await fs.readFile(path.join(tmpDir, 'empty.txt'), 'utf-8');
    expect(written).toBe('');
  });

  it('路径越界时应返回安全错误', async () => {
    const result = await tool.execute({
      path: '../../etc/evil.txt',
      content: 'bad content',
    });

    expect(result.success).toBe(false);
    expect(result.content).toContain('超出了工作目录范围');
  });

  it('应正确统计行数', async () => {
    const content = 'line1\nline2\nline3\n';
    const result = await tool.execute({
      path: 'lines.txt',
      content,
    });

    expect(result.success).toBe(true);
    expect(result.metadata?.lines).toBe(4); // 末尾换行算一行空行
  });
});
