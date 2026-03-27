/**
 * delete_file 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createDeleteFileTool } from '../../../src/tools/delete-file.js';

describe('delete_file', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createDeleteFileTool>;

  beforeEach(async () => {
    // 使用 realpath 展开符号链接（macOS tmpdir 是 /private/var/... 的 symlink）
    const raw = await fs.mkdtemp(path.join(os.tmpdir(), 'deletefile-test-'));
    tmpDir = await fs.realpath(raw);
    tool = createDeleteFileTool(tmpDir);

    // 创建测试文件结构
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'empty-dir'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'non-empty-dir'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'file.ts'), 'export const x = 1;');
    await fs.writeFile(path.join(tmpDir, 'README.md'), '# Hello');
    await fs.writeFile(path.join(tmpDir, 'non-empty-dir', 'child.txt'), 'content');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应成功删除文件', async () => {
    const result = await tool.execute({ path: 'README.md' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('已删除文件');
    expect(result.content).toContain('README.md');

    const exists = await fs.stat(path.join(tmpDir, 'README.md')).then(() => true).catch(() => false);
    expect(exists).toBe(false);
  });

  it('应成功删除子目录中的文件', async () => {
    const result = await tool.execute({ path: 'src/file.ts' });
    expect(result.success).toBe(true);
    const exists = await fs.stat(path.join(tmpDir, 'src', 'file.ts')).then(() => true).catch(() => false);
    expect(exists).toBe(false);
  });

  it('应成功删除空目录', async () => {
    const result = await tool.execute({ path: 'empty-dir' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('已删除目录');
    const exists = await fs.stat(path.join(tmpDir, 'empty-dir')).then(() => true).catch(() => false);
    expect(exists).toBe(false);
  });

  it('删除非空目录时默认应返回错误', async () => {
    const result = await tool.execute({ path: 'non-empty-dir' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('非空');
  });

  it('设置 recursive=true 应递归删除目录', async () => {
    const result = await tool.execute({ path: 'non-empty-dir', recursive: true });
    expect(result.success).toBe(true);
    const exists = await fs.stat(path.join(tmpDir, 'non-empty-dir')).then(() => true).catch(() => false);
    expect(exists).toBe(false);
  });

  it('文件不存在时应返回错误', async () => {
    const result = await tool.execute({ path: 'nonexistent.ts' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('不存在');
  });

  it('越界路径应返回安全错误', async () => {
    const result = await tool.execute({ path: '../../etc/passwd' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('超出工作目录');
  });

  it('不允许删除工作目录本身', async () => {
    const result = await tool.execute({ path: '.' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('不允许删除工作目录');
  });

  it('metadata 应包含文件类型信息', async () => {
    const result = await tool.execute({ path: 'README.md' });
    expect(result.success).toBe(true);
    expect(result.metadata?.type).toBe('file');
  });
});
