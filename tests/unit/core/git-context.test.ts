/**
 * Git Context 感知模块测试
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as child_process from 'node:child_process';
import { collectGitContext, buildGitContextForPrompt } from '../../../src/core/git-context.js';

vi.mock('node:child_process');

const mockExecSync = vi.mocked(child_process.execSync);

describe('collectGitContext', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should return isGitRepo=false when not a git repo', () => {
    mockExecSync.mockImplementation(() => {
      throw new Error('not a git repo');
    });

    const result = collectGitContext({ workingDir: '/tmp/non-git' });
    expect(result.isGitRepo).toBe(false);
    expect(result.branch).toBeUndefined();
  });

  it('should detect clean repo with current branch', () => {
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) return 'main';
      if (command.includes('status --porcelain')) return '';
      if (command.includes('git log --oneline')) return 'abc1234 Initial commit';
      return '';
    });

    const result = collectGitContext({ workingDir: '/tmp/repo' });
    expect(result.isGitRepo).toBe(true);
    expect(result.branch).toBe('main');
    expect(result.hasChanges).toBe(false);
    expect(result.stagedCount).toBe(0);
    expect(result.modifiedCount).toBe(0);
    expect(result.untrackedCount).toBe(0);
    expect(result.contextText).toContain('干净');
  });

  it('should detect staged, modified and untracked files', () => {
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) return 'feature/test';
      if (command.includes('status --porcelain')) {
        return 'M  src/index.ts\n M src/utils.ts\n?? newfile.txt\nA  added.ts';
      }
      if (command.includes('git diff --stat')) return ' src/index.ts | 10 ++++\n 1 file changed';
      if (command.includes('git log --oneline')) return 'def5678 Some commit';
      return '';
    });

    const result = collectGitContext({ workingDir: '/tmp/repo' });
    expect(result.isGitRepo).toBe(true);
    expect(result.branch).toBe('feature/test');
    expect(result.hasChanges).toBe(true);
    expect(result.stagedCount).toBe(2); // M(staged) + A(staged)
    expect(result.modifiedCount).toBe(1); // M(worktree)
    expect(result.untrackedCount).toBe(1);
    expect(result.changesSummary).toContain('已暂存');
    expect(result.changesSummary).toContain('未暂存');
    expect(result.changesSummary).toContain('未跟踪');
  });

  it('should include recent commits in context text', () => {
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) return 'main';
      if (command.includes('status --porcelain')) return '';
      if (command.includes('git log --oneline')) {
        return 'abc1234 feat: add feature\ndef5678 fix: fix bug\n789abcd chore: cleanup';
      }
      return '';
    });

    const result = collectGitContext({ workingDir: '/tmp/repo' });
    expect(result.recentCommits).toContain('abc1234');
    expect(result.recentCommits).toContain('feat: add feature');
    expect(result.contextText).toContain('最近提交');
  });

  it('should handle detached HEAD', () => {
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) throw new Error('detached');
      if (command.includes('rev-parse --short HEAD')) return 'abc1234';
      if (command.includes('status --porcelain')) return '';
      if (command.includes('git log --oneline')) return '';
      return '';
    });

    const result = collectGitContext({ workingDir: '/tmp/repo' });
    expect(result.branch).toBe('abc1234');
  });

  it('should respect maxRecentCommits option', () => {
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) return 'main';
      if (command.includes('status --porcelain')) return '';
      if (command.includes('git log --oneline -3')) return 'a\nb\nc';
      if (command.includes('git log --oneline')) return 'a\nb\nc\nd\ne';
      return '';
    });

    collectGitContext({ workingDir: '/tmp/repo', maxRecentCommits: 3 });
    // Verify -3 was passed in the command
    const logCalls = mockExecSync.mock.calls.filter(
      (c) => c[0].toString().includes('git log'),
    );
    expect(logCalls.length).toBeGreaterThan(0);
    expect(logCalls[0][0].toString()).toContain('-3');
  });

  it('should handle git command timeout gracefully', () => {
    let callCount = 0;
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) return 'main';
      callCount++;
      if (callCount > 2) throw new Error('timeout');
      return '';
    });

    const result = collectGitContext({ workingDir: '/tmp/repo' });
    expect(result.isGitRepo).toBe(true);
    expect(result.branch).toBe('main');
  });
});

describe('buildGitContextForPrompt', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should return undefined for non-git repos', () => {
    mockExecSync.mockImplementation(() => {
      throw new Error('not a git repo');
    });

    const result = buildGitContextForPrompt('/tmp/non-git');
    expect(result).toBeUndefined();
  });

  it('should return context text for valid git repos', () => {
    mockExecSync.mockImplementation((cmd: string) => {
      const command = cmd.toString();
      if (command.includes('rev-parse --is-inside-work-tree')) return 'true';
      if (command.includes('symbolic-ref --short HEAD')) return 'main';
      if (command.includes('status --porcelain')) return '';
      if (command.includes('git log --oneline')) return 'abc feat';
      return '';
    });

    const result = buildGitContextForPrompt('/tmp/repo');
    expect(result).toBeDefined();
    expect(result).toContain('Git 仓库状态');
    expect(result).toContain('main');
  });

  it('should catch unexpected errors and return undefined', () => {
    mockExecSync.mockImplementation(() => {
      throw new TypeError('unexpected');
    });

    const result = buildGitContextForPrompt('/tmp/broken');
    expect(result).toBeUndefined();
  });
});
