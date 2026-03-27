/**
 * ProjectScanner 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  scanProject,
  parseGitignore,
  matchesIgnorePattern,
  formatProjectContext,
} from '../../../src/core/project-scanner.js';

describe('ProjectScanner', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `mcc-scanner-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    try {
      await fs.rm(testDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  // ============================================================
  // parseGitignore 测试
  // ============================================================

  describe('parseGitignore', () => {
    it('应解析 .gitignore 文件中的模式', async () => {
      await fs.writeFile(
        path.join(testDir, '.gitignore'),
        'node_modules\ndist\n*.log\n# 这是注释\n\nbuild/',
      );

      const patterns = await parseGitignore(testDir);

      expect(patterns).toContain('node_modules');
      expect(patterns).toContain('dist');
      expect(patterns).toContain('*.log');
      expect(patterns).toContain('build/');
      // 不包含注释和空行
      expect(patterns).not.toContain('# 这是注释');
      expect(patterns).not.toContain('');
    });

    it('没有 .gitignore 时应返回空数组', async () => {
      const patterns = await parseGitignore(testDir);
      expect(patterns).toEqual([]);
    });
  });

  // ============================================================
  // matchesIgnorePattern 测试
  // ============================================================

  describe('matchesIgnorePattern', () => {
    it('应匹配精确目录名', () => {
      expect(matchesIgnorePattern('node_modules/some-pkg', ['node_modules'])).toBe(true);
    });

    it('应匹配精确文件名', () => {
      expect(matchesIgnorePattern('src/test.log', ['*.log'])).toBe(true);
    });

    it('不匹配的文件应返回 false', () => {
      expect(matchesIgnorePattern('src/index.ts', ['*.log'])).toBe(false);
    });

    it('应匹配通配符模式', () => {
      expect(matchesIgnorePattern('src/file.test.js', ['*.test.js'])).toBe(true);
    });
  });

  // ============================================================
  // scanProject 测试
  // ============================================================

  describe('scanProject', () => {
    it('应扫描简单项目结构', async () => {
      // 创建测试项目结构
      await fs.writeFile(
        path.join(testDir, 'package.json'),
        JSON.stringify({ name: 'test-project', version: '1.0.0' }),
      );
      await fs.mkdir(path.join(testDir, 'src'), { recursive: true });
      await fs.writeFile(path.join(testDir, 'src', 'index.ts'), 'console.log("hello")');
      await fs.writeFile(path.join(testDir, 'tsconfig.json'), '{}');

      const info = await scanProject(testDir);

      expect(info.name).toBe('test-project');
      expect(info.type).toContain('Node.js');
      expect(info.type).toContain('TypeScript');
      expect(info.languages).toContain('TypeScript');
      expect(info.keyFiles).toContain('package.json');
      expect(info.keyFiles).toContain('tsconfig.json');
      expect(info.fileCount).toBeGreaterThanOrEqual(3);
    });

    it('应跳过 node_modules 目录', async () => {
      await fs.mkdir(path.join(testDir, 'node_modules', 'some-pkg'), { recursive: true });
      await fs.writeFile(
        path.join(testDir, 'node_modules', 'some-pkg', 'index.js'),
        '',
      );
      await fs.writeFile(path.join(testDir, 'index.ts'), '');

      const info = await scanProject(testDir);

      expect(info.treeSummary).not.toContain('node_modules');
      expect(info.fileCount).toBe(1); // 只有 index.ts
    });

    it('应尊重 .gitignore 规则', async () => {
      await fs.writeFile(path.join(testDir, '.gitignore'), 'build\n*.log');
      await fs.mkdir(path.join(testDir, 'build'), { recursive: true });
      await fs.writeFile(path.join(testDir, 'build', 'output.js'), '');
      await fs.writeFile(path.join(testDir, 'error.log'), '');
      await fs.writeFile(path.join(testDir, 'index.ts'), '');

      const info = await scanProject(testDir);

      expect(info.treeSummary).not.toContain('build');
      expect(info.treeSummary).not.toContain('error.log');
      expect(info.treeSummary).toContain('index.ts');
    });

    it('应限制扫描深度', async () => {
      // 创建深层嵌套
      let dir = testDir;
      for (let i = 0; i < 10; i++) {
        dir = path.join(dir, `level${i}`);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, 'file.ts'), '');
      }

      const info = await scanProject(testDir, { maxDepth: 2 });

      // 只有前几层被扫描
      expect(info.treeSummary.split('\n').length).toBeLessThan(20);
    });

    it('没有 package.json 时应使用目录名', async () => {
      await fs.writeFile(path.join(testDir, 'main.py'), 'print("hello")');

      const info = await scanProject(testDir);

      expect(info.name).toBe(path.basename(testDir));
    });

    it('应正确统计文件和目录数', async () => {
      await fs.mkdir(path.join(testDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(testDir, 'tests'), { recursive: true });
      await fs.writeFile(path.join(testDir, 'index.ts'), '');
      await fs.writeFile(path.join(testDir, 'src', 'app.ts'), '');
      await fs.writeFile(path.join(testDir, 'tests', 'app.test.ts'), '');

      const info = await scanProject(testDir);

      expect(info.fileCount).toBe(3);
      expect(info.dirCount).toBe(2);
    });
  });

  // ============================================================
  // formatProjectContext 测试
  // ============================================================

  describe('formatProjectContext', () => {
    it('应生成格式化的项目上下文', () => {
      const context = formatProjectContext({
        rootDir: '/tmp/project',
        name: 'my-app',
        type: 'Node.js + TypeScript',
        languages: ['TypeScript', 'JavaScript'],
        keyFiles: ['package.json', 'tsconfig.json'],
        treeSummary: '├── src/\n│   └── index.ts\n└── package.json',
        fileCount: 5,
        dirCount: 2,
      });

      expect(context).toContain('my-app');
      expect(context).toContain('Node.js + TypeScript');
      expect(context).toContain('TypeScript');
      expect(context).toContain('package.json');
      expect(context).toContain('项目结构');
      expect(context).toContain('index.ts');
    });

    it('树过大时应截断', () => {
      const bigTree = Array.from({ length: 100 }, (_, i) => `├── file${i}.ts`).join('\n');

      const context = formatProjectContext({
        rootDir: '/tmp',
        name: 'big-project',
        type: 'TypeScript',
        languages: ['TypeScript'],
        keyFiles: [],
        treeSummary: bigTree,
        fileCount: 100,
        dirCount: 1,
      });

      expect(context).toContain('部分');
      expect(context).toContain('共 100 项');
    });
  });
});
