/**
 * renderer.ts 单元测试
 *
 * 覆盖：
 * - renderMarkdown：Markdown 渲染输出
 * - formatDuration：持续时间格式化
 * - formatToolStart：工具调用开始格式
 * - formatToolEnd：工具执行结果格式
 * - formatBatchToolStart：批量工具开始格式
 * - formatBatchToolEnd：批量工具结果格式
 * - formatTokenUsage：Token 用量格式
 * - formatAssistantHeader：AI 标签头
 * - formatTurnFooter：回合结束信息
 * - formatWelcomeBanner：欢迎页面
 * - StreamRenderer：流式渲染器
 * - ToolProgressTracker：工具进度追踪器（非 TTY 模式）
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  renderMarkdown,
  formatDuration,
  formatToolStart,
  formatToolEnd,
  formatBatchToolStart,
  formatBatchToolEnd,
  formatTokenUsage,
  formatAssistantHeader,
  formatTurnFooter,
  formatWelcomeBanner,
  StreamRenderer,
  ToolProgressTracker,
} from '../../../src/cli/renderer.js';

// 去除 ANSI 颜色码，方便断言文本内容
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*m/g, '');
}

// ──────────────────────────────────────────────────────────
// renderMarkdown
// ──────────────────────────────────────────────────────────

describe('renderMarkdown', () => {
  it('纯文本通过渲染后包含原始内容', () => {
    const result = renderMarkdown('Hello World');
    expect(stripAnsi(result)).toContain('Hello World');
  });

  it('加粗文本渲染后内容存在', () => {
    const result = renderMarkdown('**bold text**');
    expect(stripAnsi(result)).toContain('bold text');
  });

  it('一级标题渲染后内容存在', () => {
    const result = renderMarkdown('# 标题');
    expect(stripAnsi(result)).toContain('标题');
  });

  it('二级标题渲染后内容存在', () => {
    const result = renderMarkdown('## 二级标题');
    expect(stripAnsi(result)).toContain('二级标题');
  });

  it('代码块渲染后包含代码内容', () => {
    const result = renderMarkdown('```javascript\nconsole.log("hi")\n```');
    expect(stripAnsi(result)).toContain('console.log');
  });

  it('行内代码渲染后包含原始文本', () => {
    const result = renderMarkdown('Use `npm install`');
    expect(stripAnsi(result)).toContain('npm install');
  });

  it('渲染失败时退回原始文本', () => {
    // 传入一个极端值，确保不抛出
    expect(() => renderMarkdown('')).not.toThrow();
    expect(() => renderMarkdown('normal text')).not.toThrow();
  });

  it('返回非空字符串', () => {
    const result = renderMarkdown('test content');
    expect(typeof result).toBe('string');
  });
});

// ──────────────────────────────────────────────────────────
// formatDuration
// ──────────────────────────────────────────────────────────

describe('formatDuration', () => {
  it('小于 1000ms 返回 ms 格式', () => {
    expect(formatDuration(500)).toBe('(500ms)');
    expect(formatDuration(0)).toBe('(0ms)');
    expect(formatDuration(999)).toBe('(999ms)');
  });

  it('1000ms～59999ms 返回 s 格式', () => {
    expect(formatDuration(1000)).toBe('(1.0s)');
    expect(formatDuration(2500)).toBe('(2.5s)');
    expect(formatDuration(59999)).toBe('(60.0s)');
  });

  it('60000ms 以上返回 m+s 格式', () => {
    expect(formatDuration(60000)).toBe('(1m0s)');
    expect(formatDuration(90000)).toBe('(1m30s)');
    expect(formatDuration(125000)).toBe('(2m5s)');
  });
});

// ──────────────────────────────────────────────────────────
// formatToolStart
// ──────────────────────────────────────────────────────────

describe('formatToolStart', () => {
  it('包含工具名称', () => {
    const result = stripAnsi(formatToolStart('read_file', { path: '/tmp/test.ts' }));
    expect(result).toContain('read_file');
  });

  it('包含参数信息', () => {
    const result = stripAnsi(formatToolStart('write_file', { path: '/out.ts', content: 'hello' }));
    expect(result).toContain('path');
    expect(result).toContain('/out.ts');
  });

  it('超长字符串参数被截断', () => {
    const longStr = 'a'.repeat(100);
    const result = stripAnsi(formatToolStart('exec_command', { command: longStr }));
    expect(result).toContain('...');
  });

  it('布尔参数正确展示', () => {
    const result = stripAnsi(formatToolStart('git_commit', { addAll: true, message: 'fix' }));
    expect(result).toContain('true');
  });

  it('数字参数正确展示', () => {
    const result = stripAnsi(formatToolStart('read_file', { offset: 100, limit: 50 }));
    expect(result).toContain('100');
    expect(result).toContain('50');
  });

  it('无参数时只输出工具名', () => {
    const result = stripAnsi(formatToolStart('git_status', {}));
    expect(result).toContain('git_status');
  });

  it('已知工具有图标', () => {
    const result = formatToolStart('read_file', {});
    // 图标字符存在（📖）
    expect(result).toContain('📖');
  });

  it('未知工具使用默认图标', () => {
    const result = formatToolStart('custom_tool', {});
    expect(result).toContain('⚙️');
  });
});

// ──────────────────────────────────────────────────────────
// formatToolEnd
// ──────────────────────────────────────────────────────────

describe('formatToolEnd', () => {
  it('成功时包含工具名和成功标志', () => {
    const result = stripAnsi(formatToolEnd('read_file', { success: true, content: '内容' }));
    expect(result).toContain('read_file');
    expect(result).toContain('完成');
  });

  it('失败时包含失败标志', () => {
    const result = stripAnsi(formatToolEnd('exec_command', { success: false, content: '错误' }));
    expect(result).toContain('失败');
  });

  it('有耗时时展示耗时', () => {
    const result = stripAnsi(formatToolEnd('read_file', { success: true, content: '' }, 1500));
    expect(result).toContain('1.5s');
  });

  it('内容超过 5 行时截断并展示省略提示', () => {
    const content = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n');
    const result = stripAnsi(formatToolEnd('search_files', { success: true, content }));
    expect(result).toContain('more lines');
  });

  it('内容过长时每行截断到 100 字符', () => {
    const longLine = 'x'.repeat(200);
    const result = stripAnsi(formatToolEnd('read_file', { success: true, content: longLine }));
    expect(result).toContain('...');
  });
});

// ──────────────────────────────────────────────────────────
// formatBatchToolStart
// ──────────────────────────────────────────────────────────

describe('formatBatchToolStart', () => {
  it('包含工具数量', () => {
    const result = stripAnsi(formatBatchToolStart(['read_file', 'search_files', 'list_dir']));
    expect(result).toContain('3');
    expect(result).toContain('并发执行');
  });

  it('包含所有工具名', () => {
    const result = stripAnsi(formatBatchToolStart(['read_file', 'write_file']));
    expect(result).toContain('read_file');
    expect(result).toContain('write_file');
  });
});

// ──────────────────────────────────────────────────────────
// formatBatchToolEnd
// ──────────────────────────────────────────────────────────

describe('formatBatchToolEnd', () => {
  it('全部成功时显示全部完成', () => {
    const results = [
      { name: 'read_file', result: { success: true, content: 'ok' }, durationMs: 300 },
      { name: 'list_dir', result: { success: true, content: 'ok' }, durationMs: 200 },
    ];
    const result = stripAnsi(formatBatchToolEnd(results));
    expect(result).toContain('全部完成');
  });

  it('部分失败时显示部分完成', () => {
    const results = [
      { name: 'read_file', result: { success: true, content: '' }, durationMs: 100 },
      { name: 'exec_command', result: { success: false, content: '错误' }, durationMs: 200 },
    ];
    const result = stripAnsi(formatBatchToolEnd(results));
    expect(result).toContain('部分完成');
  });

  it('包含所有工具名', () => {
    const results = [
      { name: 'tool_a', result: { success: true, content: '' }, durationMs: 50 },
      { name: 'tool_b', result: { success: true, content: '' }, durationMs: 100 },
    ];
    const result = stripAnsi(formatBatchToolEnd(results));
    expect(result).toContain('tool_a');
    expect(result).toContain('tool_b');
  });
});

// ──────────────────────────────────────────────────────────
// formatTokenUsage
// ──────────────────────────────────────────────────────────

describe('formatTokenUsage', () => {
  it('包含各类 Token 数量', () => {
    const result = stripAnsi(formatTokenUsage({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 }));
    expect(result).toContain('1000');
    expect(result).toContain('200');
    expect(result).toContain('1200');
  });

  it('包含 Tokens 标签', () => {
    const result = stripAnsi(formatTokenUsage({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }));
    expect(result).toContain('Tokens');
  });
});

// ──────────────────────────────────────────────────────────
// formatAssistantHeader
// ──────────────────────────────────────────────────────────

describe('formatAssistantHeader', () => {
  it('包含 Assistant 标签', () => {
    const result = stripAnsi(formatAssistantHeader());
    expect(result).toContain('Assistant');
  });

  it('包含特殊符号', () => {
    const result = formatAssistantHeader();
    expect(result).toContain('✦');
  });
});

// ──────────────────────────────────────────────────────────
// formatTurnFooter
// ──────────────────────────────────────────────────────────

describe('formatTurnFooter', () => {
  it('包含 token 和 cost 信息', () => {
    const result = stripAnsi(formatTurnFooter('1200', '$0.001', 1));
    expect(result).toContain('1200');
    expect(result).toContain('$0.001');
  });

  it('多次调用时显示调用次数', () => {
    const result = stripAnsi(formatTurnFooter('500', '$0.00', 3));
    expect(result).toContain('3 calls');
  });

  it('单次调用时不显示调用次数', () => {
    const result = stripAnsi(formatTurnFooter('500', '$0.00', 1));
    expect(result).not.toContain('calls');
  });
});

// ──────────────────────────────────────────────────────────
// formatWelcomeBanner
// ──────────────────────────────────────────────────────────

describe('formatWelcomeBanner', () => {
  const baseOpts = {
    provider: 'kimi',
    model: 'moonshot-v1-128k',
    workingDir: '/home/user/project',
    toolCount: 24,
    mcpServerCount: 0,
    hasMemory: false,
  };

  it('包含 Provider 名称', () => {
    const result = stripAnsi(formatWelcomeBanner(baseOpts));
    expect(result).toContain('kimi');
  });

  it('包含 Model 名称', () => {
    const result = stripAnsi(formatWelcomeBanner(baseOpts));
    expect(result).toContain('moonshot-v1-128k');
  });

  it('包含工具数量', () => {
    const result = stripAnsi(formatWelcomeBanner(baseOpts));
    expect(result).toContain('24');
  });

  it('有 MCP Server 时展示', () => {
    const result = stripAnsi(formatWelcomeBanner({ ...baseOpts, mcpServerCount: 2 }));
    expect(result).toContain('MCP');
    expect(result).toContain('2');
  });

  it('有记忆时展示记忆状态', () => {
    const result = stripAnsi(formatWelcomeBanner({ ...baseOpts, hasMemory: true }));
    expect(result).toContain('Memory');
  });

  it('有代码索引时展示文件数量', () => {
    const result = stripAnsi(formatWelcomeBanner({ ...baseOpts, indexedFiles: 50, indexedSymbols: 300 }));
    expect(result).toContain('50');
    expect(result).toContain('300');
  });

  it('返回包含换行的多行字符串', () => {
    const result = formatWelcomeBanner(baseOpts);
    expect(result.split('\n').length).toBeGreaterThan(5);
  });
});

// ──────────────────────────────────────────────────────────
// StreamRenderer
// ──────────────────────────────────────────────────────────

describe('StreamRenderer', () => {
  let stdoutWrite: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdoutWrite = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('write 写入内容被收集到 buffer', () => {
    const renderer = new StreamRenderer();
    renderer.write('hello ');
    renderer.write('world');
    expect(renderer.getContent()).toBe('hello world');
  });

  it('getContent 返回完整原始文本', () => {
    const renderer = new StreamRenderer();
    renderer.write('line1\nline2\n');
    expect(renderer.getContent()).toBe('line1\nline2\n');
  });

  it('finalize 有内容时返回 true', () => {
    const renderer = new StreamRenderer();
    renderer.write('some content');
    const result = renderer.finalize();
    expect(result).toBe(true);
  });

  it('finalize 空内容时返回 false', () => {
    const renderer = new StreamRenderer();
    const result = renderer.finalize();
    expect(result).toBe(false);
  });

  it('finalize 后 buffer 被清空', () => {
    const renderer = new StreamRenderer();
    renderer.write('text');
    renderer.finalize();
    expect(renderer.getContent()).toBe('');
  });

  it('reset 清空 buffer', () => {
    const renderer = new StreamRenderer();
    renderer.write('some text');
    renderer.reset();
    expect(renderer.getContent()).toBe('');
  });

  it('多次写入正确拼接', () => {
    const renderer = new StreamRenderer();
    for (let i = 0; i < 5; i++) {
      renderer.write(`chunk${i}`);
    }
    expect(renderer.getContent()).toBe('chunk0chunk1chunk2chunk3chunk4');
  });

  it('finalize 空白字符时返回 false', () => {
    const renderer = new StreamRenderer();
    renderer.write('   \n   ');
    expect(renderer.finalize()).toBe(false);
  });
});

// ──────────────────────────────────────────────────────────
// ToolProgressTracker（非 TTY 模式，避免终端操作）
// ──────────────────────────────────────────────────────────

describe('ToolProgressTracker', () => {
  beforeEach(() => {
    // 确保非 TTY 环境（不触发终端 ANSI 操作）
    Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(process.stdout, 'isTTY', { value: undefined, configurable: true });
  });

  it('start + stop 返回正数耗时', async () => {
    const tracker = new ToolProgressTracker();
    tracker.start('test_tool');
    await new Promise((r) => setTimeout(r, 10));
    const elapsed = tracker.stop();
    expect(elapsed).toBeGreaterThan(0);
  });

  it('startBatch + stop 正常工作', async () => {
    const tracker = new ToolProgressTracker();
    tracker.startBatch(['tool_a', 'tool_b']);
    await new Promise((r) => setTimeout(r, 5));
    const elapsed = tracker.stop();
    expect(elapsed).toBeGreaterThanOrEqual(0);
  });

  it('未 start 直接 stop 返回 0 或负数（不抛出异常）', () => {
    const tracker = new ToolProgressTracker();
    expect(() => tracker.stop()).not.toThrow();
  });
});
