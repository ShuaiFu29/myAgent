/* eslint-disable no-console */
/**
 * 自动更新机制 (Auto-Updater)
 *
 * 通过 GitHub API 检查最新版本，支持：
 * 1. 启动时后台检查（不阻塞）
 * 2. /update 命令手动触发
 * 3. 版本比较（semver）
 * 4. 通过 git pull 或重新安装来更新
 *
 * 检查频率：每 24 小时最多检查一次（通过文件缓存记录上次检查时间）
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execSync } from 'node:child_process';
import { getLogger, type StructuredLogger } from './structured-logger.js';

// ── 常量 ──────────────────────────────────────────────────────

const UPDATE_CHECK_FILE = path.join(os.homedir(), '.my-agent', 'update-check.json');
/** 检查间隔：24 小时 */
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

// ── 类型 ──────────────────────────────────────────────────────

/** 更新检查缓存 */
interface UpdateCheckCache {
  lastCheckTime: number;
  latestVersion: string | null;
  currentVersion: string;
  /** 最新版本的发布说明（如果有） */
  releaseNotes?: string;
}

/** 更新检查结果 */
export interface UpdateCheckResult {
  /** 是否有新版本可用 */
  hasUpdate: boolean;
  /** 当前版本 */
  currentVersion: string;
  /** 最新版本（如有） */
  latestVersion?: string;
  /** 发布说明（如有） */
  releaseNotes?: string;
  /** 跳过检查的原因（缓存等） */
  skippedReason?: string;
}

/** 更新执行结果 */
export interface UpdateResult {
  success: boolean;
  method: 'git' | 'npm' | 'manual';
  message: string;
  fromVersion: string;
  toVersion?: string;
}

// ── 自动更新器 ─────────────────────────────────────────────────

export class AutoUpdater {
  private currentVersion: string;
  private repoUrl: string;
  private projectRoot: string;
  private logger: StructuredLogger;

  constructor(options?: {
    currentVersion?: string;
    repoUrl?: string;
    projectRoot?: string;
  }) {
    this.currentVersion = options?.currentVersion ?? this.readPackageVersion();
    this.repoUrl = options?.repoUrl ?? 'https://github.com/ShuaiFu29/myAgent';
    this.projectRoot = options?.projectRoot ?? this.findProjectRoot();
    this.logger = getLogger('AutoUpdater');
  }

  /**
   * 检查是否有更新可用
   * @param force - 强制检查，忽略缓存
   */
  async checkForUpdate(force = false): Promise<UpdateCheckResult> {
    // 1. 检查缓存
    if (!force) {
      const cached = this.readCache();
      if (cached && Date.now() - cached.lastCheckTime < CHECK_INTERVAL_MS) {
        if (cached.latestVersion && this.isNewer(cached.latestVersion, this.currentVersion)) {
          return {
            hasUpdate: true,
            currentVersion: this.currentVersion,
            latestVersion: cached.latestVersion,
            releaseNotes: cached.releaseNotes,
          };
        }
        return {
          hasUpdate: false,
          currentVersion: this.currentVersion,
          skippedReason: '距上次检查不足 24 小时',
        };
      }
    }

    // 2. 通过 GitHub API 检查最新版本
    try {
      const latestVersion = await this.fetchLatestVersion();
      let releaseNotes: string | undefined;

      if (latestVersion) {
        try {
          releaseNotes = await this.fetchReleaseNotes(latestVersion);
        } catch {
          // 获取发布说明失败不阻塞
        }
      }

      // 3. 更新缓存
      this.writeCache({
        lastCheckTime: Date.now(),
        latestVersion,
        currentVersion: this.currentVersion,
        releaseNotes,
      });

      if (latestVersion && this.isNewer(latestVersion, this.currentVersion)) {
        return {
          hasUpdate: true,
          currentVersion: this.currentVersion,
          latestVersion,
          releaseNotes,
        };
      }

      return {
        hasUpdate: false,
        currentVersion: this.currentVersion,
      };
    } catch (error) {
      this.logger.warn(`更新检查失败: ${(error as Error).message}`);
      return {
        hasUpdate: false,
        currentVersion: this.currentVersion,
        skippedReason: `检查失败: ${(error as Error).message}`,
      };
    }
  }

