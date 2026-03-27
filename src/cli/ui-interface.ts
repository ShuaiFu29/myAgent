/**
 * UI 抽象接口
 *
 * 定义 REPL UI 的通用接口，支持多种实现（readline、Ink 等）。
 * 这个接口使得未来可以轻松切换到 Ink 或其他 UI 框架。
 */

/** UI 事件类型 */
export type UIEventType = 'input' | 'interrupt' | 'exit';

/** UI 事件 */
export interface UIEvent {
  type: UIEventType;
  data?: unknown;
}

/** UI 输出选项 */
export interface UIOutputOptions {
  /** 是否为错误输出 */
  isError?: boolean;
  /** 是否为 Markdown 格式 */
  isMarkdown?: boolean;
  /** 是否为流式输出（不换行） */
  isStream?: boolean;
}

/** UI 加载状态 */
export interface UILoadingState {
  /** 是否显示加载动画 */
  isLoading: boolean;
  /** 加载消息 */
  message?: string;
}

/** UI 权限确认选项 */
export interface UIPermissionOptions {
  /** 工具名称 */
  toolName: string;
  /** 工具参数（用于显示） */
  params?: Record<string, unknown>;
  /** 权限级别 */
  level?: 'moderate' | 'dangerous';
}

/** UI 权限确认结果 */
export interface UIPermissionResult {
  /** 是否批准 */
  approved: boolean;
  /** 是否记住选择 */
  remember?: boolean;
}

/**
 * UI 抽象接口
 *
 * 所有 UI 实现（readline、Ink 等）都应实现此接口。
 */
export interface UIInterface {
  /**
   * 初始化 UI
   */
  initialize(): Promise<void>;

  /**
   * 清理资源
   */
  cleanup(): Promise<void>;

  /**
   * 显示欢迎信息
   */
  showWelcome(message: string): void;

  /**
   * 显示提示符并等待用户输入
   * @returns 用户输入的文本
   */
  prompt(promptText?: string): Promise<string>;

  /**
   * 输出文本
   */
  output(text: string, options?: UIOutputOptions): void;

  /**
   * 输出流式文本（不换行）
   */
  streamOutput(text: string): void;

  /**
   * 结束流式输出（换行）
   */
  endStream(): void;

  /**
   * 显示加载状态
   */
  setLoading(state: UILoadingState): void;

  /**
   * 显示错误信息
   */
  showError(message: string): void;

  /**
   * 显示成功信息
   */
  showSuccess(message: string): void;

  /**
   * 显示警告信息
   */
  showWarning(message: string): void;

  /**
   * 显示信息
   */
  showInfo(message: string): void;

  /**
   * 请求权限确认
   */
  requestPermission(options: UIPermissionOptions): Promise<UIPermissionResult>;

  /**
   * 显示帮助信息
   */
  showHelp(content: string): void;

  /**
   * 清空屏幕
   */
  clear(): void;

  /**
   * 显示进度条
   */
  showProgress(current: number, total: number, label?: string): void;

  /**
   * 隐藏进度条
   */
  hideProgress(): void;

  /**
   * 监听 UI 事件
   */
  on(event: UIEventType, handler: (data?: unknown) => void): void;

  /**
   * 取消监听 UI 事件
   */
  off(event: UIEventType, handler: (data?: unknown) => void): void;

  /**
   * 获取当前终端宽度
   */
  getTerminalWidth(): number;

  /**
   * 获取当前终端高度
   */
  getTerminalHeight(): number;
}

/**
 * UI 工厂函数
 * 用于创建不同的 UI 实现
 */
export type UIFactory = () => UIInterface;

/** 注册的 UI 实现 */
const registeredUIs: Map<string, UIFactory> = new Map();

/**
 * 注册 UI 实现
 */
export function registerUI(name: string, factory: UIFactory): void {
  registeredUIs.set(name, factory);
}

/**
 * 获取 UI 实现
 */
export function getUI(name: string): UIInterface | null {
  const factory = registeredUIs.get(name);
  return factory ? factory() : null;
}

/**
 * 获取所有已注册的 UI 实现
 */
export function listAvailableUIs(): string[] {
  return Array.from(registeredUIs.keys());
}

// 自动注册默认 UI 实现
import { ReadlineUI } from './readline-ui.js';
registerUI('readline', () => new ReadlineUI());
