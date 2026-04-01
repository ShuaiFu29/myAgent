/**
 * 工具超时控制单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ToolTimeoutController, TimeoutError, executeWithTimeout } from '../../src/core/tool-timeout.js';

describe('ToolTimeoutController', () => {
  let controller: ToolTimeoutController;

  beforeEach(() => {
    controller = new ToolTimeoutController({
      defaultTimeout: 1000,
      toolTimeouts: {
        'slow-tool': 500,
      },
    });
  });

  describe('基本超时', () => {
    it('应该在超时时抛出 TimeoutError', async () => {
      const slowFn = () =>
        new Promise((resolve) => {
          setTimeout(() => resolve('done'), 2000);
        });

      await expect(controller.executeWithTimeout('test-tool', slowFn)).rejects.toThrow(
        TimeoutError,
      );
    });

    it('应该在完成前返回结果', async () => {
      const fastFn = () => Promise.resolve('done');

      const result = await controller.executeWithTimeout('test-tool', fastFn);
      expect(result).toBe('done');
    });
  });

  describe('工具特定超时', () => {
    it('应该使用工具特定的超时时间', async () => {
      const slowFn = () =>
        new Promise((resolve) => {
          setTimeout(() => resolve('done'), 1000);
        });

      // slow-tool 的超时是 500ms，所以应该超时
      await expect(controller.executeWithTimeout('slow-tool', slowFn)).rejects.toThrow(
        TimeoutError,
      );
    });
  });

  describe('超时配置', () => {
    it('应该能够设置工具超时', () => {
      controller.setTimeout('custom-tool', 2000);
      expect(controller.getTimeout('custom-tool')).toBe(2000);
    });

    it('应该返回默认超时', () => {
      expect(controller.getTimeout('unknown-tool')).toBe(1000);
    });
  });

  describe('清理', () => {
    it('应该清理活跃的超时计时器', () => {
      const slowFn = () =>
        new Promise((resolve) => {
          setTimeout(() => resolve('done'), 5000);
        });

      // 启动一个会超时的操作（不 await，因为我们只测试 cleanup 是否清理了计时器）
      controller.executeWithTimeout('test-tool', slowFn);

      // 清理前应该有活跃计时器
      expect(controller.getActiveTimeoutCount()).toBe(1);

      // 立即清理
      controller.cleanup();

      // 活跃超时数应该为 0
      expect(controller.getActiveTimeoutCount()).toBe(0);
    });
  });
});

describe('executeWithTimeout 函数', () => {
  it('应该在超时时抛出错误', async () => {
    const slowFn = () =>
      new Promise((resolve) => {
        setTimeout(() => resolve('done'), 2000);
      });

    await expect(executeWithTimeout('test-tool', slowFn, 500)).rejects.toThrow(TimeoutError);
  });

  it('应该在完成前返回结果', async () => {
    const fastFn = () => Promise.resolve('done');

    const result = await executeWithTimeout('test-tool', fastFn, 1000);
    expect(result).toBe('done');
  });

  it('应该使用默认超时时间', async () => {
    const slowFn = () =>
      new Promise((resolve) => {
        setTimeout(() => resolve('done'), 40000);
      });

    // 默认超时是 30 秒，所以这个应该超时
    await expect(executeWithTimeout('test-tool', slowFn)).rejects.toThrow(TimeoutError);
  }, 35_000); // 需要等待 30s 默认超时触发
});

describe('TimeoutError', () => {
  it('应该包含工具名称和超时时间', () => {
    const error = new TimeoutError('test-tool', 5000);
    expect(error.toolName).toBe('test-tool');
    expect(error.timeoutMs).toBe(5000);
    expect(error.message).toContain('test-tool');
    expect(error.message).toContain('5000');
  });
});
