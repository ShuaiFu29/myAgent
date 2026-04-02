/**
 * 上下文引用解析器
 *
 * 支持在用户输入中使用 @file:path、@dir:path、@image:path 和 @symbol:name 语法，
 * 自动读取文件/目录/图片/代码符号内容并注入到消息中。
 *
 * 示例:
 *   @file:src/index.ts → 读取文件内容并展开为 <file path="src/index.ts">...</file>
 *   @dir:src/utils → 列出目录内容并展开为 <dir path="src/utils">...</dir>
 *   @image:screenshot.png → 读取图片并编码为 base64 data URL（用于 Vision API）
 *   @symbol:AgentLoop → 查找符号定义并展开为 <symbol name="AgentLoop">...</symbol>
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContentPart } from '../core/types.js';
import type { CodeIndexer, SymbolSearchResult } from '../core/code-indexer.js';

/** 引用类型 */
export type RefType = 'file' | 'dir' | 'image' | 'symbol';

/** 解析到的引用 */
export interface ContextRef {
  type: RefType;
  /** 原始匹配文本（如 @file:src/index.ts） */
  raw: string;
  /** 用户输入的路径或符号名 */
  path: string;
  /** 展开后的绝对路径（symbol 类型为空字符串） */
  resolvedPath: string;
}

/** 展开结果 */
export interface ExpandedRef extends ContextRef {
  /** 展开后的内容（文件/目录的文本内容，或符号的源码片段） */
  content: string;
  /** 是否成功 */
  success: boolean;
  /** 错误信息 */
  error?: string;
  /** 图片的 base64 data URL（仅 image 类型） */
  imageDataUrl?: string;
}

/**
 * 匹配 @file:、@dir:、@image: 和 @symbol: 引用的正则
 * - file/dir/image: 路径只允许 ASCII 可见字符，不含空格
 * - symbol: 符号名允许字母、数字、下划线、连字符、点号
 */
const REF_PATTERN = /@(file|dir|image|symbol):([\w./_\-\\~]+)/g;

/** 支持的图片 MIME 类型映射 */
const IMAGE_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
};

/** 图片最大尺寸（20MB） */
const MAX_IMAGE_SIZE = 20 * 1024 * 1024;

/** 符号展开时提取的上下文行数（符号行上下各 N 行） */
const SYMBOL_CONTEXT_LINES = 30;

/** 单个符号展开的最大字符数 */
const SYMBOL_MAX_CHARS = 5000;

export class ContextRefParser {
  private workingDir: string;
  /** 单个文件读取的最大字节数 */
  private maxFileSize: number;
  /** 目录遍历的最大文件数 */
  private maxDirEntries: number;
  /** 代码库索引器（用于 @symbol: 查找） */
  private codeIndexer: CodeIndexer | null;

  constructor(options: {
    workingDir: string;
    maxFileSize?: number;
    maxDirEntries?: number;
    codeIndexer?: CodeIndexer | null;
  }) {
    this.workingDir = options.workingDir;
    this.maxFileSize = options.maxFileSize ?? 100_000; // 100KB
    this.maxDirEntries = options.maxDirEntries ?? 50;
    this.codeIndexer = options.codeIndexer ?? null;
  }

  /** 设置代码索引器（支持延迟注入） */
  setCodeIndexer(indexer: CodeIndexer | null): void {
    this.codeIndexer = indexer;
  }

  /**
   * 解析输入中的所有引用
   * @returns 找到的引用列表
   */
  parse(input: string): ContextRef[] {
    const refs: ContextRef[] = [];
    let match: RegExpExecArray | null;

    // 每次调用前重置 lastIndex
    const pattern = new RegExp(REF_PATTERN.source, REF_PATTERN.flags);

    while ((match = pattern.exec(input)) !== null) {
      const type = match[1] as RefType;
      const refPath = match[2];
      const resolvedPath = type === 'symbol'
        ? '' // symbol 类型不需要文件路径解析
        : path.resolve(this.workingDir, refPath);

      refs.push({
        type,
        raw: match[0],
        path: refPath,
        resolvedPath,
      });
    }

    return refs;
  }

  /**
   * 检查输入是否包含引用
   */
  hasRefs(input: string): boolean {
    // 使用新实例避免全局正则 lastIndex 状态问题
    const pattern = new RegExp(REF_PATTERN.source, REF_PATTERN.flags);
    return pattern.test(input);
  }

  /**
   * 展开输入中所有的引用，将引用标记替换为实际内容
   * @returns 展开后的字符串
   */
  async expand(input: string): Promise<{ text: string; refs: ExpandedRef[] }> {
    const refs = this.parse(input);
    if (refs.length === 0) {
      return { text: input, refs: [] };
    }

    const expandedRefs: ExpandedRef[] = [];
    let result = input;

    // 从后向前替换，避免偏移量变化
    for (const ref of refs.reverse()) {
      const expanded = await this.expandRef(ref);
      expandedRefs.unshift(expanded);

      // 替换原文中的引用标记
      const replacement = expanded.success
        ? this.formatExpanded(expanded)
        : `[引用失败: ${ref.raw} - ${expanded.error}]`;

      result = result.replace(ref.raw, replacement);
    }

    return { text: result, refs: expandedRefs };
  }

