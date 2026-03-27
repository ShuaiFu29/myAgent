/**
 * 缺失类型声明的第三方模块
 */

declare module 'marked-terminal' {
  import type { MarkedExtension } from 'marked';

  export interface MarkedTerminalOptions {
    code?: (code: string, lang?: string) => string;
    codespan?: (text: string) => string;
    heading?: (text: string, level: number) => string;
    link?: (href: string, title: string, text: string) => string;
    strong?: (text: string) => string;
    em?: (text: string) => string;
    listitem?: (text: string) => string;
    hr?: () => string;
    blockquote?: (text: string) => string;
    [key: string]: unknown;
  }

  export function markedTerminal(options?: MarkedTerminalOptions): MarkedExtension;
}
