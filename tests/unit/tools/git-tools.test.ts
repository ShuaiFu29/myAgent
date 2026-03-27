import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  gitStatusTool,
  gitDiffTool,
  gitLogTool,
  gitCommitTool,
  gitPushTool,
  gitPullTool,
} from '../../../src/tools/git-tools.js';
import { execSync } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

// Mock execSync
vi.mock('child_process', () => ({
  execSync: vi.fn(),
}));

describe('Git Tools', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'git-tools-'));
    vi.clearAllMocks();
  });

  afterEach(async () => {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // 忽略清理错误
    }
  });

  describe('gitStatusTool', () => {
    it('工具名称和权限级别应正确', () => {
      expect(gitStatusTool.name).toBe('git_status');
      expect(gitStatusTool.permissionLevel).toBe('safe');
    });

    it('非 Git 仓库目录应返回 success=false', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          throw new Error('not a git repository');
        }
        return '';
      });

      const result = await gitStatusTool.execute({ cwd: tempDir });

      expect(result.success).toBe(false);
      expect(result.content).toContain('不是 Git 仓库');
    });

    it('在干净仓库中返回「无变更」', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('status')) {
          return '';
        }
        return '';
      });

      const result = await gitStatusTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('干净');
    });

    it('正确解析 modified/added/untracked', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('status')) {
          return ' M src/file1.ts\nA  src/file2.ts\n?? src/file3.ts\n';
        }
        return '';
      });

      const result = await gitStatusTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('未暂存');
      expect(result.content).toContain('已暂存');
      expect(result.content).toContain('未跟踪');
    });
  });

  describe('gitDiffTool', () => {
    it('工具名称和权限级别应正确', () => {
      expect(gitDiffTool.name).toBe('git_diff');
      expect(gitDiffTool.permissionLevel).toBe('safe');
    });

    it('返回未暂存的 diff', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('diff')) {
          return '--- a/file.ts\n+++ b/file.ts\n@@ -1,3 +1,3 @@\n';
        }
        return '';
      });

      const result = await gitDiffTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('---');
    });

    it('staged=true 返回已暂存的 diff', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('diff --cached')) {
          return '--- a/file.ts\n+++ b/file.ts\n';
        }
        return '';
      });

      const result = await gitDiffTool.execute({ staged: true, cwd: tempDir });

      expect(result.success).toBe(true);
    });

    it('指定文件的 diff', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('-- src/file.ts')) {
          return '--- a/src/file.ts\n+++ b/src/file.ts\n';
        }
        return '';
      });

      const result = await gitDiffTool.execute({
        file: 'src/file.ts',
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
    });

    it('无变更时返回「无差异」', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('diff')) {
          return '';
        }
        return '';
      });

      const result = await gitDiffTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('无差异');
    });

    it('输出超长时截断', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('diff')) {
          return 'a'.repeat(10000);
        }
        return '';
      });

      const result = await gitDiffTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('已截断');
    });
  });

  describe('gitLogTool', () => {
    it('工具名称和权限级别应正确', () => {
      expect(gitLogTool.name).toBe('git_log');
      expect(gitLogTool.permissionLevel).toBe('safe');
    });

    it('返回最近 N 条提交', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('log')) {
          return 'a1b2c3d 2026-03-23 feat: add feature\ne4f5g6h 2026-03-22 fix: fix bug\n';
        }
        return '';
      });

      const result = await gitLogTool.execute({ count: 2, cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('最近 2 条提交');
    });

    it('oneline 模式格式正确', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('log')) {
          return 'a1b2c3d 2026-03-23 feat: add feature\n';
        }
        return '';
      });

      const result = await gitLogTool.execute({
        oneline: true,
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
      expect(result.content).toContain('a1b2c3d');
    });

    it('指定文件的日志', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('-- src/file.ts')) {
          return 'a1b2c3d 2026-03-23 feat: add feature\n';
        }
        return '';
      });

      const result = await gitLogTool.execute({
        file: 'src/file.ts',
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
    });
  });

  describe('gitCommitTool', () => {
    it('工具名称和权限级别应正确', () => {
      expect(gitCommitTool.name).toBe('git_commit');
      expect(gitCommitTool.permissionLevel).toBe('moderate');
    });

    it('正常提交并返回 hash', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('commit')) {
          return '[main a1b2c3d] feat: add feature\n 1 file changed\n';
        }
        return '';
      });

      const result = await gitCommitTool.execute({
        message: 'feat: add feature',
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
      expect(result.content).toContain('提交成功');
    });

    it('addAll=true 先暂存再提交', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('add -A')) {
          return '';
        }
        if (cmd.includes('commit')) {
          return '[main a1b2c3d] feat: add feature\n';
        }
        return '';
      });

      const result = await gitCommitTool.execute({
        message: 'feat: add feature',
        addAll: true,
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
    });

    it('无变更时提交失败提示', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('commit')) {
          throw new Error('nothing to commit');
        }
        return '';
      });

      const result = await gitCommitTool.execute({
        message: 'feat: add feature',
        cwd: tempDir,
      });

      expect(result.success).toBe(false);
      expect(result.content).toContain('没有变更');
    });

    it('空消息拒绝提交', async () => {
      const result = await gitCommitTool.execute({
        message: '',
        cwd: tempDir,
      });

      expect(result.success).toBe(false);
      expect(result.content).toContain('不能为空');
    });
  });

  describe('gitPushTool', () => {
    it('工具名称和权限级别应正确', () => {
      expect(gitPushTool.name).toBe('git_push');
      expect(gitPushTool.permissionLevel).toBe('moderate');
    });

    it('非 Git 仓库目录应返回 success=false', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          throw new Error('not a git repository');
        }
        return '';
      });

      const result = await gitPushTool.execute({ cwd: tempDir });

      expect(result.success).toBe(false);
    });

    it('正常推送到 origin 应成功', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('push')) {
          return 'To github.com:user/repo.git\n   a1b2c3d..e4f5g6h  main -> main\n';
        }
        return '';
      });

      const result = await gitPushTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('推送成功');
    });

    it('force-with-lease 推送：结果包含成功标志', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('--force-with-lease')) {
          return 'Pushed successfully\n';
        }
        return '';
      });

      const result = await gitPushTool.execute({
        force: true,
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
      expect(result.metadata?.force).toBe(true);
    });

    it('推送带 tags 标志：metadata 记录正确', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('--tags')) {
          return 'Tags pushed\n';
        }
        return '';
      });

      const result = await gitPushTool.execute({
        tags: true,
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
      expect(result.metadata?.tags).toBe(true);
    });
  });

  describe('gitPullTool', () => {
    it('工具名称和权限级别应正确', () => {
      expect(gitPullTool.name).toBe('git_pull');
      expect(gitPullTool.permissionLevel).toBe('moderate');
    });

    it('非 Git 仓库目录应返回 success=false', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          throw new Error('not a git repository');
        }
        return '';
      });

      const result = await gitPullTool.execute({ cwd: tempDir });

      expect(result.success).toBe(false);
    });

    it('拉取远端新提交应成功', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('pull')) {
          return 'Updating a1b2c3d..e4f5g6h\nFast-forward\n';
        }
        return '';
      });

      const result = await gitPullTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('拉取成功');
    });

    it('已是最新时应返回对应提示', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('pull')) {
          throw new Error('Already up to date');
        }
        return '';
      });

      const result = await gitPullTool.execute({ cwd: tempDir });

      expect(result.success).toBe(true);
      expect(result.content).toContain('最新版本');
    });

    it('使用 rebase 模式拉取应成功', async () => {
      vi.mocked(execSync).mockImplementation((cmd) => {
        if (cmd.includes('rev-parse')) {
          return 'true';
        }
        if (cmd.includes('--rebase')) {
          return 'Rebasing...\n';
        }
        return '';
      });

      const result = await gitPullTool.execute({
        rebase: true,
        cwd: tempDir,
      });

      expect(result.success).toBe(true);
    });
  });
});
