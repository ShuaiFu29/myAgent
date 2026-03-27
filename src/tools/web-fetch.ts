/**
 * web_fetch 工具
 *
 * 从指定 URL 抓取网页内容，返回纯文本（去除 HTML 标签）。
 * 支持超时控制和内容截断，防止返回过大的内容。
 */

import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';

/** 默认超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 15_000;
/** 最大内容长度（字符） */
const MAX_CONTENT_LENGTH = 50_000;
/** 缓存 TTL（毫秒）：5 分钟 */
const CACHE_TTL_MS = 5 * 60 * 1000;

/** 缓存条目 */
interface CacheEntry {
  content: string;
  metadata: Record<string, unknown>;
  timestamp: number;
}

/** 全局 URL 内容缓存（进程级别，重启后清空） */
const urlCache = new Map<string, CacheEntry>();

/** 清空缓存（仅用于测试） */
export function clearUrlCache(): void {
  urlCache.clear();
}

/**
 * 从缓存中获取内容，过期则返回 null
 */
function getCached(url: string): CacheEntry | null {
  const entry = urlCache.get(url);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    urlCache.delete(url);
    return null;
  }
  return entry;
}

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    url: {
      type: 'string',
      description: '要获取的网页 URL（必须以 http:// 或 https:// 开头）',
    },
    timeout: {
      type: 'number',
      description: '超时时间（毫秒），默认 15000',
      minimum: 1000,
      maximum: 60000,
    },
    maxLength: {
      type: 'number',
      description: '最大返回内容长度（字符），默认 50000',
      minimum: 1000,
      maximum: 200000,
    },
  },
  required: ['url'],
};

/**
 * 简易 HTML 转文本
 * 去除标签、处理常见实体、合并空白行
 */
export function htmlToText(html: string): string {
  let text = html;

  // 移除 script / style 标签及其内容
  text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

  // 块级标签转换行
  text = text.replace(/<\/(p|div|h[1-6]|li|tr|br\s*\/?)>/gi, '\n');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(th|td)>/gi, '\t');

  // 移除所有剩余标签
  text = text.replace(/<[^>]+>/g, '');

  // 常见 HTML 实体
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&nbsp;': ' ',
    '&mdash;': '—',
    '&ndash;': '–',
    '&hellip;': '…',
    '&copy;': '©',
    '&reg;': '®',
  };
  for (const [entity, char] of Object.entries(entities)) {
    text = text.replaceAll(entity, char);
  }

  // 解码数字实体 &#NNN; 和 &#xHHH;
  text = text.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
  text = text.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

  // 合并多余空行（保留最多 2 个连续换行）
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');

  // 去除每行首尾空白
  text = text
    .split('\n')
    .map((line) => line.trim())
    .join('\n');

  return text.trim();
}

/**
 * 创建 web_fetch 工具
 */
export function createWebFetchTool(): Tool {
  return {
    name: 'web_fetch',
    description:
      '从指定 URL 获取网页内容。返回去除 HTML 标签后的纯文本内容。可用于查阅文档、获取 API 参考等。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const url = params.url as string;
      const timeout = (params.timeout as number) ?? DEFAULT_TIMEOUT_MS;
      const maxLength = (params.maxLength as number) ?? MAX_CONTENT_LENGTH;

      // 验证 URL 格式
      if (!url || typeof url !== 'string') {
        return { success: false, content: '错误: url 参数是必需的' };
      }

      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        return { success: false, content: '错误: URL 必须以 http:// 或 https:// 开头' };
      }

      try {
        new URL(url);
      } catch {
        return { success: false, content: `错误: 无效的 URL 格式: ${url}` };
      }

      // 缓存命中检查（只对 GET 请求 / 默认参数做缓存）
      const cacheKey = `${url}__${maxLength}`;
      const cached = getCached(cacheKey);
      if (cached) {
        return {
          success: true,
          content: cached.content,
          metadata: { ...cached.metadata, fromCache: true },
        };
      }

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeout);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'MyClaudeCode/0.1 (AI Coding Assistant)',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          },
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          return {
            success: false,
            content: `HTTP 错误: ${response.status} ${response.statusText}`,
          };
        }

        const contentType = response.headers.get('content-type') ?? '';
        const rawText = await response.text();

        // 根据内容类型决定是否需要 HTML 转换
        let text: string;
        if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
          text = htmlToText(rawText);
        } else {
          // 纯文本 / JSON / XML 等直接返回
          text = rawText;
        }

        // 截断过长内容
        let truncated = false;
        if (text.length > maxLength) {
          text = text.substring(0, maxLength);
          truncated = true;
        }

        const meta: Record<string, unknown> = {
          url,
          statusCode: response.status,
          contentType,
          originalLength: rawText.length,
          textLength: text.length,
        };

        if (truncated) {
          meta.truncated = true;
          text += `\n\n[内容已截断，总长度 ${rawText.length} 字符，仅显示前 ${maxLength} 字符]`;
        }

        // 写入缓存
        urlCache.set(cacheKey, { content: text, metadata: meta, timestamp: Date.now() });

        return { success: true, content: text, metadata: meta };
      } catch (error) {
        const err = error as Error;
        if (err.name === 'AbortError') {
          return { success: false, content: `请求超时 (${timeout}ms): ${url}` };
        }
        return { success: false, content: `请求失败: ${err.message}` };
      }
    },
  };
}
