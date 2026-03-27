/**
 * web_fetch 工具单元测试
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createWebFetchTool, htmlToText, clearUrlCache } from '../../../src/tools/web-fetch.js';
import { PermissionLevel } from '../../../src/core/types.js';

describe('web_fetch', () => {
  const tool = createWebFetchTool();

  // 保存原始 fetch
  const originalFetch = global.fetch;

  beforeEach(() => {
    // 每个测试前清空缓存，防止缓存干扰测试结果
    clearUrlCache();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('工具元信息', () => {
    it('应有正确的名称和权限级别', () => {
      expect(tool.name).toBe('web_fetch');
      expect(tool.permissionLevel).toBe(PermissionLevel.MODERATE);
    });

    it('参数中 url 为必需', () => {
      expect(tool.parameters.required).toContain('url');
    });
  });

  describe('URL 验证', () => {
    it('url 为空时返回错误', async () => {
      const result = await tool.execute({});
      expect(result.success).toBe(false);
      expect(result.content).toContain('url 参数是必需的');
    });

    it('url 不是字符串时返回错误', async () => {
      const result = await tool.execute({ url: 123 });
      expect(result.success).toBe(false);
      expect(result.content).toContain('url 参数是必需的');
    });

    it('url 不以 http:// 或 https:// 开头时返回错误', async () => {
      const result = await tool.execute({ url: 'ftp://example.com' });
      expect(result.success).toBe(false);
      expect(result.content).toContain('http:// 或 https://');
    });

    it('无效 URL 格式返回错误', async () => {
      const result = await tool.execute({ url: 'http://' });
      expect(result.success).toBe(false);
      expect(result.content).toContain('无效的 URL 格式');
    });
  });

  describe('成功请求', () => {
    it('应正确获取纯文本内容', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'text/plain' }),
        text: async () => 'Hello, World!',
      });

      const result = await tool.execute({ url: 'https://example.com/text' });
      expect(result.success).toBe(true);
      expect(result.content).toBe('Hello, World!');
      expect(result.metadata?.statusCode).toBe(200);
    });

    it('应将 HTML 内容转为纯文本', async () => {
      const html = '<html><body><h1>Title</h1><p>Hello</p></body></html>';
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
        text: async () => html,
      });

      const result = await tool.execute({ url: 'https://example.com' });
      expect(result.success).toBe(true);
      expect(result.content).toContain('Title');
      expect(result.content).toContain('Hello');
      expect(result.content).not.toContain('<h1>');
    });

    it('应截断过长内容', async () => {
      const longText = 'a'.repeat(100);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'text/plain' }),
        text: async () => longText,
      });

      const result = await tool.execute({ url: 'https://example.com', maxLength: 50 });
      expect(result.success).toBe(true);
      expect(result.content).toContain('内容已截断');
      expect(result.metadata?.truncated).toBe(true);
    });

    it('JSON 内容应直接返回', async () => {
      const json = '{"key": "value"}';
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => json,
      });

      const result = await tool.execute({ url: 'https://api.example.com/data' });
      expect(result.success).toBe(true);
      expect(result.content).toBe(json);
    });
  });

  describe('错误处理', () => {
    it('HTTP 错误应返回失败', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        headers: new Headers(),
      });

      const result = await tool.execute({ url: 'https://example.com/404' });
      expect(result.success).toBe(false);
      expect(result.content).toContain('404');
    });

    it('网络错误应返回失败', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('network error'));

      const result = await tool.execute({ url: 'https://example.com' });
      expect(result.success).toBe(false);
      expect(result.content).toContain('network error');
    });

    it('超时应返回失败', async () => {
      const abortError = new Error('The operation was aborted');
      abortError.name = 'AbortError';
      global.fetch = vi.fn().mockRejectedValue(abortError);

      const result = await tool.execute({ url: 'https://example.com', timeout: 1000 });
      expect(result.success).toBe(false);
      expect(result.content).toContain('超时');
    });
  });

  describe('htmlToText', () => {
    it('应移除 HTML 标签', () => {
      expect(htmlToText('<p>Hello</p>')).toBe('Hello');
    });

    it('应移除 script 标签及内容', () => {
      const html = '<script>alert("xss")</script>Hello';
      expect(htmlToText(html)).toBe('Hello');
    });

    it('应移除 style 标签及内容', () => {
      const html = '<style>.red{color:red}</style>Hello';
      expect(htmlToText(html)).toBe('Hello');
    });

    it('应将 br 转为换行', () => {
      expect(htmlToText('Line1<br>Line2<br/>Line3')).toContain('Line1');
      expect(htmlToText('Line1<br>Line2<br/>Line3')).toContain('Line2');
    });

    it('应解码 HTML 实体', () => {
      expect(htmlToText('&amp; &lt; &gt; &quot;')).toBe('& < > "');
    });

    it('应解码数字实体', () => {
      expect(htmlToText('&#65;&#66;')).toBe('AB');
    });

    it('应解码十六进制实体', () => {
      expect(htmlToText('&#x41;&#x42;')).toBe('AB');
    });

    it('应合并多余空行', () => {
      const html = '<p>A</p>\n\n\n\n\n<p>B</p>';
      const text = htmlToText(html);
      // 最多 2 个连续换行
      expect(text).not.toContain('\n\n\n');
    });

    it('空字符串应返回空', () => {
      expect(htmlToText('')).toBe('');
    });
  });
});
