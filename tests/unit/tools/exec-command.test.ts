/**
 * exec_command 工具单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createExecCommandTool } from '../../../src/tools/exec-command.js';
import type { Tool } from '../../../src/core/types.js';

describe('exec_command', () => {
  let tmpDir: string;
  let tool: Tool;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcc-test-exec-'));
    tool = createExecCommandTool(tmpDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('应正常执行命令并返回 stdout', async () => {
    const result = await tool.execute({ command: 'echo "hello world"' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('hello world');
    expect(result.metadata?.exitCode).toBe(0);
  });

  it('命令执行失败时应返回非零退出码和 stderr', async () => {
    const result = await tool.execute({ command: 'ls /nonexistent_dir_12345' });

    expect(result.success).toBe(false);
    expect(result.metadata?.exitCode).not.toBe(0);
  });

  it('命令超时时应返回超时错误', async () => {
    // 使用 sleep 命令并设置极短超时
    const result = await tool.execute({
      command: 'sleep 10',
      timeout: 500,
    });

    expect(result.success).toBe(false);
    expect(result.content).toContain('超时');
    expect(result.metadata?.timedOut).toBe(true);
  }, 10000);

  it('应支持指定 cwd 工作目录', async () => {
    // 在临时目录下创建子目录
    const subDir = path.join(tmpDir, 'subdir');
    await fs.mkdir(subDir);
    await fs.writeFile(path.join(subDir, 'test.txt'), 'hello');

    const result = await tool.execute({
      command: 'ls',
      cwd: 'subdir',
    });

    expect(result.success).toBe(true);
    expect(result.content).toContain('test.txt');
  });

  it('命令不存在时应返回错误', async () => {
    const result = await tool.execute({
      command: 'this_command_does_not_exist_xyz',
    });

    expect(result.success).toBe(false);
  });

  it('应能执行多行命令', async () => {
    const result = await tool.execute({
      command: 'echo "line1" && echo "line2"',
    });

    expect(result.success).toBe(true);
    expect(result.content).toContain('line1');
    expect(result.content).toContain('line2');
  });

  it('无输出的成功命令应返回提示', async () => {
    const result = await tool.execute({ command: 'true' });

    expect(result.success).toBe(true);
    expect(result.content).toContain('无输出');
  });
});