  /**
   * 执行更新
   */
  async performUpdate(): Promise<UpdateResult> {
    // 1. 优先尝试 git pull（如果是 git clone 安装）
    if (this.isGitRepo()) {
      return this.updateViaGit();
    }

    // 2. 尝试 npm/pnpm 全局更新
    return this.updateViaNpm();
  }

  /**
   * 获取当前版本号
   */
  getVersion(): string {
    return this.currentVersion;
  }

  /**
   * 生成更新提示消息
   */
  formatUpdateNotice(result: UpdateCheckResult): string | null {
    if (!result.hasUpdate || !result.latestVersion) return null;

    const lines = [
      `  ╭──────────────────────────────────────────╮`,
      `  │  🆕 新版本可用: v${result.latestVersion} (当前: v${result.currentVersion})  │`,
      `  │                                          │`,
      `  │  运行 /update 更新到最新版本              │`,
      `  ╰──────────────────────────────────────────╯`,
    ];

    if (result.releaseNotes) {
      lines.push('');
      lines.push(`  📝 更新内容: ${result.releaseNotes.slice(0, 100)}${result.releaseNotes.length > 100 ? '...' : ''}`);
    }

    return lines.join('\n');
  }

  // ── 内部方法 ─────────────────────────────────────────────────────

  /** 从 GitHub API 获取最新版本 */
  private async fetchLatestVersion(): Promise<string | null> {
    const apiUrl = this.repoUrl
      .replace('github.com', 'api.github.com/repos')
      + '/releases/latest';

    try {
      const response = await fetch(apiUrl, {
        headers: {
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'my-agent-updater',
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (response.status === 404) {
        // 没有发布过 release, 尝试从 tags 获取
        return this.fetchLatestTag();
      }

      if (!response.ok) {
        throw new Error(`GitHub API 返回 ${response.status}`);
      }

      const data = await response.json() as { tag_name?: string };
      return data.tag_name?.replace(/^v/, '') ?? null;
    } catch (error) {
      // 网络失败时尝试通过 git ls-remote 获取
      return this.fetchLatestTag();
    }
  }

  /** 从 GitHub tags 获取最新版本 */
  private async fetchLatestTag(): Promise<string | null> {
    const apiUrl = this.repoUrl
      .replace('github.com', 'api.github.com/repos')
      + '/tags?per_page=1';

    try {
      const response = await fetch(apiUrl, {
        headers: {
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'my-agent-updater',
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) return null;

      const tags = await response.json() as Array<{ name: string }>;
      if (tags.length === 0) return null;

      return tags[0].name.replace(/^v/, '');
    } catch {
      return null;
    }
  }

  /** 获取指定版本的 Release Notes */
  private async fetchReleaseNotes(version: string): Promise<string | undefined> {
    const apiUrl = this.repoUrl
      .replace('github.com', 'api.github.com/repos')
      + `/releases/tags/v${version}`;

    try {
      const response = await fetch(apiUrl, {
        headers: {
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'my-agent-updater',
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) return undefined;

      const data = await response.json() as { body?: string };
      return data.body ?? undefined;
    } catch {
      return undefined;
    }
  }

  /** 通过 git pull 更新 */
  private updateViaGit(): UpdateResult {
    try {
      // 先检查是否有未提交的更改
      const status = execSync('git status --porcelain', {
        cwd: this.projectRoot,
        encoding: 'utf-8',
      }).trim();

      if (status) {
        return {
          success: false,
          method: 'git',
          message: '工作目录有未提交的更改，请先提交或 stash 后再更新。\n' +
                   '运行 git stash && git pull && git stash pop 手动更新。',
          fromVersion: this.currentVersion,
        };
      }

      // 执行 git pull
      const pullResult = execSync('git pull origin main', {
        cwd: this.projectRoot,
        encoding: 'utf-8',
        timeout: 60_000,
      });

      // 重新安装依赖并构建
      const packageManager = this.detectPackageManager();
      execSync(`${packageManager} install`, {
        cwd: this.projectRoot,
        encoding: 'utf-8',
        timeout: 120_000,
      });

      execSync(`${packageManager} run build`, {
        cwd: this.projectRoot,
        encoding: 'utf-8',
        timeout: 60_000,
      });

      // 读取更新后的版本
      const newVersion = this.readPackageVersion();

      return {
        success: true,
        method: 'git',
        message: pullResult.includes('Already up to date')
          ? '已经是最新版本。'
          : `更新成功！${this.currentVersion} → ${newVersion}\n请重启 my-agent 以使用新版本。`,
        fromVersion: this.currentVersion,
        toVersion: newVersion,
      };
    } catch (error) {
      return {
        success: false,
        method: 'git',
        message: `Git 更新失败: ${(error as Error).message}`,
        fromVersion: this.currentVersion,
      };
    }
  }

  /** 通过 npm 全局更新 */
  private updateViaNpm(): UpdateResult {
    try {
      const packageManager = this.detectPackageManager();
      execSync(`${packageManager} install -g my-agent`, {
        encoding: 'utf-8',
        timeout: 120_000,
      });

      return {
        success: true,
        method: 'npm',
        message: '全局更新完成，请重启 my-agent。',
        fromVersion: this.currentVersion,
      };
    } catch (error) {
      return {
        success: false,
        method: 'manual',
        message:
          `自动更新失败: ${(error as Error).message}\n\n` +
          `手动更新方式：\n` +
          `  1. cd ${this.projectRoot}\n` +
          `  2. git pull origin main\n` +
          `  3. pnpm install && pnpm build\n` +
          `  4. 重启 my-agent`,
        fromVersion: this.currentVersion,
      };
    }
  }

  /** 比较版本号 (semver) */
  private isNewer(latest: string, current: string): boolean {
    const parse = (v: string) => {
      const parts = v.replace(/^v/, '').split('.').map(Number);
      return { major: parts[0] || 0, minor: parts[1] || 0, patch: parts[2] || 0 };
    };

    const l = parse(latest);
    const c = parse(current);

    if (l.major !== c.major) return l.major > c.major;
    if (l.minor !== c.minor) return l.minor > c.minor;
    return l.patch > c.patch;
  }

  /** 读取 package.json 中的版本号 */
  private readPackageVersion(): string {
    try {
      const root = this.findProjectRoot();
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
      return pkg.version ?? '0.0.0';
    } catch {
      return '0.0.0';
    }
  }

  /** 查找项目根目录 */
  private findProjectRoot(): string {
    // 从 __dirname 或 import.meta 向上查找 package.json
    let dir = path.dirname(new URL(import.meta.url).pathname);
    for (let i = 0; i < 5; i++) {
      if (fs.existsSync(path.join(dir, 'package.json'))) {
        return dir;
      }
      dir = path.dirname(dir);
    }
    return process.cwd();
  }

  /** 检测是否为 git 仓库 */
  private isGitRepo(): boolean {
    try {
      execSync('git rev-parse --git-dir', {
        cwd: this.projectRoot,
        encoding: 'utf-8',
        stdio: 'pipe',
      });
      return true;
    } catch {
      return false;
    }
  }

  /** 检测包管理器 */
  private detectPackageManager(): string {
    if (fs.existsSync(path.join(this.projectRoot, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(this.projectRoot, 'yarn.lock'))) return 'yarn';
    return 'npm';
  }

  /** 读取更新检查缓存 */
  private readCache(): UpdateCheckCache | null {
    try {
      if (fs.existsSync(UPDATE_CHECK_FILE)) {
        const content = fs.readFileSync(UPDATE_CHECK_FILE, 'utf-8');
        return JSON.parse(content) as UpdateCheckCache;
      }
    } catch {
      // 缓存损坏，忽略
    }
    return null;
  }

  /** 写入更新检查缓存 */
  private writeCache(cache: UpdateCheckCache): void {
    try {
      const dir = path.dirname(UPDATE_CHECK_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(UPDATE_CHECK_FILE, JSON.stringify(cache, null, 2), 'utf-8');
    } catch {
      // 写入失败不阻塞
    }
  }
}
