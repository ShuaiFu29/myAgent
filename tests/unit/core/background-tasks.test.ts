/**
 * 后台任务管理器测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { BackgroundTaskManager, type BackgroundTask } from '../../../src/core/background-tasks.js';

describe('BackgroundTaskManager', () => {
  let manager: BackgroundTaskManager;

  beforeEach(() => {
    manager = new BackgroundTaskManager();
  });

  it('submit 应返回递增的任务 ID', () => {
    const id1 = manager.submit('echo hello', '/tmp');
    const id2 = manager.submit('echo world', '/tmp');
    expect(id1).toBe(1);
    expect(id2).toBe(2);
  });

  it('submit 后任务状态为 running', () => {
    const id = manager.submit('sleep 10', '/tmp');
    const task = manager.get(id);
    expect(task).toBeDefined();
    expect(task!.status).toBe('running');
    expect(task!.command).toBe('sleep 10');
    expect(task!.cwd).toBe('/tmp');
    // 清理
    manager.cancel(id);
  });

  it('count 和 runningCount 应正确反映状态', () => {
    const id1 = manager.submit('sleep 10', '/tmp');
    const id2 = manager.submit('sleep 10', '/tmp');
    expect(manager.count).toBe(2);
    expect(manager.runningCount).toBe(2);
    manager.cancel(id1);
    expect(manager.count).toBe(2); // 仍然存在
    expect(manager.runningCount).toBe(1); // 一个被取消
    manager.cancel(id2);
  });

  it('cancel 应将任务标记为 failed', () => {
    const id = manager.submit('sleep 10', '/tmp');
    const result = manager.cancel(id);
    expect(result).toBe(true);
    const task = manager.get(id);
    expect(task!.status).toBe('failed');
    expect(task!.output).toContain('取消');
  });

  it('cancel 不存在的任务应返回 false', () => {
    expect(manager.cancel(999)).toBe(false);
  });

  it('cancel 已完成的任务应返回 false', () => {
    const id = manager.submit('sleep 10', '/tmp');
    manager.cancel(id); // 先取消
    expect(manager.cancel(id)).toBe(false); // 再取消应失败
  });

  it('getRunning 和 getFinished 应正确过滤', () => {
    const id1 = manager.submit('sleep 10', '/tmp');
    const id2 = manager.submit('sleep 10', '/tmp');
    manager.cancel(id1);

    expect(manager.getRunning()).toHaveLength(1);
    expect(manager.getFinished()).toHaveLength(1);
    expect(manager.getFinished()[0].id).toBe(id1);
    manager.cancel(id2);
  });

  it('clearFinished 应清除已完成任务', () => {
    const id1 = manager.submit('sleep 10', '/tmp');
    const id2 = manager.submit('sleep 10', '/tmp');
    manager.cancel(id1); // 取消 → 标记为 failed

    const cleared = manager.clearFinished();
    expect(cleared).toBe(1);
    expect(manager.count).toBe(1);
    expect(manager.get(id1)).toBeUndefined();
    expect(manager.get(id2)).toBeDefined();
    manager.cancel(id2);
  });

  it('getAll 应返回所有任务', () => {
    const id1 = manager.submit('sleep 10', '/tmp');
    const id2 = manager.submit('echo hi', '/tmp');
    const all = manager.getAll();
    expect(all).toHaveLength(2);
    manager.cancel(id1);
    manager.cancel(id2);
  });

  it('已完成的命令应触发 onComplete 回调', async () => {
    const completedTasks: BackgroundTask[] = [];
    manager.setOnComplete((task) => {
      completedTasks.push(task);
    });

    // 提交一个快速完成的命令
    manager.submit('echo hello_test', '/tmp');

    // 等待命令完成
    await new Promise((resolve) => setTimeout(resolve, 2000));

    expect(completedTasks).toHaveLength(1);
    expect(completedTasks[0].status).toBe('completed');
    expect(completedTasks[0].output).toContain('hello_test');
    expect(completedTasks[0].exitCode).toBe(0);
  }, 5000);

  it('失败的命令应触发 onComplete 且状态为 failed', async () => {
    const completedTasks: BackgroundTask[] = [];
    manager.setOnComplete((task) => {
      completedTasks.push(task);
    });

    manager.submit('exit 1', '/tmp');

    await new Promise((resolve) => setTimeout(resolve, 2000));

    expect(completedTasks).toHaveLength(1);
    expect(completedTasks[0].status).toBe('failed');
  }, 5000);

  describe('formatStatus', () => {
    it('应返回正确的状态文本', () => {
      expect(BackgroundTaskManager.formatStatus('running')).toContain('运行中');
      expect(BackgroundTaskManager.formatStatus('completed')).toContain('完成');
      expect(BackgroundTaskManager.formatStatus('failed')).toContain('失败');
      expect(BackgroundTaskManager.formatStatus('timeout')).toContain('超时');
    });
  });

  describe('formatDuration', () => {
    it('应格式化毫秒', () => {
      const start = new Date(2024, 0, 1, 0, 0, 0);
      const end = new Date(2024, 0, 1, 0, 0, 0, 500);
      expect(BackgroundTaskManager.formatDuration(start, end)).toBe('500ms');
    });

    it('应格式化秒', () => {
      const start = new Date(2024, 0, 1, 0, 0, 0);
      const end = new Date(2024, 0, 1, 0, 0, 5);
      expect(BackgroundTaskManager.formatDuration(start, end)).toBe('5.0s');
    });

    it('应格式化分钟', () => {
      const start = new Date(2024, 0, 1, 0, 0, 0);
      const end = new Date(2024, 0, 1, 0, 2, 30);
      expect(BackgroundTaskManager.formatDuration(start, end)).toBe('2m30s');
    });
  });
});
