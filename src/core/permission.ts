/**
 * 权限检查器
 *
 * 根据工具的权限级别决定是否需要用户确认。
 */

import { PermissionLevel } from './types.js';

/** 用户确认回调函数类型 */
export type ConfirmCallback = (
  toolName: string,
  params: Record<string, unknown>,
) => Promise<boolean>;

/** 默认确认回调：始终拒绝（安全默认值） */
const defaultConfirmCallback: ConfirmCallback = async () => false;

export class PermissionChecker {
  private autoApprove: boolean;
  private confirmCallback: ConfirmCallback;
  private trustedTools: Set<string> = new Set();
  private sessionTrustedTools: Set<string> = new Set();

  constructor(autoApprove = false) {
    this.autoApprove = autoApprove;
    this.confirmCallback = defaultConfirmCallback;
  }

  /** 设置是否自动批准中等风险操作 */
  setAutoApprove(value: boolean): void {
    this.autoApprove = value;
  }

  /** 获取当前自动批准状态 */
  getAutoApprove(): boolean {
    return this.autoApprove;
  }

  /** 注入用户确认回调（由 CLI 层提供） */
  setConfirmCallback(callback: ConfirmCallback): void {
    this.confirmCallback = callback;
  }

  /** 在本次会话中信任某个工具（不再询问） */
  trustToolInSession(toolName: string): void {
    this.sessionTrustedTools.add(toolName);
  }

  /** 检查工具是否在本次会话中被信任 */
  isToolTrustedInSession(toolName: string): boolean {
    return this.sessionTrustedTools.has(toolName);
  }

  /** 清除会话信任 */
  clearSessionTrust(): void {
    this.sessionTrustedTools.clear();
  }

  /**
   * 检查是否允许执行该工具
   *
   * @returns true = 允许执行，false = 被拒绝
   */
  async check(
    toolName: string,
    permissionLevel: PermissionLevel,
    params: Record<string, unknown>,
  ): Promise<boolean> {
    // 如果在本次会话中被信任，直接放行
    if (this.sessionTrustedTools.has(toolName)) {
      return true;
    }

    switch (permissionLevel) {
      case PermissionLevel.SAFE:
        // 安全操作直接放行
        return true;

      case PermissionLevel.MODERATE:
        // 中等风险：autoApprove 开启时直接放行，否则需要确认
        if (this.autoApprove) return true;
        return this.confirmCallback(toolName, params);

      case PermissionLevel.DANGEROUS:
        // 危险操作：始终需要确认（autoApprove 不影响）
        return this.confirmCallback(toolName, params);

      default:
        return false;
    }
  }
}
