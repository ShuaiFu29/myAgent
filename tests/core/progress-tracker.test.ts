/**
 * 进度追踪管理器单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ProgressTracker, MultiProgressTracker } from '../../src/core/progress-tracker.js';

describe('ProgressTracker', () => {
  let tracker: ProgressTracker;

  beforeEach(() => {
    tracker = new ProgressTracker({
      total: 100,
      barWidth: 20,
      showPercentage: true,
      showETA: true,
      showSpeed: true,
    });
  });

  describe('基本进度追踪', () => {
    it('应该初始化进度为 0', () => {
      const progress = tracker.getProgress();
      expect(progress.current).toBe(0);
      expect(progress.total).toBe(100);
      expect(progress.percentage).toBe(0);
    });

    it('应该更新进度', () => {
      tracker.update(50);
      const progress = tracker.getProgress();

      expect(progress.current).toBe(50);
      expect(progress.percentage).toBe(50);
    });

    it('应该增加进度', () => {
      tracker.increment(10);
      tracker.increment(20);

      const progress = tracker.getProgress();
      expect(progress.current).toBe(30);
    });

    it('应该限制进度不超过总数', () => {
      tracker.update(150);
      const progress = tracker.getProgress();

      expect(progress.current).toBe(100);
    });
  });

  describe('进度条显示', () => {
    it('应该生成进度条字符串', () => {
      tracker.update(50);
      const bar = tracker.getProgressBar();

      expect(bar).toContain('[');
      expect(bar).toContain(']');
      expect(bar).toContain('50');
    });

    it('应该显示百分比', () => {
      tracker.update(25);
      const bar = tracker.getProgressBar();

      expect(bar).toContain('25');
    });
  });

  describe('进度事件', () => {
    it('应该在开始时触发事件', (done) => {
      tracker.on((event) => {
        if (event.type === 'start') {
          expect(event.progress.current).toBe(0);
          done();
        }
      });

      tracker.start();
    });

    it('应该在完成时触发事件', (done) => {
      tracker.on((event) => {
        if (event.type === 'complete') {
          expect(event.progress.current).toBe(100);
          done();
        }
      });

      tracker.start();
      tracker.complete();
    });

    it('应该在错误时触发事件', (done) => {
      const error = new Error('Test error');

      tracker.on((event) => {
        if (event.type === 'error') {
          expect(event.error).toBe(error);
          done();
        }
      });

      tracker.error(error);
    });
  });

  describe('预计完成时间', () => {
    it('应该计算预计完成时间', async () => {
      tracker.start();
      tracker.update(50);

      await new Promise((resolve) => setTimeout(resolve, 100));

      const progress = tracker.getProgress();
      expect(progress.eta).toBeDefined();
      expect(progress.remainingMs).toBeDefined();
    });
  });

  describe('进度重置', () => {
    it('应该能够重置进度', () => {
      tracker.update(50);
      tracker.reset();

      const progress = tracker.getProgress();
      expect(progress.current).toBe(0);
      expect(progress.elapsedMs).toBe(0);
    });
  });
});

describe('MultiProgressTracker', () => {
  let multiTracker: MultiProgressTracker;

  beforeEach(() => {
    multiTracker = new MultiProgressTracker();
  });

  describe('多进度追踪', () => {
    it('应该创建多个进度追踪器', () => {
      multiTracker.create('task1', { total: 100 });
      multiTracker.create('task2', { total: 50 });

      expect(multiTracker.getAll().size).toBe(2);
    });

    it('应该获取特定的进度追踪器', () => {
      const tracker = multiTracker.create('task1', { total: 100 });
      const retrieved = multiTracker.get('task1');

      expect(retrieved).toBe(tracker);
    });

    it('应该移除进度追踪器', () => {
      multiTracker.create('task1', { total: 100 });
      multiTracker.remove('task1');

      expect(multiTracker.get('task1')).toBeNull();
    });
  });

  describe('总体进度', () => {
    it('应该计算总体进度', () => {
      const tracker1 = multiTracker.create('task1', { total: 100 });
      const tracker2 = multiTracker.create('task2', { total: 100 });

      tracker1.update(50);
      tracker2.update(50);

      const overall = multiTracker.getOverallProgress();
      expect(overall.totalCurrent).toBe(100);
      expect(overall.totalTarget).toBe(200);
      expect(overall.percentage).toBe(50);
      expect(overall.activeTrackers).toBe(2);
    });
  });

  describe('多进度事件', () => {
    it('应该在进度变化时触发事件', (done) => {
      multiTracker.on((trackers) => {
        expect(trackers.size).toBeGreaterThan(0);
        done();
      });

      const tracker = multiTracker.create('task1', { total: 100 });
      tracker.update(50);
    });
  });

  describe('清空追踪器', () => {
    it('应该能够清空所有追踪器', () => {
      multiTracker.create('task1', { total: 100 });
      multiTracker.create('task2', { total: 100 });

      multiTracker.clear();

      expect(multiTracker.getAll().size).toBe(0);
    });
  });
});
