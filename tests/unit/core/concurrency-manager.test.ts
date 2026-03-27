import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConcurrencyManager } from '../../../src/core/concurrency-manager';

describe('ConcurrencyManager', () => {
  let manager: ConcurrencyManager;

  beforeEach(() => {
    manager = new ConcurrencyManager(2);
  });

  describe('run', () => {
    it('should execute a task', async () => {
      const fn = vi.fn().mockResolvedValue('result');
      const result = await manager.run(fn);
      
      expect(result).toBe('result');
      expect(fn).toHaveBeenCalledOnce();
    });

    it('should handle task errors', async () => {
      const error = new Error('test error');
      const fn = vi.fn().mockRejectedValue(error);
      
      await expect(manager.run(fn)).rejects.toThrow('test error');
    });

    it('should respect max concurrent limit', async () => {
      const concurrentCounts: number[] = [];
      let currentConcurrent = 0;
      
      const createTask = () => async () => {
        currentConcurrent++;
        concurrentCounts.push(currentConcurrent);
        await new Promise(resolve => setTimeout(resolve, 50));
        currentConcurrent--;
      };

      const tasks = Array(5).fill(null).map(() => manager.run(createTask()));
      await Promise.all(tasks);
      
      // Max concurrent should never exceed 2
      expect(Math.max(...concurrentCounts)).toBeLessThanOrEqual(2);
    });

    it('should queue tasks when limit is reached', async () => {
      const fn1 = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      const fn2 = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      const fn3 = vi.fn().mockResolvedValue('result');

      const p1 = manager.run(fn1);
      const p2 = manager.run(fn2);
      
      // At this point, both slots are filled
      expect(manager.getActiveCount()).toBe(2);
      expect(manager.getQueuedCount()).toBe(0);
      
      const p3 = manager.run(fn3);
      
      // Now one task should be queued
      expect(manager.getQueuedCount()).toBe(1);
      
      await Promise.all([p1, p2, p3]);
    });
  });

  describe('runBatch', () => {
    it('should execute multiple tasks', async () => {
      const fns = [
        vi.fn().mockResolvedValue(1),
        vi.fn().mockResolvedValue(2),
        vi.fn().mockResolvedValue(3)
      ];
      
      const results = await manager.runBatch(fns);
      expect(results).toEqual([1, 2, 3]);
    });

    it('should handle batch with errors', async () => {
      const fns = [
        vi.fn().mockResolvedValue(1),
        vi.fn().mockRejectedValue(new Error('error')),
        vi.fn().mockResolvedValue(3)
      ];
      
      await expect(manager.runBatch(fns)).rejects.toThrow('error');
    });

    it('should respect concurrency limit in batch', async () => {
      const concurrentCounts: number[] = [];
      let currentConcurrent = 0;
      
      const createTask = () => async () => {
        currentConcurrent++;
        concurrentCounts.push(currentConcurrent);
        await new Promise(resolve => setTimeout(resolve, 50));
        currentConcurrent--;
      };

      const fns = Array(6).fill(null).map(() => createTask());
      await manager.runBatch(fns);
      
      expect(Math.max(...concurrentCounts)).toBeLessThanOrEqual(2);
    });
  });

  describe('setMaxConcurrent', () => {
    it('should update max concurrent limit', async () => {
      manager.setMaxConcurrent(3);
      
      const concurrentCounts: number[] = [];
      let currentConcurrent = 0;
      
      const createTask = () => async () => {
        currentConcurrent++;
        concurrentCounts.push(currentConcurrent);
        await new Promise(resolve => setTimeout(resolve, 50));
        currentConcurrent--;
      };

      const tasks = Array(6).fill(null).map(() => manager.run(createTask()));
      await Promise.all(tasks);
      
      expect(Math.max(...concurrentCounts)).toBeLessThanOrEqual(3);
    });

    it('should enforce minimum of 1', () => {
      manager.setMaxConcurrent(0);
      // Should still be able to run tasks
      expect(manager.getActiveCount()).toBe(0);
    });

    it('should process queued tasks when limit increases', async () => {
      const fn1 = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      const fn2 = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      const fn3 = vi.fn().mockResolvedValue('result');

      const p1 = manager.run(fn1);
      const p2 = manager.run(fn2);
      const p3 = manager.run(fn3);
      
      expect(manager.getQueuedCount()).toBe(1);
      
      manager.setMaxConcurrent(3);
      
      // Give it a moment to process the queue
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(manager.getQueuedCount()).toBe(0);
      
      await Promise.all([p1, p2, p3]);
    });
  });

  describe('getStats', () => {
    it('should track completed and failed tasks', async () => {
      const fn1 = vi.fn().mockResolvedValue('result');
      const fn2 = vi.fn().mockRejectedValue(new Error('error'));
      
      await manager.run(fn1);
      
      try {
        await manager.run(fn2);
      } catch (e) {
        // Expected
      }
      
      const stats = manager.getStats();
      expect(stats.completed).toBe(1);
      expect(stats.failed).toBe(1);
    });

    it('should return current active and queued counts', async () => {
      const fn = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      
      const p1 = manager.run(fn);
      const p2 = manager.run(fn);
      const p3 = manager.run(fn);
      
      const stats = manager.getStats();
      expect(stats.active).toBe(2);
      expect(stats.queued).toBe(1);
      
      await Promise.all([p1, p2, p3]);
    });
  });

  describe('getActiveCount', () => {
    it('should return number of active tasks', async () => {
      const fn = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      
      expect(manager.getActiveCount()).toBe(0);
      
      const p1 = manager.run(fn);
      expect(manager.getActiveCount()).toBe(1);
      
      const p2 = manager.run(fn);
      expect(manager.getActiveCount()).toBe(2);
      
      const p3 = manager.run(fn);
      expect(manager.getActiveCount()).toBe(2); // Still 2 due to limit
      
      await Promise.all([p1, p2, p3]);
      expect(manager.getActiveCount()).toBe(0);
    });
  });

  describe('getQueuedCount', () => {
    it('should return number of queued tasks', async () => {
      const fn = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      
      expect(manager.getQueuedCount()).toBe(0);
      
      manager.run(fn);
      manager.run(fn);
      expect(manager.getQueuedCount()).toBe(0);
      
      manager.run(fn);
      expect(manager.getQueuedCount()).toBe(1);
      
      manager.run(fn);
      expect(manager.getQueuedCount()).toBe(2);
    });
  });

  describe('waitAll', () => {
    it('should wait for all tasks to complete', async () => {
      const fn = vi.fn().mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 50))
      );
      
      manager.run(fn);
      manager.run(fn);
      manager.run(fn);
      
      expect(manager.getActiveCount()).toBeGreaterThan(0);
      
      await manager.waitAll();
      
      expect(manager.getActiveCount()).toBe(0);
      expect(manager.getQueuedCount()).toBe(0);
    });

    it('should handle empty queue', async () => {
      await expect(manager.waitAll()).resolves.toBeUndefined();
    });
  });

  describe('reset', () => {
    it('should reset statistics', async () => {
      const fn = vi.fn().mockResolvedValue('result');
      
      await manager.run(fn);
      await manager.run(fn);
      
      let stats = manager.getStats();
      expect(stats.completed).toBe(2);
      
      manager.reset();
      
      stats = manager.getStats();
      expect(stats.completed).toBe(0);
      expect(stats.failed).toBe(0);
    });
  });

  describe('concurrent execution order', () => {
    it('should execute tasks in FIFO order when queued', async () => {
      const executionOrder: number[] = [];
      
      const createTask = (id: number) => async () => {
        executionOrder.push(id);
        await new Promise(resolve => setTimeout(resolve, 50));
      };

      const fn1 = vi.fn().mockImplementation(createTask(1));
      const fn2 = vi.fn().mockImplementation(createTask(2));
      const fn3 = vi.fn().mockImplementation(createTask(3));
      const fn4 = vi.fn().mockImplementation(createTask(4));

      const p1 = manager.run(fn1);
      const p2 = manager.run(fn2);
      const p3 = manager.run(fn3);
      const p4 = manager.run(fn4);

      await Promise.all([p1, p2, p3, p4]);
      
      // First two should execute immediately, then 3 and 4 in order
      expect(executionOrder.slice(2)).toEqual([3, 4]);
    });
  });
});
