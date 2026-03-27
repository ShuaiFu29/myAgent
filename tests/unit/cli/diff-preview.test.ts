/**
 * Diff 预览模块单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  generateUnifiedDiff,
  truncateDiffLines,
  generateWriteFileDiffPreview,
  generateApplyDiffPreview,
  generateDiffPreview,
} from '../../../src/cli/diff-preview.js';

// 辅助函数：去除 ANSI 颜色码
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\u001b\[[0-9;]*m/g, '');
}

describe('generateUnifiedDiff', () => {
  it('内容相同时应返回无变更提示', () => {
    const result = generateUnifiedDiff('hello\nworld', 'hello\nworld', 'test.txt');
    expect(stripAnsi(result.join('\n'))).toContain('无变更');
  });

  it('应正确标记新增行', () => {
    const oldContent = 'line1\nline2';
    const newContent = 'line1\nline2\nline3';
    const result = generateUnifiedDiff(oldContent, newContent, 'test.txt');
    const plain = result.map(stripAnsi).join('\n');
    expect(plain).toContain('+line3');
    expect(plain).toContain('--- a/test.txt');
    expect(plain).toContain('+++ b/test.txt');
  });

  it('应正确标记删除行', () => {
    const oldContent = 'line1\nline2\nline3';
    const newContent = 'line1\nline3';
    const result = generateUnifiedDiff(oldContent, newContent, 'test.txt');
    const plain = result.map(stripAnsi).join('\n');
    expect(plain).toContain('-line2');
  });

  it('应正确标记修改行', () => {
    const oldContent = 'hello world';
    const newContent = 'hello universe';
    const result = generateUnifiedDiff(oldContent, newContent, 'test.txt');
    const plain = result.map(stripAnsi).join('\n');
    expect(plain).toContain('-hello world');
    expect(plain).toContain('+hello universe');
  });

  it('多行变更应包含 hunk 头', () => {
    const oldContent = 'a\nb\nc\nd\ne';
    const newContent = 'a\nb\nX\nd\ne';
    const result = generateUnifiedDiff(oldContent, newContent, 'test.txt');
    const plain = result.map(stripAnsi).join('\n');
    expect(plain).toContain('@@');
  });
});

describe('truncateDiffLines', () => {
  it('行数不超限时应原样返回', () => {
    const lines = ['line1', 'line2', 'line3'];
    expect(truncateDiffLines(lines, 5)).toEqual(lines);
  });

  it('超限时应截断并添加提示', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line${i}`);
    const result = truncateDiffLines(lines, 10);
    expect(result).toHaveLength(11); // 10行 + 1行提示
    const lastLine = stripAnsi(result[result.length - 1]);
    expect(lastLine).toContain('还有 40 行');
  });
});

describe('generateWriteFileDiffPreview', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-preview-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('文件内容相同时应返回 null', async () => {
    const filePath = 'same.txt';
    fs.writeFileSync(path.join(tmpDir, filePath), 'hello');
    const result = await generateWriteFileDiffPreview(tmpDir, filePath, 'hello');
    expect(result).toBeNull();
  });

  it('文件存在时应生成 diff 预览', async () => {
    const filePath = 'existing.txt';
    fs.writeFileSync(path.join(tmpDir, filePath), 'old content');
    const result = await generateWriteFileDiffPreview(tmpDir, filePath, 'new content');
    expect(result).not.toBeNull();
    const plain = stripAnsi(result!);
    expect(plain).toContain('-old content');
    expect(plain).toContain('+new content');
  });

  it('新文件应展示新建预览', async () => {
    const result = await generateWriteFileDiffPreview(tmpDir, 'new-file.txt', 'line1\nline2');
    expect(result).not.toBeNull();
    const plain = stripAnsi(result!);
    expect(plain).toContain('/dev/null');
    expect(plain).toContain('+line1');
    expect(plain).toContain('+line2');
  });
});

describe('generateApplyDiffPreview', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-preview-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('成功匹配的 diff 应生成预览', async () => {
    const filePath = 'code.ts';
    const original = 'const x = 1;\nconst y = 2;\nconst z = 3;';
    fs.writeFileSync(path.join(tmpDir, filePath), original);

    const diff = `<<<<<<< SEARCH
const y = 2;
=======
const y = 20;
>>>>>>> REPLACE`;

    const result = await generateApplyDiffPreview(tmpDir, filePath, diff);
    expect(result).not.toBeNull();
    const plain = stripAnsi(result!);
    expect(plain).toContain('-const y = 2;');
    expect(plain).toContain('+const y = 20;');
  });

  it('不匹配的 diff 应返回 null', async () => {
    const filePath = 'code.ts';
    fs.writeFileSync(path.join(tmpDir, filePath), 'const x = 1;');

    const diff = `<<<<<<< SEARCH
no match here
=======
replacement
>>>>>>> REPLACE`;

    const result = await generateApplyDiffPreview(tmpDir, filePath, diff);
    expect(result).toBeNull();
  });

  it('文件不存在时应返回 null', async () => {
    const diff = `<<<<<<< SEARCH
something
=======
other
>>>>>>> REPLACE`;

    const result = await generateApplyDiffPreview(tmpDir, 'no-file.ts', diff);
    expect(result).toBeNull();
  });
});

describe('generateDiffPreview', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-preview-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('write_file 工具应生成预览', async () => {
    fs.writeFileSync(path.join(tmpDir, 'f.txt'), 'old');
    const result = await generateDiffPreview('write_file', { path: 'f.txt', content: 'new' }, tmpDir);
    expect(result).not.toBeNull();
  });

  it('apply_diff 工具应生成预览', async () => {
    fs.writeFileSync(path.join(tmpDir, 'g.txt'), 'aaa\nbbb\nccc');
    const diff = `<<<<<<< SEARCH
bbb
=======
BBB
>>>>>>> REPLACE`;
    const result = await generateDiffPreview('apply_diff', { path: 'g.txt', diff }, tmpDir);
    expect(result).not.toBeNull();
  });

  it('其他工具应返回 null', async () => {
    const result = await generateDiffPreview('read_file', { path: 'x.txt' }, tmpDir);
    expect(result).toBeNull();
  });

  it('参数缺失时应返回 null', async () => {
    const result = await generateDiffPreview('write_file', {}, tmpDir);
    expect(result).toBeNull();
  });
});
