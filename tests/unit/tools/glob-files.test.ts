/**
 * glob_files 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createGlobFilesTool } from '../../../src/tools/glob-files.js';

describe('glob_files', () => {
  let tmpDir: string;
  let tool: ReturnType<typeof createGlobFilesTool>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'glob-test-'));
    tool = createGlobFilesTool(tmpDir);

    // 创建测试文件结构
    await fs.mkdir(path.join(tmpDir, 'src', 'utils'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'README.md'), '# Hello');
    await fs.writeFile(path.join(tmpDir, 'package.json'), '{}');
    await fs.writeFile(path.join(tmpDir, 'src', 'index.ts'), '');
    await fs.writeFile(path.join(tmpDir, 'src', 'utils', 'helper.ts'), '');
    await fs.writeFile(path.join(tmpDir, 'src', 'utils', 'format.ts'), '');
    await fs.writeFile(path.join(tmpDir, 'src', 'components', 'Button.tsx'), '');
    await fs.writeFile(path.join(tmpDir, 'tests', 'helper.test.ts'), '');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应匹配所有 TS 文件', async () => {
    const result = await tool.execute({ pattern: '**/*.ts' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('src/index.ts');
    expect(result.content).toContain('src/utils/helper.ts');
    expect(result.content).toContain('src/utils/format.ts');
    expect(result.content).toContain('tests/helper.test.ts');
    expect(result.metadata?.count).toBe(4);
  });

  it('应匹配 TSX 文件', async () => {
    const result = await tool.execute({ pattern: '**/*.tsx' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('Button.tsx');
    expect(result.metadata?.count).toBe(1);
  });

  it('应支持自定义忽略模式', async () => {
    const result = await tool.execute({ pattern: '**/*.ts', ignore: ['tests/**'] });
    expect(result.success).toBe(true);
    // tests/ 目录被忽略
    expect(result.content).not.toContain('helper.test.ts');
    expect(result.content).toContain('src/index.ts');
  });

  it('无匹配时应返回友好提示', async () => {
    const result = await tool.execute({ pattern: '**/*.java' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('没有找到');
    expect(result.metadata?.count).toBe(0);
  });

  it('应支持 max_results 限制', async () => {
    const result = await tool.execute({ pattern: '**/*.ts', max_results: 2 });
    expect(result.success).toBe(true);
    expect(result.metadata?.count).toBe(2);
    expect(result.metadata?.truncated).toBe(true);
    expect(result.content).toContain('还有');
  });

  it('结果应按路径排序', async () => {
    const result = await tool.execute({ pattern: '**/*.ts' });
    expect(result.success).toBe(true);
    const lines = result.content.split('\n').filter((l) => l.trim().startsWith('src/') || l.trim().startsWith('tests/'));
    const sorted = [...lines].sort();
    expect(lines).toEqual(sorted);
  });

  it('应匹配顶层 JSON 文件', async () => {
    const result = await tool.execute({ pattern: '*.json' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('package.json');
    expect(result.content).not.toContain('src/');
  });
});
