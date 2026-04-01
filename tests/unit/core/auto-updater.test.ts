/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * auto-updater.ts 单元测试
 *
 * 覆盖：版本检查 / semver 比较 / 格式化提示 / 更新执行
 *
 * 策略：
 *   - 构造 AutoUpdater 时传入 currentVersion / repoUrl / projectRoot 避免对 fs 的依赖
 *   - mock 全局 fetch 来控制 GitHub API 返回
 *   - mock child_process.execSync 来控制 shell 命令输出
 *   - 不测试缓存读写（依赖硬编码路径），只测核心逻辑
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AutoUpdater, type UpdateCheckResult } from '../../../src/core/auto-updater.js';

// ── mock 全局 fetch ────────────────────────────────────────────

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// ── mock child_process ─────────────────────────────────────────

vi.mock('node:child_process', () => ({
  execSync: vi.fn(() => ''),
}));

// ── 工具 ───────────────────────────────────────────────────────

function makeJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    headers: new Headers(),
    redirected: false,
    statusText: status === 200 ? 'OK' : 'Not Found',
    type: 'basic' as ResponseType,
    url: '',
    clone: () => makeJsonResponse(body, status),
    body: null,
    bodyUsed: false,
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    blob: () => Promise.resolve(new Blob()),
    formData: () => Promise.resolve(new FormData()),
    text: () => Promise.resolve(JSON.stringify(body)),
    bytes: () => Promise.resolve(new Uint8Array()),
  } as Response;
}

function createUpdater(currentVersion = '1.0.0') {
  return new AutoUpdater({
    currentVersion,
    repoUrl: 'https://github.com/ShuaiFu29/myAgent',
    projectRoot: process.cwd(),
  });
}

// ── 测试 ───────────────────────────────────────────────────────

