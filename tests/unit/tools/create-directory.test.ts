/**
 * create_directory 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createDirectoryTool } from '../../../src/tools/create-directory.js';

describe('create_directory', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createDirectoryTool>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mkdir-test-'));
    tool = createDirectoryTool(tmpDir);
    // 创建一个已存在的目录
    await fs.mkdir(path.join(tmpDir, 'existing'), { recursive: true });
    // 创建一个文件（用于测试路径冲突）
    await fs.writeFile(path.join(tmpDir, 'file.txt'), 'content');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应成功创建新目录', async () => {
    const result = await tool.execute({ path: 'new-dir' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('已创建目录');

    const stat = await fs.stat(path.join(tmpDir, 'new-dir'));
    expect(stat.isDirectory()).toBe(true);
  });

  it('应递归创建多层目录（mkdir -p 行为）', async () => {
    const result = await tool.execute({ path: 'a/b/c/d' });
    expect(result.success).toBe(true);
    const stat = await fs.stat(path.join(tmpDir, 'a', 'b', 'c', 'd'));
    expect(stat.isDirectory()).toBe(true);
  });

  it('目录已存在时应友好提示而非报错', async () => {
    const result = await tool.execute({ path: 'existing' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('已存在');
    expect(result.metadata?.existed).toBe(true);
  });

  it('同名文件存在时应返回错误', async () => {
    const result = await tool.execute({ path: 'file.txt' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('是一个文件');
  });

  it('越界路径应返回安全错误', async () => {
    const result = await tool.execute({ path: '../../new-dir' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('超出工作目录');
  });

  it('metadata 应包含 existed 标志', async () => {
    const result = await tool.execute({ path: 'brand-new' });
    expect(result.success).toBe(true);
    expect(result.metadata?.existed).toBe(false);
    expect(result.metadata?.path).toBe('brand-new');
  });
});