  /** 展开单个引用 */
  private async expandRef(ref: ContextRef): Promise<ExpandedRef> {
    try {
      // symbol 类型不需要路径安全检查
      if (ref.type === 'symbol') {
        return await this.expandSymbol(ref);
      }

      // 安全检查：路径不能越界
      const relative = path.relative(this.workingDir, ref.resolvedPath);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return {
          ...ref,
          content: '',
          success: false,
          error: '路径越界（不允许引用工作目录之外的文件）',
        };
      }

      if (ref.type === 'file') {
        return await this.expandFile(ref);
      } else if (ref.type === 'image') {
        return await this.expandImage(ref);
      } else {
        return await this.expandDir(ref);
      }
    } catch (error) {
      return {
        ...ref,
        content: '',
        success: false,
        error: (error as Error).message,
      };
    }
  }

  /** 展开文件引用 */
  private async expandFile(ref: ContextRef): Promise<ExpandedRef> {
    if (!fs.existsSync(ref.resolvedPath)) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `文件不存在: ${ref.path}`,
      };
    }

    const stat = fs.statSync(ref.resolvedPath);
    if (!stat.isFile()) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `不是文件: ${ref.path}（也许你需要 @dir: ？）`,
      };
    }

    if (stat.size > this.maxFileSize) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `文件过大 (${Math.round(stat.size / 1024)}KB > ${Math.round(this.maxFileSize / 1024)}KB)`,
      };
    }

    const content = fs.readFileSync(ref.resolvedPath, 'utf-8');
    return { ...ref, content, success: true };
  }

  /** 展开目录引用 */
  private async expandDir(ref: ContextRef): Promise<ExpandedRef> {
    if (!fs.existsSync(ref.resolvedPath)) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `目录不存在: ${ref.path}`,
      };
    }

    const stat = fs.statSync(ref.resolvedPath);
    if (!stat.isDirectory()) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `不是目录: ${ref.path}（也许你需要 @file: ？）`,
      };
    }

    const entries = fs.readdirSync(ref.resolvedPath, { withFileTypes: true });
    const lines: string[] = [];
    let count = 0;

    for (const entry of entries) {
      if (count >= this.maxDirEntries) {
        lines.push(`... (还有 ${entries.length - count} 个条目未显示)`);
        break;
      }
      const suffix = entry.isDirectory() ? '/' : '';
      lines.push(`${entry.name}${suffix}`);
      count++;
    }

    const content = lines.join('\n');
    return { ...ref, content, success: true };
  }

  /** 展开图片引用 */
  private async expandImage(ref: ContextRef): Promise<ExpandedRef> {
    if (!fs.existsSync(ref.resolvedPath)) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `图片不存在: ${ref.path}`,
      };
    }

    const stat = fs.statSync(ref.resolvedPath);
    if (!stat.isFile()) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `不是文件: ${ref.path}`,
      };
    }

    if (stat.size > MAX_IMAGE_SIZE) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `图片过大 (${Math.round(stat.size / (1024 * 1024))}MB > ${Math.round(MAX_IMAGE_SIZE / (1024 * 1024))}MB)`,
      };
    }

    const ext = path.extname(ref.resolvedPath).toLowerCase();
    const mime = IMAGE_MIME_MAP[ext];
    if (!mime) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `不支持的图片格式: ${ext}（支持: ${Object.keys(IMAGE_MIME_MAP).join(', ')}）`,
      };
    }

    const imageBuffer = fs.readFileSync(ref.resolvedPath);
    const base64 = imageBuffer.toString('base64');
    const dataUrl = `data:${mime};base64,${base64}`;

    return {
      ...ref,
      content: `[图片: ${ref.path} (${Math.round(stat.size / 1024)}KB)]`,
      success: true,
      imageDataUrl: dataUrl,
    };
  }

  /**
   * 展开符号引用
   *
   * 从代码索引中查找符号定义，读取源文件并提取符号周围的上下文代码。
   * 如果找到多个匹配，展示得分最高的（精确匹配 > 前缀 > 子串）。
   */
  private async expandSymbol(ref: ContextRef): Promise<ExpandedRef> {
    if (!this.codeIndexer) {
      return {
        ...ref,
        content: '',
        success: false,
        error: '代码索引未就绪（请等待索引构建完成或运行 /index）',
      };
    }

    const symbolName = ref.path;
    const results: SymbolSearchResult[] = await this.codeIndexer.findSymbol(symbolName, {
      limit: 5,
    });

    if (results.length === 0) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `未找到符号: ${symbolName}`,
      };
    }

    // 构建符号上下文内容
    const contentParts: string[] = [];

    // 取最匹配的结果（最多展示 3 个）
    const topResults = results.slice(0, 3);

    for (const result of topResults) {
      const snippet = await this.extractSymbolContext(result);
      if (snippet) {
        contentParts.push(snippet);
      }
    }

    if (contentParts.length === 0) {
      return {
        ...ref,
        content: '',
        success: false,
        error: `找到符号 ${symbolName} 但无法读取源码`,
      };
    }

    const content = contentParts.join('\n\n---\n\n');

    return {
      ...ref,
      content,
      success: true,
    };
  }

  /**
   * 从源文件中提取符号定义周围的上下文代码
   */
  private async extractSymbolContext(result: SymbolSearchResult): Promise<string | null> {
    const filePath = path.resolve(this.workingDir, result.filePath);

    try {
      if (!fs.existsSync(filePath)) return null;

      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');
      const symbolLine = result.symbol.line; // 1-based

      // 计算上下文范围
      const startLine = Math.max(1, symbolLine - 3); // 符号前 3 行
      const endLine = Math.min(lines.length, symbolLine + SYMBOL_CONTEXT_LINES);

      // 尝试通过缩进检测符号体结束位置（花括号匹配）
      const actualEnd = this.findSymbolEnd(lines, symbolLine - 1, endLine - 1);

      // 提取代码片段
      const snippet = lines.slice(startLine - 1, actualEnd).join('\n');

      // 限制字符数
      const trimmedSnippet = snippet.length > SYMBOL_MAX_CHARS
        ? snippet.slice(0, SYMBOL_MAX_CHARS) + '\n// ... (已截断)'
        : snippet;

      // 推断语言
      const ext = path.extname(result.filePath).replace('.', '');
      const lang = this.extToLanguage(ext);

      // 格式化输出
      const header = `${result.symbol.kind} ${result.symbol.name}` +
        (result.symbol.signature ? ` — ${result.symbol.signature}` : '') +
        ` (${result.filePath}:${symbolLine})`;

      return `// ${header}\n\`\`\`${lang}\n${trimmedSnippet}\n\`\`\``;
    } catch {
      return null;
    }
  }

  /**
   * 尝试找到符号体的结束行（通过花括号/缩进匹配）
   */
  private findSymbolEnd(lines: string[], startIdx: number, maxEndIdx: number): number {
    let braceDepth = 0;
    let foundOpenBrace = false;

    for (let i = startIdx; i <= maxEndIdx && i < lines.length; i++) {
      const line = lines[i];
      for (const ch of line) {
        if (ch === '{') {
          braceDepth++;
          foundOpenBrace = true;
        } else if (ch === '}') {
          braceDepth--;
          if (foundOpenBrace && braceDepth === 0) {
            // 找到匹配的闭合花括号，返回下一行位置（包含此行）
            return i + 1;
          }
        }
      }
    }

    // 未找到匹配，返回默认范围
    return maxEndIdx + 1;
  }

  /** 文件扩展名 → 代码语言名（用于 fenced code block） */
  private extToLanguage(ext: string): string {
    const map: Record<string, string> = {
      ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'jsx',
      py: 'python', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin',
      rb: 'ruby', php: 'php', cs: 'csharp', swift: 'swift',
      vue: 'vue', svelte: 'svelte',
    };
    return map[ext] ?? ext;
  }

  /** 格式化展开后的内容为 XML 标签 */
  private formatExpanded(ref: ExpandedRef): string {
    if (ref.type === 'file') {
      return `\n<file path="${ref.path}">\n${ref.content}\n</file>\n`;
    } else if (ref.type === 'image') {
      // 图片在文本中以占位符表示，实际的 base64 数据通过 ContentPart 传递
      return `\n[图片: ${ref.path}]\n`;
    } else if (ref.type === 'symbol') {
      return `\n<symbol name="${ref.path}">\n${ref.content}\n</symbol>\n`;
    } else {
      return `\n<dir path="${ref.path}">\n${ref.content}\n</dir>\n`;
    }
  }

  /**
   * 从展开结果中提取多模态 ContentPart 列表
   *
   * 如果存在图片引用，将文本内容和图片组合为 ContentPart[]
   * 如果没有图片引用，返回 null（使用纯文本即可）
   */
  static buildContentParts(text: string, refs: ExpandedRef[]): ContentPart[] | null {
    const imageRefs = refs.filter((r) => r.type === 'image' && r.success && r.imageDataUrl);
    if (imageRefs.length === 0) return null;

    const parts: ContentPart[] = [];

    // 添加文本部分
    if (text.trim()) {
      parts.push({ type: 'text', text: text.trim() });
    }

    // 添加图片部分
    for (const ref of imageRefs) {
      parts.push({
        type: 'image_url',
        image_url: {
          url: ref.imageDataUrl!,
          detail: 'auto',
        },
      });
    }

    return parts;
  }
}