describe('AutoUpdater', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  // ── getVersion ────────────────────────────────────────────────

  describe('getVersion', () => {
    it('应返回构造时传入的版本号', () => {
      const updater = createUpdater('2.5.3');
      expect(updater.getVersion()).toBe('2.5.3');
    });

    it('默认版本号不应为空', () => {
      const updater = createUpdater();
      expect(updater.getVersion()).toBe('1.0.0');
    });
  });

  // ── formatUpdateNotice ────────────────────────────────────────

  describe('formatUpdateNotice', () => {
    it('有更新时应返回格式化的通知', () => {
      const updater = createUpdater('1.0.0');
      const result: UpdateCheckResult = {
        hasUpdate: true,
        currentVersion: '1.0.0',
        latestVersion: '2.0.0',
      };

      const notice = updater.formatUpdateNotice(result);

      expect(notice).toBeTruthy();
      expect(notice).toContain('2.0.0');
      expect(notice).toContain('1.0.0');
      expect(notice).toContain('/update');
    });

    it('有 releaseNotes 时应显示更新内容', () => {
      const updater = createUpdater('1.0.0');
      const result: UpdateCheckResult = {
        hasUpdate: true,
        currentVersion: '1.0.0',
        latestVersion: '2.0.0',
        releaseNotes: '修复了一些 bug，新增了功能 X。',
      };

      const notice = updater.formatUpdateNotice(result);

      expect(notice).toContain('修复了一些 bug');
      expect(notice).toContain('更新内容');
    });

    it('releaseNotes 超过 100 字符时应截断', () => {
      const updater = createUpdater('1.0.0');
      const longNotes = 'A'.repeat(200);
      const result: UpdateCheckResult = {
        hasUpdate: true,
        currentVersion: '1.0.0',
        latestVersion: '2.0.0',
        releaseNotes: longNotes,
      };

      const notice = updater.formatUpdateNotice(result);

      expect(notice).toContain('...');
    });

    it('无更新时应返回 null', () => {
      const updater = createUpdater('1.0.0');
      const result: UpdateCheckResult = {
        hasUpdate: false,
        currentVersion: '1.0.0',
      };

      expect(updater.formatUpdateNotice(result)).toBeNull();
    });

    it('hasUpdate=true 但无 latestVersion 时应返回 null', () => {
      const updater = createUpdater('1.0.0');
      const result: UpdateCheckResult = {
        hasUpdate: true,
        currentVersion: '1.0.0',
      };

      expect(updater.formatUpdateNotice(result)).toBeNull();
    });
  });

  // ── checkForUpdate (force=true 跳过缓存) ─────────────────────

  describe('checkForUpdate', () => {
    it('有新版本时应返回 hasUpdate: true', async () => {
      // releases/latest
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ tag_name: 'v2.0.0' }),
      );
      // fetchReleaseNotes
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ body: '修复若干 bug' }),
      );

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      expect(result.hasUpdate).toBe(true);
      expect(result.latestVersion).toBe('2.0.0');
      expect(result.currentVersion).toBe('1.0.0');
    });

    it('版本相同时应返回 hasUpdate: false', async () => {
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ tag_name: 'v1.0.0' }),
      );

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      expect(result.hasUpdate).toBe(false);
    });

    it('当前版本更高时应返回 hasUpdate: false', async () => {
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse({ tag_name: 'v0.9.0' }),
      );

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      expect(result.hasUpdate).toBe(false);
    });

    it('releases 返回 404 时应 fallback 到 tags', async () => {
      // releases/latest → 404
      mockFetch.mockResolvedValueOnce(makeJsonResponse({}, 404));
      // tags
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse([{ name: 'v3.0.0' }]),
      );
      // fetchReleaseNotes
      mockFetch.mockResolvedValueOnce(makeJsonResponse({}, 404));

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      expect(result.hasUpdate).toBe(true);
      expect(result.latestVersion).toBe('3.0.0');
    });

    it('GitHub API 网络错误时 fallback 到 tags', async () => {
      // releases/latest → 网络错误
      mockFetch.mockRejectedValueOnce(new Error('Network error'));
      // tags fallback
      mockFetch.mockResolvedValueOnce(
        makeJsonResponse([{ name: 'v2.0.0' }]),
      );
      // fetchReleaseNotes
      mockFetch.mockResolvedValueOnce(makeJsonResponse({}, 404));

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      expect(result.hasUpdate).toBe(true);
      expect(result.latestVersion).toBe('2.0.0');
    });

    it('所有 API 都不可达时应返回 graceful failure', async () => {
      // releases → 失败
      mockFetch.mockRejectedValueOnce(new Error('Network error'));
      // tags → 也失败
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      // latestVersion 为 null → isNewer(null, '1.0.0') 不会执行 → hasUpdate false
      expect(result.hasUpdate).toBe(false);
    });

    it('tags 为空数组时应返回 hasUpdate: false', async () => {
      mockFetch.mockResolvedValueOnce(makeJsonResponse({}, 404));
      mockFetch.mockResolvedValueOnce(makeJsonResponse([]));

      const updater = createUpdater('1.0.0');
      const result = await updater.checkForUpdate(true);

      expect(result.hasUpdate).toBe(false);
    });
  });

  // ── semver 比较（间接通过 checkForUpdate 验证 isNewer） ──────

  describe('semver 比较（间接）', () => {
    const cases: Array<[string, string, boolean]> = [
      ['2.0.0', '1.0.0', true],
      ['1.1.0', '1.0.0', true],
      ['1.0.1', '1.0.0', true],
      ['1.0.0', '1.0.0', false],
      ['0.9.0', '1.0.0', false],
      ['1.0.0', '2.0.0', false],
      ['10.0.0', '9.9.9', true],
      ['1.0.0', '1.0.1', false],
    ];

    for (const [latest, current, expected] of cases) {
      it(`v${latest} vs v${current} → hasUpdate: ${expected}`, async () => {
        mockFetch.mockResolvedValueOnce(
          makeJsonResponse({ tag_name: `v${latest}` }),
        );
        if (expected) {
          // fetchReleaseNotes 会被调用
          mockFetch.mockResolvedValueOnce(makeJsonResponse({}, 404));
        }

        const updater = createUpdater(current);
        const result = await updater.checkForUpdate(true);

        expect(result.hasUpdate).toBe(expected);
      });
    }
  });

  // ── performUpdate ─────────────────────────────────────────────

  describe('performUpdate', () => {
    it('在 git 仓库中应尝试 git 方式更新', async () => {
      const { execSync } = await import('node:child_process');
      const mockExec = vi.mocked(execSync);
      mockExec.mockReset();

      // isGitRepo: git rev-parse --git-dir → 成功
      mockExec.mockReturnValueOnce('.git' as any);
      // git status --porcelain → 干净
      mockExec.mockReturnValueOnce('' as any);
      // git pull origin main
      mockExec.mockReturnValueOnce('Already up to date.\n' as any);
      // package manager install
      mockExec.mockReturnValueOnce('' as any);
      // package manager build
      mockExec.mockReturnValueOnce('' as any);

      const updater = createUpdater('1.0.0');
      const result = await updater.performUpdate();

      expect(result.method).toBe('git');
      expect(result.fromVersion).toBe('1.0.0');
    });

    it('有未提交更改时应拒绝 git 更新', async () => {
      const { execSync } = await import('node:child_process');
      const mockExec = vi.mocked(execSync);
      mockExec.mockReset();

      // isGitRepo → 成功
      mockExec.mockReturnValueOnce('.git' as any);
      // git status --porcelain → 有更改
      mockExec.mockReturnValueOnce('M src/index.ts' as any);

      const updater = createUpdater('1.0.0');
      const result = await updater.performUpdate();

      expect(result.success).toBe(false);
      expect(result.method).toBe('git');
      expect(result.message).toContain('未提交');
    });

    it('非 git 仓库应尝试 npm 方式', async () => {
      const { execSync } = await import('node:child_process');
      const mockExec = vi.mocked(execSync);
      mockExec.mockReset();

      // isGitRepo → 失败
      mockExec.mockImplementationOnce(() => {
        throw new Error('not a git repository');
      });
      // npm install -g
      mockExec.mockReturnValueOnce('installed' as any);

      const updater = createUpdater('1.0.0');
      const result = await updater.performUpdate();

      expect(result.method).toBe('npm');
    });
  });
});
