/**
 * 非交互模式单元测试
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createNonInteractiveCallbacks, readStdinPipe } from '../../../src/cli/non-interactive.js';

describe('readStdinPipe', () => {
  const originalIsTTY = process.stdin.isTTY;

  afterEach(() => {
    // 恢复原始值
    Object.defineProperty(process.stdin, 'isTTY', { value: originalIsTTY, writable: true });
  });

  it('TTY 模式下应返回 null', async () => {
    Object.defineProperty(process.stdin, 'isTTY', { value: true, writable: true });
    const result = await readStdinPipe();
    expect(result).toBeNull();
  });
});

describe('createNonInteractiveCallbacks', () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdoutSpy = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    stderrSpy = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
    vi.restoreAllMocks();
  });

  describe('管道模式 (pipeMode=true)', () => {
    it('onTextChunk 应输出纯文本到 stdout', () => {
      const callbacks = createNonInteractiveCallbacks({ pipeMode: true });
      callbacks.onTextChunk('hello world');
      expect(stdoutSpy).toHaveBeenCalledWith('hello world');
    });

    it('onToolStart 不应有输出', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: true });
      callbacks.onToolStart('read_file', { path: 'test.ts' });
      expect(consoleSpy).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('onToolEnd 不应有输出', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: true });
      callbacks.onToolEnd('read_file', { success: true, content: 'file content here' });
      expect(consoleSpy).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('onError 应输出到 stderr', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: true });
      callbacks.onError(new Error('test error'));
      expect(consoleSpy).toHaveBeenCalledWith('test error');
      consoleSpy.mockRestore();
    });

    it('onPermissionRequest 应自动拒绝并输出拒绝信息到 stderr', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: true });
      const result = await callbacks.onPermissionRequest('exec_command', { command: 'rm -rf /' });
      expect(result).toBe(false);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('exec_command'),
      );
      consoleSpy.mockRestore();
    });
  });

  describe('非管道模式 (pipeMode=false)', () => {
    it('onToolStart 应输出到 stderr', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: false });
      callbacks.onToolStart('read_file', { path: 'test.ts' });
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('onToolEnd 应输出到 stderr', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: false });
      callbacks.onToolEnd('read_file', { success: true, content: 'ok' }, 150);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('onPermissionRequest 应自动拒绝并提示使用 --auto-approve', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: false });
      const result = await callbacks.onPermissionRequest('write_file', { path: 'x.ts' });
      expect(result).toBe(false);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('--auto-approve'),
      );
      consoleSpy.mockRestore();
    });

    it('onError 应输出彩色错误信息', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: false });
      callbacks.onError(new Error('something wrong'));
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('something wrong'),
      );
      consoleSpy.mockRestore();
    });

    it('onComplete 应输出换行', () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks({ pipeMode: false });
      callbacks.onComplete();
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe('默认选项', () => {
    it('不传参数时 pipeMode 默认为 false', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const callbacks = createNonInteractiveCallbacks();
      // 非 pipe 模式下 onToolStart 应有输出
      callbacks.onToolStart('list_dir', { path: '.' });
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });
});
