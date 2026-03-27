/**
 * list_dir 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createListDirTool } from '../../../src/tools/list-dir.js';

describe('list_dir', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createListDirTool>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'listdir-test-'));
    tool = createListDirTool(tmpDir);

    // 创建测试文件结构
    await fs.mkdir(path.join(tmpDir, 'src', 'utils'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'README.md'), '# Hello\n');
    await fs.writeFile(path.join(tmpDir, 'package.json'), '{}');
    await fs.writeFile(path.join(tmpDir, 'src', 'index.ts'), 'console.log("hi");\n');
    await fs.writeFile(path.join(tmpDir, 'src', 'utils', 'helper.ts'), 'export {};\n');
    await fs.writeFile(path.join(tmpDir, 'node_modules', 'pkg', 'index.js'), '');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应列出当前目录的内容', async () => {
    const result = await tool.execute({});
    expect(result.success).toBe(true);
    expect(result.content).toContain('src/');
    expect(result.content).toContain('docs/');
    expect(result.content).toContain('README.md');
    expect(result.content).toContain('package.json');
    expect(result.metadata?.entryCount).toBeGreaterThanOrEqual(4);
  });

  it('应在非递归模式下只列出顶层', async () => {
    const result = await tool.execute({ path: '.', recursive: false });
    expect(result.success).toBe(true);
    // 不应该出现子目录中的文件
    expect(result.content).not.toContain('index.ts');
    expect(result.content).not.toContain('helper.ts');
  });

  it('应在递归模式下列出子目录内容', async () => {
    const result = await tool.execute({ path: '.', recursive: true });
    expect(result.success).toBe(true);
    expect(result.content).toContain('src/');
    expect(result.content).toContain('index.ts');
    expect(result.content).toContain('helper.ts');
  });

  it('递归模式应跳过 node_modules', async () => {
    const result = await tool.execute({ path: '.', recursive: true });
    expect(result.success).toBe(true);
    // node_modules 目录本身会出现，但其内容不应递归展开
    expect(result.content).not.toContain('pkg/');
    expect(result.content).not.toContain('index.js');
  });

  it('应支持列出子目录', async () => {
    const result = await tool.execute({ path: 'src' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('utils/');
    expect(result.content).toContain('index.ts');
    expect(result.metadata?.path).toBe('src');
  });

  it('应显示文件大小信息', async () => {
    const result = await tool.execute({});
    expect(result.success).toBe(true);
    // README.md 包含 "# Hello\n" = 8 bytes
    expect(result.content).toMatch(/README\.md.*B/);
  });

  it('空目录应返回提示', async () => {
    await fs.mkdir(path.join(tmpDir, 'empty'), { recursive: true });
    const result = await tool.execute({ path: 'empty' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('为空');
  });

  it('路径越界时应返回安全错误', async () => {
    const result = await tool.execute({ path: '../../etc' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('超出了工作目录范围');
  });

  it('不存在的目录应返回错误', async () => {
    const result = await tool.execute({ path: 'nonexistent' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('目录不存在');
  });

  it('对文件路径使用时应返回错误', async () => {
    const result = await tool.execute({ path: 'README.md' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('不是一个目录');
  });

  it('应支持限制最大条目数', async () => {
    const result = await tool.execute({
      path: '.',
      recursive: true,
      maxEntries: 2,
    });
    expect(result.success).toBe(true);
    expect(result.metadata?.entryCount).toBe(2);
    expect(result.metadata?.truncated).toBe(true);
  });

  it('目录应排在文件前面', async () => {
    const result = await tool.execute({});
    expect(result.success).toBe(true);
    const lines = result.content.split('\n').filter((l) => l.startsWith('📁') || l.startsWith('📄'));
    // 找到第一个文件和最后一个目录
    const firstFileIdx = lines.findIndex((l) => l.startsWith('📄'));
    const lastDirIdx = lines.reduce((acc, l, i) => (l.startsWith('📁') ? i : acc), -1);
    if (firstFileIdx !== -1 && lastDirIdx !== -1) {
      expect(lastDirIdx).toBeLessThan(firstFileIdx);
    }
  });
});
