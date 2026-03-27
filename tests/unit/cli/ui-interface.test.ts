/**
 * UI 接口单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  registerUI,
  getUI,
  listAvailableUIs,
  type UIInterface,
} from '../../../src/cli/ui-interface.js';

describe('UI Interface', () => {
  describe('UI 注册和获取', () => {
    it('应该能注册 UI 实现', () => {
      const mockUI: UIInterface = {
        initialize: async () => {},
        cleanup: async () => {},
        showWelcome: () => {},
        prompt: async () => 'test',
        output: () => {},
        streamOutput: () => {},
        endStream: () => {},
        setLoading: () => {},
        showError: () => {},
        showSuccess: () => {},
        showWarning: () => {},
        showInfo: () => {},
        requestPermission: async () => ({ approved: false }),
        showHelp: () => {},
        clear: () => {},
        showProgress: () => {},
        hideProgress: () => {},
        on: () => {},
        off: () => {},
        getTerminalWidth: () => 80,
        getTerminalHeight: () => 24,
      };

      registerUI('test-ui', () => mockUI);
      const ui = getUI('test-ui');
      expect(ui).toBe(mockUI);
    });

    it('应该能列出所有已注册的 UI', () => {
      const uis = listAvailableUIs();
      expect(uis).toContain('readline');
    });

    it('获取不存在的 UI 应返回 null', () => {
      const ui = getUI('non-existent-ui');
      expect(ui).toBeNull();
    });
  });

  describe('默认 readline UI', () => {
    it('应该自动注册 readline UI', () => {
      const ui = getUI('readline');
      expect(ui).not.toBeNull();
    });

    it('readline UI 应实现所有必需的方法', () => {
      const ui = getUI('readline');
      expect(ui).toHaveProperty('initialize');
      expect(ui).toHaveProperty('cleanup');
      expect(ui).toHaveProperty('showWelcome');
      expect(ui).toHaveProperty('prompt');
      expect(ui).toHaveProperty('output');
      expect(ui).toHaveProperty('streamOutput');
      expect(ui).toHaveProperty('endStream');
      expect(ui).toHaveProperty('setLoading');
      expect(ui).toHaveProperty('showError');
      expect(ui).toHaveProperty('showSuccess');
      expect(ui).toHaveProperty('showWarning');
      expect(ui).toHaveProperty('showInfo');
      expect(ui).toHaveProperty('requestPermission');
      expect(ui).toHaveProperty('showHelp');
      expect(ui).toHaveProperty('clear');
      expect(ui).toHaveProperty('showProgress');
      expect(ui).toHaveProperty('hideProgress');
      expect(ui).toHaveProperty('on');
      expect(ui).toHaveProperty('off');
      expect(ui).toHaveProperty('getTerminalWidth');
      expect(ui).toHaveProperty('getTerminalHeight');
    });
  });
});
