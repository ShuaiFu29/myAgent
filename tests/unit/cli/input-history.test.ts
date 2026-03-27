/**
 * InputHistory 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { InputHistory } from '../../../src/cli/input-history.js';

describe('InputHistory', () => {
  let tmpDir: string;
  let historyFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'input-history-'));
    historyFile = path.join(tmpDir, 'history');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('初始状态为空', () => {
    const history = new InputHistory({ historyFile });
    expect(history.count).toBe(0);
    expect(history.getEntries()).toEqual([]);
  });

  it('应正确添加历史记录', () => {
    const history = new InputHistory({ historyFile });
    history.add('hello');
    history.add('world');
    expect(history.count).toBe(2);
    expect(history.getEntries()).toEqual(['hello', 'world']);
  });

  it('连续重复不应被记录', () => {
    const history = new InputHistory({ historyFile });
    history.add('hello');
    history.add('hello');
    history.add('hello');
    expect(history.count).toBe(1);
  });

  it('非连续重复应被记录', () => {
    const history = new InputHistory({ historyFile });
    history.add('hello');
    history.add('world');
    history.add('hello');
    expect(history.count).toBe(3);
    expect(history.getEntries()).toEqual(['hello', 'world', 'hello']);
  });

  it('空白输入不应被记录', () => {
    const history = new InputHistory({ historyFile });
    history.add('');
    history.add('   ');
    history.add('\n');
    expect(history.count).toBe(0);
  });

  it('应自动 trim 输入', () => {
    const history = new InputHistory({ historyFile });
    history.add('  hello  ');
    expect(history.getEntries()).toEqual(['hello']);
  });

  it('getReversed 应返回反序', () => {
    const history = new InputHistory({ historyFile });
    history.add('first');
    history.add('second');
    history.add('third');
    expect(history.getReversed()).toEqual(['third', 'second', 'first']);
  });

  it('超过容量限制应裁剪旧记录', () => {
    const history = new InputHistory({ historyFile, maxEntries: 3 });
    history.add('a');
    history.add('b');
    history.add('c');
    history.add('d');
    expect(history.count).toBe(3);
    expect(history.getEntries()).toEqual(['b', 'c', 'd']);
  });

  it('clear 应清空历史', () => {
    const history = new InputHistory({ historyFile });
    history.add('hello');
    history.add('world');
    history.clear();
    expect(history.count).toBe(0);
    expect(history.getEntries()).toEqual([]);
  });

  describe('持久化', () => {
    it('save 和 load 应正确往返', () => {
      const history1 = new InputHistory({ historyFile });
      history1.add('cmd1');
      history1.add('cmd2');
      history1.add('cmd3');
      history1.save();

      // 验证文件存在
      expect(fs.existsSync(historyFile)).toBe(true);

      // 新实例加载
      const history2 = new InputHistory({ historyFile });
      history2.load();
      expect(history2.count).toBe(3);
      expect(history2.getEntries()).toEqual(['cmd1', 'cmd2', 'cmd3']);
    });

    it('load 文件不存在时应静默降级', () => {
      const history = new InputHistory({ historyFile: path.join(tmpDir, 'nonexistent') });
      history.load();
      expect(history.count).toBe(0);
    });

    it('save 目录不存在时应自动创建', () => {
      const deepFile = path.join(tmpDir, 'deep', 'nested', 'history');
      const history = new InputHistory({ historyFile: deepFile });
      history.add('test');
      history.save();
      expect(fs.existsSync(deepFile)).toBe(true);
    });

    it('load 后超限应裁剪', () => {
      // 先写入 5 条
      const history1 = new InputHistory({ historyFile });
      for (let i = 0; i < 5; i++) {
        history1.add(`cmd${i}`);
      }
      history1.save();

      // 以 maxEntries=3 加载
      const history2 = new InputHistory({ historyFile, maxEntries: 3 });
      history2.load();
      expect(history2.count).toBe(3);
      expect(history2.getEntries()).toEqual(['cmd2', 'cmd3', 'cmd4']);
    });
  });
});
