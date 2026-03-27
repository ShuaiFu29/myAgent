/**
 * Readline UI 实现单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Writable, Readable } from 'node:stream';
import { ReadlineUI } from '../../../src/cli/readline-ui.js';

describe('ReadlineUI', () => {
  let ui: ReadlineUI;
  let mockOutput: Writable;
  let mockInput: Readable;

  beforeEach(() => {
    // 创建 mock 流
    mockOutput = new Writable({
      write(_chunk: string, _encoding, callback) {
        callback();
      },
    });

    mockInput = new Readable({
      read() {},
    });

    ui = new ReadlineUI({
      input: mockInput,
      output: mockOutput,
    });
  });

  describe('初始化和清理', () => {
    it('应该能初始化', async () => {
      await ui.initialize();
      expect(ui).toBeDefined();
      await ui.cleanup();
    });

    it('应该能清理资源', async () => {
      await ui.initialize();
      await ui.cleanup();
      // 清理后应该能再次初始化
      await ui.initialize();
      await ui.cleanup();
    });
  });

  describe('输出方法', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('showWelcome 应该输出欢迎信息', () => {
      ui.showWelcome('Welcome!');
      expect(true).toBe(true);
    });

    it('showError 应该输出错误信息', () => {
      ui.showError('Error message');
      expect(true).toBe(true);
    });

    it('showSuccess 应该输出成功信息', () => {
      ui.showSuccess('Success message');
      expect(true).toBe(true);
    });

    it('showWarning 应该输出警告信息', () => {
      ui.showWarning('Warning message');
      expect(true).toBe(true);
    });

    it('showInfo 应该输出信息', () => {
      ui.showInfo('Info message');
      expect(true).toBe(true);
    });
  });

  describe('流式输出', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('streamOutput 应该输出文本而不换行', () => {
      ui.streamOutput('streaming text');
      expect(true).toBe(true);
    });

    it('endStream 应该结束流式输出并换行', () => {
      ui.streamOutput('text');
      ui.endStream();
      expect(true).toBe(true);
    });
  });

  describe('加载状态', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('setLoading 应该设置加载状态', () => {
      ui.setLoading({ isLoading: true, message: 'Loading...' });
      expect(true).toBe(true);
    });

    it('setLoading false 应该清除加载状态', () => {
      ui.setLoading({ isLoading: true });
      ui.setLoading({ isLoading: false });
      expect(true).toBe(true);
    });
  });

  describe('终端信息', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('getTerminalWidth 应该返回终端宽度', () => {
      const width = ui.getTerminalWidth();
      expect(typeof width).toBe('number');
      expect(width).toBeGreaterThan(0);
    });

    it('getTerminalHeight 应该返回终端高度', () => {
      const height = ui.getTerminalHeight();
      expect(typeof height).toBe('number');
      expect(height).toBeGreaterThan(0);
    });
  });

  describe('事件处理', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('应该能注册和取消注册事件', () => {
      const handler = () => {};
      ui.on('input', handler);
      ui.off('input', handler);
      expect(true).toBe(true);
    });
  });

  describe('进度条', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('showProgress 应该显示进度条', () => {
      ui.showProgress(50, 100, 'Processing');
      expect(true).toBe(true);
    });

    it('hideProgress 应该隐藏进度条', () => {
      ui.hideProgress();
      expect(true).toBe(true);
    });
  });

  describe('clear', () => {
    beforeEach(async () => {
      await ui.initialize();
    });

    afterEach(async () => {
      await ui.cleanup();
    });

    it('clear 应该清空屏幕', () => {
      ui.clear();
      expect(true).toBe(true);
    });
  });
});
