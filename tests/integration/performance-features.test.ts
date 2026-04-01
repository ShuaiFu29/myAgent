import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { homedir } from 'os';
import { CacheManager } from '../../src/core/cache-manager';
import { ConcurrencyManager } from '../../src/core/concurrency-manager';
import { SessionPersistence } from '../../src/core/session-persistence';
import { ErrorHandler, AppError } from '../../src/core/error-handler';
import { Message } from '../../src/core/types';

describe('Performance Features Integration', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = path.join(homedir(), '.test-perf-integration');
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  describe('Cache + Concurrency Integration', () => {
    it('should cache results from concurrent operations', async () => {
      const cache = new CacheManager(100);
      const concurrency = new ConcurrencyManager(3);

      const expensiveOperation = async (id: number) => {
        // 模拟昂贵的操作
        await new Promise(resolve => setTimeout(resolve, 50));
        return `result-${id}`;
      };

      // 第一次执行，应该缓存结果
      const results1 = await concurrency.runBatch([
        () => expensiveOperation(1),
        () => expensiveOperation(2),
        () => expensiveOperation(3)
      ]);

      for (let i = 0; i < results1.length; i++) {
        cache.set('operation', results1[i], undefined, i + 1);
      }

      // 第二次执行，应该从缓存获取
      const cachedResults = [
        cache.get('operation', 1),
        cache.get('operation', 2),
        cache.get('operation', 3)
      ];

      expect(cachedResults).toEqual(results1);

      const stats = cache.getStats();
      expect(stats.hits).toBe(3);
      expect(stats.hitRate).toBeCloseTo(1, 2);
    });

    it('should handle concurrent cache operations', async () => {
      const cache = new CacheManager(100);
      const concurrency = new ConcurrencyManager(5);

      const operations = Array.from({ length: 20 }, (_, i) => async () => {
        const key = `key-${i % 5}`;
        const cached = cache.get('test', key);
        if (cached) {
          return cached;
        }
        const value = `value-${i}`;
        cache.set('test', value, undefined, key);
        return value;
      });

      const results = await concurrency.runBatch(operations);
      expect(results).toHaveLength(20);

      const stats = cache.getStats();
      expect(stats.size).toBeLessThanOrEqual(5);
    });
  });

  describe('Session Persistence + Error Handling', () => {
    it('should persist sessions and handle errors gracefully', async () => {
      const sessionDir = path.join(testDir, 'sessions');
      const persistence = new SessionPersistence(10, sessionDir);
      const errorHandler = new ErrorHandler();

      const messages: Message[] = [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!' }
      ];

      try {
        const sessionId = persistence.saveSession(messages, 'Test Session');
        const loaded = persistence.loadSession(sessionId);

        if (!loaded) {
          throw new AppError('Failed to load session', {
            category: 'io',
            recoverable: true
          });
        }

        expect(loaded.messages).toEqual(messages);
      } catch (error) {
        const report = errorHandler.handle(error);
        expect(report.context.category).toBe('io');
      }
    });

    it('should handle session persistence errors with retry', async () => {
      const sessionDir = path.join(testDir, 'sessions');
      const persistence = new SessionPersistence(10, sessionDir);
      const errorHandler = new ErrorHandler();

      const messages: Message[] = [
        { role: 'user', content: 'Test' }
      ];

      let attempts = 0;
      const result = await errorHandler.retry(
        async () => {
          attempts++;
          if (attempts < 2) {
            throw new Error('Temporary failure');
          }
          return persistence.saveSession(messages, 'Retry Test');
        },
        { maxAttempts: 3, delayMs: 10 }
      );

      expect(result).toBeDefined();
      expect(attempts).toBe(2);

      const loaded = persistence.loadSession(result);
      expect(loaded?.messages).toEqual(messages);
    });
  });

  describe('Concurrency + Error Handling', () => {
    it('should handle errors in concurrent operations', async () => {
      const concurrency = new ConcurrencyManager(3);
      const errorHandler = new ErrorHandler();

      const operations = [
        async () => 'success-1',
        async () => { throw new Error('Operation failed'); },
        async () => 'success-2',
        async () => { throw new Error('Another failure'); },
        async () => 'success-3'
      ];

      const results: Array<{ success: boolean; value?: string; error?: string }> = [];
      for (const op of operations) {
        try {
          const result = await concurrency.run(op);
          results.push({ success: true, value: result });
        } catch (error) {
          const report = errorHandler.handle(error);
          results.push({ success: false, error: report.message });
        }
      }

      expect(results).toHaveLength(5);
      expect(results.filter(r => r.success)).toHaveLength(3);
      expect(results.filter(r => !r.success)).toHaveLength(2);

      const stats = errorHandler.getStats();
      expect(stats.total).toBe(2);
    });

    it('should track concurrent operation statistics', async () => {
      const concurrency = new ConcurrencyManager(2);

      const operations = Array.from({ length: 10 }, (_, i) => async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
        return i;
      });

      const startStats = concurrency.getStats();
      expect(startStats.completed).toBe(0);

      const promise = concurrency.runBatch(operations);

      // 检查中间状态
      await new Promise(resolve => setTimeout(resolve, 10));
      const midStats = concurrency.getStats();
      expect(midStats.active).toBeGreaterThan(0);

      await promise;

      const endStats = concurrency.getStats();
      expect(endStats.completed).toBe(10);
      expect(endStats.active).toBe(0);
    });
  });

  describe('All Features Integration', () => {
    it('should work together: cache, concurrency, persistence, error handling', async () => {
      const cache = new CacheManager(50);
      const concurrency = new ConcurrencyManager(3);
      const sessionDir = path.join(testDir, 'sessions');
      const persistence = new SessionPersistence(10, sessionDir);
      const errorHandler = new ErrorHandler();

      // 模拟一个复杂的工作流
      const processMessage = async (messageId: number) => {
        // 检查缓存
        const cached = cache.get('messages', messageId);
        if (cached) {
          return cached;
        }

        // 模拟处理
        await new Promise(resolve => setTimeout(resolve, 10));
        const result = `processed-${messageId}`;
        cache.set('messages', result, undefined, messageId);
        return result;
      };

      // 并发处理多个消息
      const messageIds = Array.from({ length: 15 }, (_, i) => i);
      const operations = messageIds.map(id => () => processMessage(id));

      try {
        const results = await concurrency.runBatch(operations);

        // 保存会话
        const messages: Message[] = results.map((result, i) => ({
          role: i % 2 === 0 ? 'user' : 'assistant',
          content: result
        }));

        const sessionId = persistence.saveSession(messages, 'Integration Test');
        const loaded = persistence.loadSession(sessionId);

        expect(loaded?.messages).toHaveLength(15);
        expect(loaded?.metadata.messageCount).toBe(15);

        // 检查缓存统计
        const cacheStats = cache.getStats();
        expect(cacheStats.hits).toBeGreaterThan(0);

        // 检查并发统计
        const concurrencyStats = concurrency.getStats();
        expect(concurrencyStats.completed).toBe(15);
      } catch (error) {
        const report = errorHandler.handle(error);
        expect(report).toBeDefined();
      }
    });

    it('should maintain data consistency across features', async () => {
      const cache = new CacheManager(100);
      const sessionDir = path.join(testDir, 'sessions');
      const persistence = new SessionPersistence(10, sessionDir);

      // 创建多个会话
      const sessions = [];
      for (let i = 0; i < 5; i++) {
        const messages: Message[] = [
          { role: 'user', content: `Session ${i} message 1` },
          { role: 'assistant', content: `Session ${i} response 1` }
        ];

        const sessionId = persistence.saveSession(messages, `Session ${i}`);
        sessions.push(sessionId);

        // 缓存会话
        cache.set('sessions', sessionId, undefined, i);
      }

      // 验证所有会话都被正确保存和缓存
      for (let i = 0; i < 5; i++) {
        const cachedId = cache.get('sessions', i);
        expect(cachedId).toBe(sessions[i]);

        const loaded = persistence.loadSession(cachedId);
        expect(loaded?.metadata.name).toBe(`Session ${i}`);
      }

      // 验证会话列表
      const allSessions = persistence.listSessions();
      expect(allSessions).toHaveLength(5);

      // 验证缓存命中率
      const stats = cache.getStats();
      expect(stats.hits).toBe(5);
      expect(stats.hitRate).toBeCloseTo(1, 2);
    });
  });
});
