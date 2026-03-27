/**
 * Git 工具共享的辅助函数
 */

import { exec } from 'node:child_process';
import * as path from 'node:path';

/** Git 命令执行超时（毫秒） */
const GIT_TIMEOUT = 15_000;

/**
 * 执行 Git 命令
 *
 * @param command - git 子命令（不含 "git " 前缀）
 * @param cwd - 工作目录
 * @returns stdout 输出
 * @throws 命令执行失败时抛出错误
 */
export function execGit(command: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    exec(`git ${command}`, { cwd, timeout: GIT_TIMEOUT, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message));
      } else {
        resolve(stdout);
      }
    });
  });
}

/**
 * 检查目录是否在 Git 仓库中
 */
export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    await execGit('rev-parse --is-inside-work-tree', cwd);
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析工作目录
 */
export function resolveGitCwd(workingDir: string, cwd?: string): string {
  if (cwd) {
    return path.resolve(workingDir, cwd);
  }
  return workingDir;
}
