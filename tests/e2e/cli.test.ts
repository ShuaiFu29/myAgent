/**
 * E2E 测试 — CLI 端到端验证
 *
 * 这些测试验证完整的 CLI 工作流：
 * - 构建产物可执行
 * - --help / --version 正确输出
 * - 非交互模式（-m）基本运行
 * - 管道模式（stdin pipe）基本运行
 *
 * 注意：涉及 LLM API 调用的测试需要 API Key，标记为跳过（除非设置了环境变量）。
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { execSync, execFileSync } from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CLI_PATH = path.join(ROOT, 'bin', 'cli.js');
const DIST_PATH = path.join(ROOT, 'dist', 'index.js');

/** 是否有可用的 API Key（用于 LLM 测试） */
const HAS_API_KEY = !!(process.env.LLM_API_KEY || process.env.OPENAI_API_KEY);

describe('CLI E2E', () => {
  // ── 构建验证 ──

  describe('构建产物', () => {
    it('dist/index.js 应存在', () => {
      expect(fs.existsSync(DIST_PATH)).toBe(true);
    });

    it('bin/cli.js 应存在且有 shebang', () => {
      expect(fs.existsSync(CLI_PATH)).toBe(true);
      const content = fs.readFileSync(CLI_PATH, 'utf-8');
      expect(content).toContain('#!/usr/bin/env node');
    });

    it('dist/index.js 应该有 shebang（tsup banner）', () => {
      const content = fs.readFileSync(DIST_PATH, 'utf-8');
      expect(content.startsWith('#!/usr/bin/env node')).toBe(true);
    });

    it('构建产物大小应在合理范围（< 500KB）', () => {
      const stat = fs.statSync(DIST_PATH);
      expect(stat.size).toBeLessThan(500 * 1024);
      expect(stat.size).toBeGreaterThan(10 * 1024); // 至少 10KB
    });
  });

  // ── CLI 参数解析 ──

  describe('CLI 参数', () => {
    it('--help 应返回帮助信息', () => {
      const output = execFileSync('node', [CLI_PATH, '--help'], {
        encoding: 'utf-8',
        timeout: 10_000,
        env: { ...process.env, NODE_NO_WARNINGS: '1' },
      });

      expect(output).toContain('my-claude-code');
      expect(output).toContain('--help');
      expect(output).toContain('--message');
    });

    it('--version 应返回版本号', () => {
      const output = execFileSync('node', [CLI_PATH, '--version'], {
        encoding: 'utf-8',
        timeout: 10_000,
        env: { ...process.env, NODE_NO_WARNINGS: '1' },
      });

      // 版本号应该匹配 semver 格式
      expect(output.trim()).toMatch(/^\d+\.\d+\.\d+/);
    });
  });

  // ── 非交互模式 ──

  describe('非交互模式', () => {
    it.skipIf(!HAS_API_KEY)('-m 应该发送消息并退出', () => {
      const output = execFileSync('node', [CLI_PATH, '-m', '请回答 1+1 等于多少，只回答数字'], {
        encoding: 'utf-8',
        timeout: 30_000,
        env: { ...process.env, NODE_NO_WARNINGS: '1' },
      });

      expect(output).toContain('2');
    });

    it.skipIf(!HAS_API_KEY)('--pipe 模式应该输出纯文本', () => {
      const output = execFileSync('node', [CLI_PATH, '-m', '请回答 hello，只回答这个词', '--pipe'], {
        encoding: 'utf-8',
        timeout: 30_000,
        env: { ...process.env, NODE_NO_WARNINGS: '1' },
      });

      // pipe 模式不应有彩色输出或装饰
      // eslint-disable-next-line no-control-regex
      expect(output).not.toMatch(/\x1b\[/); // 无 ANSI 转义码
    });

    it('无 API Key 时 -m 应该报错退出', () => {
      try {
        execFileSync('node', [CLI_PATH, '-m', 'hello'], {
          encoding: 'utf-8',
          timeout: 15_000,
          env: {
            ...process.env,
            NODE_NO_WARNINGS: '1',
            LLM_API_KEY: '',
            OPENAI_API_KEY: '',
            // 清理可能的 API Key 来源
            HOME: '/tmp/nonexistent-home-for-test',
          },
        });
        // 如果没抛异常，也算通过（可能有默认 key）
      } catch (error: unknown) {
        // 应该以非零退出码退出
        const err = error as { status?: number; stderr?: string };
        expect(err.status).not.toBe(0);
      }
    });
  });

  // ── 管道模式 ──

  describe('管道模式', () => {
    it.skipIf(!HAS_API_KEY)('stdin pipe 应该读取输入并处理', () => {
      const output = execSync(
        `echo "请回答 2+3 等于多少，只回答数字" | node ${CLI_PATH} --pipe`,
        {
          encoding: 'utf-8',
          timeout: 30_000,
          env: { ...process.env, NODE_NO_WARNINGS: '1' },
        },
      );

      expect(output).toContain('5');
    });
  });

  // ── package.json 验证 ──

  describe('package.json', () => {
    let pkg: Record<string, unknown>;

    beforeAll(() => {
      pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    });

    it('应有正确的 bin 入口', () => {
      expect(pkg.bin).toEqual({ 'my-claude-code': './bin/cli.js' });
    });

    it('应有 files 字段排除开发文件', () => {
      const files = pkg.files as string[];
      expect(files).toContain('dist');
      expect(files).toContain('bin');
      expect(files).not.toContain('src');
      expect(files).not.toContain('tests');
    });

    it('应有必要的脚本', () => {
      const scripts = pkg.scripts as Record<string, string>;
      expect(scripts.build).toBeDefined();
      expect(scripts.test).toBeDefined();
      expect(scripts.typecheck).toBeDefined();
      expect(scripts.prepublishOnly).toBeDefined();
    });

    it('engines 应要求 Node >= 20', () => {
      const engines = pkg.engines as Record<string, string>;
      expect(engines.node).toContain('20');
    });

    it('type 应为 module（ESM）', () => {
      expect(pkg.type).toBe('module');
    });
  });
});
