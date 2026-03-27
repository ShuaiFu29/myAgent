/**
 * move_file 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createMoveFileTool } from '../../../src/tools/move-file.js';

describe('move_file', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createMoveFileTool>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'movefile-test-'));
    tool = createMoveFileTool(tmpDir);

    // 创建测试文件
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'dest'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'file.ts'), 'export const x = 1;');
    await fs.writeFile(path.join(tmpDir, 'src', 'other.ts'), 'export const y = 2;');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应成功重命名文件', async () => {
    const result = await tool.execute({ source: 'src/file.ts', destination: 'src/renamed.ts' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('src/renamed.ts');

    // 检查文件确实被移动了
    const exists = await fs.stat(path.join(tmpDir, 'src', 'renamed.ts')).then(() => true).catch(() => false);
    expect(exists).toBe(true);
    const oldExists = await fs.stat(path.join(tmpDir, 'src', 'file.ts')).then(() => true).catch(() => false);
    expect(oldExists).toBe(false);
  });

  it('应成功将文件移动到另一个目录', async () => {
    const result = await tool.execute({ source: 'src/file.ts', destination: 'dest/file.ts' });
    expect(result.success).toBe(true);

    const destExists = await fs.stat(path.join(tmpDir, 'dest', 'file.ts')).then(() => true).catch(() => false);
    expect(destExists).toBe(true);
  });

  it('移动到已存在的目录时应自动注入文件名', async () => {
    const result = await tool.execute({ source: 'src/file.ts', destination: 'dest' });
    expect(result.success).toBe(true);
    // file.ts 应被移入 dest/ 目录
    const destExists = await fs.stat(path.join(tmpDir, 'dest', 'file.ts')).then(() => true).catch(() => false);
    expect(destExists).toBe(true);
  });

  it('目标已存在时应默认拒绝覆盖', async () => {
    await fs.writeFile(path.join(tmpDir, 'dest', 'file.ts'), 'existing content');
    const result = await tool.execute({ source: 'src/file.ts', destination: 'dest/file.ts' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('已存在');
  });

  it('设置 overwrite=true 应覆盖已存在文件', async () => {
    await fs.writeFile(path.join(tmpDir, 'dest', 'file.ts'), 'existing content');
    const result = await tool.execute({ source: 'src/file.ts', destination: 'dest/file.ts', overwrite: true });
    expect(result.success).toBe(true);
    const content = await fs.readFile(path.join(tmpDir, 'dest', 'file.ts'), 'utf-8');
    expect(content).toBe('export const x = 1;');
  });

  it('源路径不存在时应返回错误', async () => {
    const result = await tool.execute({ source: 'src/nonexistent.ts', destination: 'dest/nonexistent.ts' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('不存在');
  });

  it('源路径和目标路径相同时应返回错误', async () => {
    const result = await tool.execute({ source: 'src/file.ts', destination: 'src/file.ts' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('相同');
  });

  it('越界路径应返回安全错误', async () => {
    const result = await tool.execute({ source: '../../etc/passwd', destination: 'dest/passwd' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('超出工作目录');
  });

  it('自动创建目标父目录', async () => {
    const result = await tool.execute({ source: 'src/file.ts', destination: 'new/nested/dir/file.ts' });
    expect(result.success).toBe(true);
    const exists = await fs.stat(path.join(tmpDir, 'new', 'nested', 'dir', 'file.ts')).then(() => true).catch(() => false);
    expect(exists).toBe(true);
  });
});
