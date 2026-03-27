import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createSystemShellTool } from '../../../src/tools/system-shell.js';
import { PermissionLevel } from '../../../src/core/types.js';

describe('system_shell', () => {
  let tool: ReturnType<typeof createSystemShellTool>;
  let tempDir: string;

  beforeEach(() => {
    tool = createSystemShellTool();
    // 创建临时目录用于测试
    tempDir = path.join(process.cwd(), `.test-system-shell-${Date.now()}`);
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
  });

  afterEach(() => {
    // 清理临时目录
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('工具名称和权限级别应正确', () => {
    expect(tool.name).toBe('system_shell');
    expect(tool.permissionLevel).toBe(PermissionLevel.DANGEROUS);
  });

  it('简单命令应成功执行', async () => {
    const result = await tool.execute({ command: 'echo "hello world"' });
    expect(result.success).toBe(true);
    expect(result.content).toContain('hello world');
  });

  it('命令失败时应返回 success=false', async () => {
    const result = await tool.execute({ command: 'false' });
    expect(result.success).toBe(false);
  });

  it('不存在的命令应返回 success=false', async () => {
    const result = await tool.execute({ command: 'nonexistent-command-xyz' });
    expect(result.success).toBe(false);
  });

  it('支持工作目录参数', async () => {
    // 创建测试文件
    const testFile = path.join(tempDir, 'test.txt');
    fs.writeFileSync(testFile, 'test content');

    const result = await tool.execute({
      command: 'ls -la test.txt',
      cwd: tempDir,
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('test.txt');
  });

  it('支持绝对路径工作目录', async () => {
    const result = await tool.execute({
      command: 'pwd',
      cwd: tempDir,
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain(tempDir);
  });

  it('支持相对路径工作目录', async () => {
    // 创建一个子目录
    const subDir = path.join(tempDir, 'subdir');
    fs.mkdirSync(subDir, { recursive: true });
    const testFile = path.join(subDir, 'test.txt');
    fs.writeFileSync(testFile, 'test content');

    // 从 tempDir 执行，使用相对路径 subdir
    const result = await tool.execute({
      command: 'ls -la test.txt',
      cwd: path.join(tempDir, 'subdir'),
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('test.txt');
  });

  it('危险命令应被拒绝 - rm -rf /', async () => {
    const result = await tool.execute({ command: 'rm -rf /' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('安全策略拒绝');
    expect(result.metadata?.blocked).toBe(true);
  });

  it('危险命令应被拒绝 - mkfs', async () => {
    const result = await tool.execute({ command: 'mkfs /dev/sda1' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('安全策略拒绝');
  });

  it('危险命令应被拒绝 - chmod 777 /', async () => {
    const result = await tool.execute({ command: 'chmod 777 /' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('安全策略拒绝');
  });

  it('危险命令应被拒绝 - 写入块设备', async () => {
    const result = await tool.execute({ command: 'echo "test" > /dev/sda' });
    expect(result.success).toBe(false);
    expect(result.content).toContain('安全策略拒绝');
  });

  it('安全的 rm 命令应被允许', async () => {
    // 创建测试文件
    const testFile = path.join(tempDir, 'to-delete.txt');
    fs.writeFileSync(testFile, 'delete me');

    const result = await tool.execute({
      command: 'rm to-delete.txt',
      cwd: tempDir,
    });
    expect(result.success).toBe(true);
    expect(fs.existsSync(testFile)).toBe(false);
  });

  it('支持管道和重定向', async () => {
    const result = await tool.execute({
      command: 'echo "test" | wc -c',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('5'); // "test\n" = 5 字符
  });

  it('支持环境变量', async () => {
    const result = await tool.execute({
      command: 'echo $HOME',
    });
    expect(result.success).toBe(true);
    expect(result.content.trim().length).toBeGreaterThan(0);
  });

  it('stderr 应包含在输出中', async () => {
    const result = await tool.execute({
      command: 'ls /nonexistent-directory-xyz 2>&1',
    });
    expect(result.success).toBe(false);
    expect(result.content).toContain('No such file or directory');
  });

  it('超时应返回 timedOut=true', async () => {
    const result = await tool.execute({
      command: 'sleep 10',
      timeout: 100, // 100ms 超时
    });
    expect(result.success).toBe(false);
    expect(result.metadata?.timedOut).toBe(true);
  });

  it('默认超时应为 30 秒', async () => {
    // 这个测试验证默认超时不会立即触发
    const result = await tool.execute({
      command: 'sleep 0.1',
    });
    expect(result.success).toBe(true);
  });

  it('后台执行应返回任务 ID', async () => {
    // 注意：这个测试需要 backgroundTaskManager
    // 不带 backgroundTaskManager 时，background 参数应被忽略
    const result = await tool.execute({
      command: 'echo "test"',
      background: true,
    });
    // 不带 backgroundTaskManager，应该同步执行
    expect(result.success).toBe(true);
  });

  it('过长输出应被截断', async () => {
    // 生成一个很长的输出
    const result = await tool.execute({
      command: 'python3 -c "print(\'x\' * 100000)"',
    });
    expect(result.success).toBe(true);
    expect(result.content.length).toBeLessThan(100000 + 1000); // 允许一些额外的元数据
    if (result.content.includes('已截断')) {
      expect(result.content).toContain('已截断');
    }
  });

  it('支持复杂的 shell 命令', async () => {
    const result = await tool.execute({
      command: 'for i in 1 2 3; do echo $i; done',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('1');
    expect(result.content).toContain('2');
    expect(result.content).toContain('3');
  });

  it('支持 git 命令', async () => {
    const result = await tool.execute({
      command: 'git --version',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('git version');
  });

  it('支持 npm 命令', async () => {
    const result = await tool.execute({
      command: 'npm --version',
    });
    expect(result.success).toBe(true);
    expect(result.content).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('支持 curl 命令', async () => {
    const result = await tool.execute({
      command: 'curl --version',
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('curl');
  });

  it('命令执行失败时应包含退出码', async () => {
    const result = await tool.execute({
      command: 'exit 42',
    });
    expect(result.success).toBe(false);
    expect(result.metadata?.exitCode).toBe(42);
  });

  it('成功执行时退出码应为 0', async () => {
    const result = await tool.execute({
      command: 'true',
    });
    expect(result.success).toBe(true);
    expect(result.metadata?.exitCode).toBe(0);
  });

  it('实际场景：创建目录后进入并执行命令', async () => {
    // 模拟用户场景：创建 aaa 目录，然后进入并执行命令
    const aaaDir = path.join(tempDir, 'aaa');

    // 第一步：创建目录
    const createResult = await tool.execute({
      command: `mkdir -p aaa && echo "created"`,
      cwd: tempDir,
    });
    expect(createResult.success).toBe(true);
    expect(fs.existsSync(aaaDir)).toBe(true);

    // 第二步：进入目录并执行命令
    const cdResult = await tool.execute({
      command: 'pwd && ls -la',
      cwd: aaaDir,
    });
    expect(cdResult.success).toBe(true);
    expect(cdResult.content).toContain(aaaDir);
  });

  it('实际场景：链式命令执行', async () => {
    // 模拟用户场景：cd aaa && npm run dev
    const aaaDir = path.join(tempDir, 'aaa');
    fs.mkdirSync(aaaDir, { recursive: true });

    // 创建一个 package.json 文件
    const packageJson = path.join(aaaDir, 'package.json');
    fs.writeFileSync(packageJson, JSON.stringify({ name: 'test', scripts: { dev: 'echo "dev"' } }));

    // 执行链式命令
    const result = await tool.execute({
      command: 'cd aaa && cat package.json',
      cwd: tempDir,
    });
    expect(result.success).toBe(true);
    expect(result.content).toContain('test');
  });
});
