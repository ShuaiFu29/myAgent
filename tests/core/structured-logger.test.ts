/**
 * 结构化日志系统单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  StructuredLogger,
  MemoryLogTarget,
  LogLevel,
  LogManager,
} from '../../src/core/structured-logger.js';

describe('StructuredLogger', () => {
  let logger: StructuredLogger;
  let memoryTarget: MemoryLogTarget;

  beforeEach(() => {
    memoryTarget = new MemoryLogTarget();
    logger = new StructuredLogger('test-module', [memoryTarget]);
  });

  describe('基本日志记录', () => {
    it('应该记录调试日志', () => {
      logger.debug('Debug message', { key: 'value' });

      const entries = memoryTarget.getEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].level).toBe(LogLevel.DEBUG);
      expect(entries[0].message).toBe('Debug message');
      expect(entries[0].data).toEqual({ key: 'value' });
    });

    it('应该记录信息日志', () => {
      logger.info('Info message');

      const entries = memoryTarget.getEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].level).toBe(LogLevel.INFO);
      expect(entries[0].message).toBe('Info message');
    });

    it('应该记录警告日志', () => {
      const error = new Error('Test error');
      logger.warn('Warning message', { key: 'value' }, error);

      const entries = memoryTarget.getEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].level).toBe(LogLevel.WARN);
      expect(entries[0].error?.message).toBe('Test error');
    });

    it('应该记录错误日志', () => {
      const error = new Error('Test error');
      logger.error('Error message', error, { key: 'value' });

      const entries = memoryTarget.getEntries();
      expect(entries).toHaveLength(1);
      expect(entries[0].level).toBe(LogLevel.ERROR);
      expect(entries[0].error?.message).toBe('Test error');
    });
  });

  describe('日志级别过滤', () => {
    it('应该过滤低于最小级别的日志', () => {
      logger.setMinLevel(LogLevel.WARN);

      logger.debug('Debug message');
      logger.info('Info message');
      logger.warn('Warning message');
      logger.error('Error message');

      const entries = memoryTarget.getEntries();
      expect(entries).toHaveLength(2);
      expect(entries[0].level).toBe(LogLevel.WARN);
      expect(entries[1].level).toBe(LogLevel.ERROR);
    });
  });

  describe('模块标识', () => {
    it('应该包含模块名称', () => {
      logger.info('Test message');

      const entries = memoryTarget.getEntries();
      expect(entries[0].module).toBe('test-module');
    });

    it('应该支持子模块', () => {
      const childLogger = logger.createChild('sub-module');
      childLogger.info('Test message');

      const entries = memoryTarget.getEntries();
      expect(entries[0].module).toBe('test-module:sub-module');
    });
  });

  describe('错误处理', () => {
    it('应该记录错误堆栈', () => {
      const error = new Error('Test error');
      logger.error('Error occurred', error);

      const entries = memoryTarget.getEntries();
      expect(entries[0].error?.stack).toBeDefined();
      expect(entries[0].error?.stack).toContain('Error');
    });

    it('应该记录错误名称', () => {
      const error = new TypeError('Type error');
      logger.error('Error occurred', error);

      const entries = memoryTarget.getEntries();
      expect(entries[0].error?.name).toBe('TypeError');
    });
  });

  describe('多个输出目标', () => {
    it('应该写入所有目标', () => {
      const target1 = new MemoryLogTarget();
      const target2 = new MemoryLogTarget();

      const logger = new StructuredLogger('test', [target1, target2]);
      logger.info('Test message');

      expect(target1.getEntries()).toHaveLength(1);
      expect(target2.getEntries()).toHaveLength(1);
    });
  });
});

describe('MemoryLogTarget', () => {
  let target: MemoryLogTarget;

  beforeEach(() => {
    target = new MemoryLogTarget(10);
  });

  describe('条目管理', () => {
    it('应该存储日志条目', () => {
      const logger = new StructuredLogger('test', [target]);
      logger.info('Message 1');
      logger.info('Message 2');

      const entries = target.getEntries();
      expect(entries).toHaveLength(2);
    });

    it('应该限制最大大小', () => {
      const logger = new StructuredLogger('test', [target]);

      for (let i = 0; i < 15; i++) {
        logger.info(`Message ${i}`);
      }

      const entries = target.getEntries();
      expect(entries).toHaveLength(10);
    });

    it('应该能够清空条目', () => {
      const logger = new StructuredLogger('test', [target]);
      logger.info('Message');

      target.clear();
      expect(target.getEntries()).toHaveLength(0);
    });
  });
});

describe('LogManager', () => {
  it('应该是单例', () => {
    const manager1 = LogManager.getInstance();
    const manager2 = LogManager.getInstance();

    expect(manager1).toBe(manager2);
  });

  it('应该获取或创建日志记录器', () => {
    const manager = LogManager.getInstance();
    const logger1 = manager.getLogger('module1');
    const logger2 = manager.getLogger('module1');

    expect(logger1).toBe(logger2);
  });

  it('应该为所有日志记录器添加目标', () => {
    const manager = LogManager.getInstance();
    const target = new MemoryLogTarget();

    manager.addTarget(target);

    const logger = manager.getLogger('test-module');
    logger.info('Test message');

    expect(target.getEntries()).toHaveLength(1);
  });
});
