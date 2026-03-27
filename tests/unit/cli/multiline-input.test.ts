/**
 * MultilineInput 单元测试
 */

import { describe, it, expect } from 'vitest';
import { MultilineInput } from '../../../src/cli/multiline-input.js';

describe('MultilineInput', () => {
  it('三引号开始多行模式', () => {
    const ml = new MultilineInput();
    expect(ml.isMultilineStart('"""')).toBe(true);
    expect(ml.isActive).toBe(false); // 还没 start
    ml.start('"""');
    expect(ml.isActive).toBe(true);
  });

  it('三引号结束多行模式', () => {
    const ml = new MultilineInput();
    ml.start('"""');
    expect(ml.isActive).toBe(true);

    const ended = ml.appendLine('"""');
    expect(ended).toBe(true);
    expect(ml.isActive).toBe(false);
  });

  it('首行内容保留', () => {
    const ml = new MultilineInput();
    ml.start('"""请帮我写一个函数');
    expect(ml.isActive).toBe(true);

    ml.appendLine('函数参数: name');
    ml.appendLine('"""');

    expect(ml.getContent()).toBe('请帮我写一个函数\n函数参数: name');
  });

  it('多行内容合并', () => {
    const ml = new MultilineInput();
    ml.start('"""');
    ml.appendLine('第一行');
    ml.appendLine('第二行');
    ml.appendLine('第三行');
    ml.appendLine('"""');

    expect(ml.getContent()).toBe('第一行\n第二行\n第三行');
  });

  it('非三引号不触发', () => {
    const ml = new MultilineInput();
    expect(ml.isMultilineStart('hello world')).toBe(false);
    expect(ml.isMultilineStart('"hello"')).toBe(false);
    expect(ml.isMultilineStart('""hello""')).toBe(false);
  });

  it('空多行输入', () => {
    const ml = new MultilineInput();
    ml.start('"""');
    ml.appendLine('"""');

    expect(ml.getContent()).toBe('');
  });

  it('reset 清空状态', () => {
    const ml = new MultilineInput();
    ml.start('"""');
    ml.appendLine('some content');
    expect(ml.isActive).toBe(true);

    ml.reset();
    expect(ml.isActive).toBe(false);
    expect(ml.getContent()).toBe('');
  });

  it('保留缩进和空行', () => {
    const ml = new MultilineInput();
    ml.start('"""');
    ml.appendLine('  function foo() {');
    ml.appendLine('');
    ml.appendLine('    return 42;');
    ml.appendLine('  }');
    ml.appendLine('"""');

    const expected = '  function foo() {\n\n    return 42;\n  }';
    expect(ml.getContent()).toBe(expected);
  });

  it('自定义分隔符', () => {
    const ml = new MultilineInput({ delimiter: '---' });
    expect(ml.isMultilineStart('---')).toBe(true);
    ml.start('---');
    ml.appendLine('content');
    ml.appendLine('---');
    expect(ml.getContent()).toBe('content');
  });

  it('已在多行模式中时 isMultilineStart 返回 false', () => {
    const ml = new MultilineInput();
    ml.start('"""');
    expect(ml.isMultilineStart('"""')).toBe(false); // 已在多行模式中
  });
});
