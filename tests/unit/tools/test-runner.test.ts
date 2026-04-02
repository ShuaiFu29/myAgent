/**
 * test_runner 工具测试
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as child_process from 'node:child_process';
import * as fs from 'node:fs';
import { createTestRunnerTool } from '../../../src/tools/test-runner.js';
import { PermissionLevel } from '../../../src/core/types.js';

vi.mock('node:child_process');
vi.mock('node:fs');

const mockExec = vi.mocked(child_process.exec);
const mockExistsSync = vi.mocked(fs.existsSync);
const mockReadFileSync = vi.mocked(fs.readFileSync);

describe('test_runner', () => {
  const workingDir = '/tmp/test-project';
  let tool: ReturnType<typeof createTestRunnerTool>;

  beforeEach(() => {
    vi.resetAllMocks();
    tool = createTestRunnerTool(workingDir);
    // Default: package.json with vitest
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      JSON.stringify({
        devDependencies: { vitest: '^2.0.0' },
        scripts: { test: 'vitest run' },
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('tool metadata', () => {
    it('should have correct name and permission level', () => {
      expect(tool.name).toBe('test_runner');
      expect(tool.permissionLevel).toBe(PermissionLevel.MODERATE);
    });

    it('should have descriptive description', () => {
      expect(tool.description).toContain('测试');
      expect(tool.description).toContain('vitest');
    });
  });

  describe('framework detection', () => {
    it('should detect vitest from devDependencies', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'Tests  5 passed (5)\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.success).toBe(true);
      expect(result.content).toContain('vitest');
      expect(result.metadata?.framework).toBe('vitest');
    });

    it('should detect jest from devDependencies', async () => {
      mockReadFileSync.mockReturnValue(
        JSON.stringify({
          devDependencies: { jest: '^29.0.0' },
          scripts: { test: 'jest' },
        }),
      );

      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'Tests:  5 passed, 5 total\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.success).toBe(true);
      expect(result.metadata?.framework).toBe('jest');
    });

    it('should detect pytest from pyproject.toml', async () => {
      mockExistsSync.mockImplementation((p: any) => {
        return p.toString().endsWith('pyproject.toml');
      });
      mockReadFileSync.mockImplementation(() => {
        throw new Error('no package.json');
      });

      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, '5 passed\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.metadata?.framework).toBe('pytest');
    });

    it('should detect go test from go.mod', async () => {
      mockExistsSync.mockImplementation((p: any) => {
        return p.toString().endsWith('go.mod');
      });
      mockReadFileSync.mockImplementation(() => {
        throw new Error('no package.json');
      });

      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'ok  mypackage 0.5s\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.metadata?.framework).toBe('go');
    });

    it('should use specified framework when provided', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, '5 passed\n', '');
        return {} as any;
      });

      const result = await tool.execute({ framework: 'pytest' });
      expect(result.metadata?.framework).toBe('pytest');
    });
  });

  describe('test execution', () => {
    it('should run tests successfully', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, ' ✓ tests/unit/foo.test.ts (5 tests)\n\nTests  5 passed (5)\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.success).toBe(true);
      expect(result.content).toContain('全部通过');
      expect(result.content).toContain('vitest');
    });

    it('should handle test failures', async () => {
      const error = new Error('test failed') as any;
      error.code = 1;

      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(
          error,
          ' ✗ should add numbers\n  Error: expect(2).toBe(3)\n\nTests  1 failed, 4 passed (5)\n',
          '',
        );
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.success).toBe(false);
      expect(result.content).toContain('存在失败');
    });

    it('should pass target file to test command', async () => {
      let capturedCmd = '';
      mockExec.mockImplementation((cmd: any, _opts: any, cb: any) => {
        capturedCmd = cmd;
        cb(null, 'Tests  1 passed (1)\n', '');
        return {} as any;
      });

      await tool.execute({ target: 'tests/unit/foo.test.ts' });
      expect(capturedCmd).toContain('tests/unit/foo.test.ts');
    });

    it('should pass grep pattern to test command', async () => {
      let capturedCmd = '';
      mockExec.mockImplementation((cmd: any, _opts: any, cb: any) => {
        capturedCmd = cmd;
        cb(null, 'Tests  1 passed (1)\n', '');
        return {} as any;
      });

      await tool.execute({ grep: 'user login' });
      expect(capturedCmd).toContain('user login');
    });

    it('should use custom working directory', async () => {
      let capturedOpts: any = {};
      mockExec.mockImplementation((_cmd: any, opts: any, cb: any) => {
        capturedOpts = opts;
        cb(null, 'Tests  1 passed (1)\n', '');
        return {} as any;
      });

      await tool.execute({ cwd: 'packages/core' });
      expect(capturedOpts.cwd).toContain('packages/core');
    });

    it('should truncate very long output', async () => {
      const longOutput = 'x'.repeat(50_000);
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, longOutput, '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.content.length).toBeLessThan(50_000);
      expect(result.content).toContain('省略中间部分');
    });

    it('should include stderr in output when relevant', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'Tests  1 passed (1)\n', 'Warning: some issue\n');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.content).toContain('stderr');
      expect(result.content).toContain('some issue');
    });

    it('should filter noise from stderr', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'Tests  1 passed (1)\n', 'ExperimentalWarning: something\nDeprecationWarning: old API\n');
        return {} as any;
      });

      const result = await tool.execute({});
      // Filtered warnings should not appear
      expect(result.content).not.toContain('ExperimentalWarning');
    });

    it('should set CI=1 and FORCE_COLOR=0 env vars', async () => {
      let capturedOpts: any = {};
      mockExec.mockImplementation((_cmd: any, opts: any, cb: any) => {
        capturedOpts = opts;
        cb(null, 'ok\n', '');
        return {} as any;
      });

      await tool.execute({});
      expect(capturedOpts.env.CI).toBe('1');
      expect(capturedOpts.env.FORCE_COLOR).toBe('0');
    });
  });

  describe('result structure', () => {
    it('should include framework, command, and exit code in metadata', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'Tests  5 passed (5)\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.metadata).toBeDefined();
      expect(result.metadata?.framework).toBe('vitest');
      expect(result.metadata?.command).toContain('vitest');
      expect(result.metadata?.exitCode).toBe(0);
      expect(result.metadata?.hasFailures).toBe(false);
    });

    it('should include structured sections in content', async () => {
      mockExec.mockImplementation((_cmd: any, _opts: any, cb: any) => {
        cb(null, 'Tests  5 passed (5)\n', '');
        return {} as any;
      });

      const result = await tool.execute({});
      expect(result.content).toContain('## 测试执行结果');
      expect(result.content).toContain('**框架**');
      expect(result.content).toContain('**命令**');
      expect(result.content).toContain('**退出码**');
      expect(result.content).toContain('**状态**');
    });
  });
});
