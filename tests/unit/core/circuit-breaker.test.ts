/**
 * circuit-breaker.ts 单元测试
 *
 * 覆盖：状态转换 / 失败阈值 / 窗口过期 / 重置 / CircuitOpenError /
 *       注册表隔离 / overrides / formatReport / onStateChange 回调
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CircuitBreakerRegistry,
  CircuitState,
  CircuitOpenError,
} from '../../../src/core/circuit-breaker.js';

// 静默 structured-logger 输出
vi.mock('../../../src/core/structured-logger.js', () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

describe('CircuitBreakerRegistry', () => {
  let registry: CircuitBreakerRegistry;

  beforeEach(() => {
    registry = new CircuitBreakerRegistry({
      defaults: {
        failureThreshold: 3,
        resetTimeoutMs: 1000,
        halfOpenRequests: 1,
        windowMs: 5000,
      },
    });
  });

  // ── 基本执行 ─────────────────────────────────────────────────

  describe('execute — 正常执行', () => {
    it('成功执行应返回结果', async () => {
      const result = await registry.execute('test_tool', async () => 'hello');
      expect(result).toBe('hello');
    });

    it('执行失败应抛出原始错误', async () => {
      await expect(
        registry.execute('test_tool', async () => { throw new Error('boom'); }),
      ).rejects.toThrow('boom');
    });

    it('应正确跟踪快照统计', async () => {
      await registry.execute('tool_a', async () => 'ok');
      const snap = registry.getSnapshot('tool_a');
      expect(snap).not.toBeNull();
      expect(snap!.state).toBe(CircuitState.CLOSED);
      expect(snap!.successes).toBe(1);
      expect(snap!.totalRequests).toBe(1);
    });
  });

  // ── 状态转换 ─────────────────────────────────────────────────

  describe('状态转换 CLOSED → OPEN → HALF_OPEN → CLOSED', () => {
    it('连续失败超过阈值应触发 OPEN', async () => {
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error(`fail_${i}`); }).catch(() => {});
      }
      const snap = registry.getSnapshot('tool');
      expect(snap!.state).toBe(CircuitState.OPEN);
    });

    it('OPEN 状态应拒绝请求并抛出 CircuitOpenError', async () => {
      // 触发 OPEN
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }

      // 下一次请求应该被拒绝
      await expect(
        registry.execute('tool', async () => 'ok'),
      ).rejects.toThrow(CircuitOpenError);
    });

    it('OPEN 超时后应转为 HALF_OPEN', async () => {
      // 触发 OPEN
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }
      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.OPEN);

      // 快进时间超过 resetTimeoutMs
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1500);

      const snap = registry.getSnapshot('tool');
      expect(snap!.state).toBe(CircuitState.HALF_OPEN);

      vi.restoreAllMocks();
    });

    it('HALF_OPEN 中成功应恢复 CLOSED', async () => {
      // 触发 OPEN
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }

      // 快进时间
      const future = Date.now() + 1500;
      vi.spyOn(Date, 'now').mockReturnValue(future);

      // 试探成功
      const result = await registry.execute('tool', async () => 'recovered');
      expect(result).toBe('recovered');
      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.CLOSED);

      vi.restoreAllMocks();
    });

    it('HALF_OPEN 中失败应重新 OPEN', async () => {
      // 触发 OPEN
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }

      // 快进时间进入 HALF_OPEN
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1500);

      // 确认已进入 HALF_OPEN
      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.HALF_OPEN);

      // 试探失败
      await registry.execute('tool', async () => { throw new Error('still broken'); }).catch(() => {});

      vi.restoreAllMocks();

      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.OPEN);
    });
  });

  // ── 失败阈值与窗口 ──────────────────────────────────────────

  describe('失败阈值与统计窗口', () => {
    it('失败未达阈值不应触发 OPEN', async () => {
      for (let i = 0; i < 2; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }
      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.CLOSED);
    });

    it('成功后连续失败计数应重置', async () => {
      // 2 次失败
      await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      // 1 次成功（重置连续计数）
      await registry.execute('tool', async () => 'ok');
      // 再 2 次失败（还没到阈值 3）
      await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});

      // 状态可能是 CLOSED 或 OPEN，取决于窗口内失败次数
      // 窗口内有 4 次失败 >= threshold(3)，所以应该 OPEN
      // 但因为中间有成功，consecutiveFailures 只有 2
      // 实际上 circuit-breaker 判断的是 failureTimestamps.length >= threshold
      // 4 次失败在窗口内 → 应该 OPEN
      const snap = registry.getSnapshot('tool');
      expect(snap!.state).toBe(CircuitState.OPEN);
    });
  });

  // ── 注册表隔离 ───────────────────────────────────────────────

  describe('工具隔离', () => {
    it('不同工具的断路器应相互独立', async () => {
      // tool_a 连续失败，触发 OPEN
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool_a', async () => { throw new Error('fail'); }).catch(() => {});
      }

      // tool_b 应该正常
      const result = await registry.execute('tool_b', async () => 'ok');
      expect(result).toBe('ok');

      expect(registry.getSnapshot('tool_a')!.state).toBe(CircuitState.OPEN);
      expect(registry.getSnapshot('tool_b')!.state).toBe(CircuitState.CLOSED);
    });
  });

  // ── Overrides ────────────────────────────────────────────────

  describe('overrides 配置', () => {
    it('应对特定工具使用覆盖配置', async () => {
      const customRegistry = new CircuitBreakerRegistry({
        defaults: { failureThreshold: 3 },
        overrides: {
          fragile_tool: { failureThreshold: 1 },
        },
      });

      // fragile_tool 只需 1 次失败就触发 OPEN
      await customRegistry.execute('fragile_tool', async () => { throw new Error('fail'); }).catch(() => {});
      expect(customRegistry.getSnapshot('fragile_tool')!.state).toBe(CircuitState.OPEN);

      // 普通工具需要 3 次
      await customRegistry.execute('normal_tool', async () => { throw new Error('fail'); }).catch(() => {});
      expect(customRegistry.getSnapshot('normal_tool')!.state).toBe(CircuitState.CLOSED);
    });
  });

  // ── CircuitOpenError ─────────────────────────────────────────

  describe('CircuitOpenError', () => {
    it('应包含 toolName 和 remainingMs', () => {
      const error = new CircuitOpenError('read_file', 30000);
      expect(error.toolName).toBe('read_file');
      expect(error.remainingMs).toBe(30000);
      expect(error.name).toBe('CircuitOpenError');
      expect(error.message).toContain('read_file');
      expect(error.message).toContain('30');
    });

    it('OPEN 时抛出的错误应携带正确的 toolName', async () => {
      for (let i = 0; i < 3; i++) {
        await registry.execute('web_search', async () => { throw new Error('fail'); }).catch(() => {});
      }

      try {
        await registry.execute('web_search', async () => 'ok');
        expect.fail('应该抛出错误');
      } catch (e) {
        expect(e).toBeInstanceOf(CircuitOpenError);
        expect((e as CircuitOpenError).toolName).toBe('web_search');
      }
    });
  });

  // ── 重置 ─────────────────────────────────────────────────────

  describe('reset / resetAll', () => {
    it('reset 应将指定工具恢复为 CLOSED', async () => {
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }
      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.OPEN);

      registry.reset('tool');
      expect(registry.getSnapshot('tool')!.state).toBe(CircuitState.CLOSED);

      // 重置后可以再次执行
      const result = await registry.execute('tool', async () => 'recovered');
      expect(result).toBe('recovered');
    });

    it('resetAll 应重置所有工具', async () => {
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool_a', async () => { throw new Error('fail'); }).catch(() => {});
        await registry.execute('tool_b', async () => { throw new Error('fail'); }).catch(() => {});
      }
      expect(registry.getSnapshot('tool_a')!.state).toBe(CircuitState.OPEN);
      expect(registry.getSnapshot('tool_b')!.state).toBe(CircuitState.OPEN);

      registry.resetAll();
      expect(registry.getSnapshot('tool_a')!.state).toBe(CircuitState.CLOSED);
      expect(registry.getSnapshot('tool_b')!.state).toBe(CircuitState.CLOSED);
    });
  });

  // ── 快照 & 报告 ─────────────────────────────────────────────

  describe('getAllSnapshots / getOpenCircuits', () => {
    it('getAllSnapshots 应返回所有工具的快照', async () => {
      await registry.execute('a', async () => 'ok');
      await registry.execute('b', async () => 'ok');
      const all = registry.getAllSnapshots();
      expect(all.length).toBe(2);
    });

    it('getSnapshot 对未知工具应返回 null', () => {
      expect(registry.getSnapshot('nonexistent')).toBeNull();
    });

    it('getOpenCircuits 应只返回 OPEN 状态的工具', async () => {
      // tool_a → OPEN
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool_a', async () => { throw new Error('fail'); }).catch(() => {});
      }
      // tool_b → CLOSED
      await registry.execute('tool_b', async () => 'ok');

      const openCircuits = registry.getOpenCircuits();
      expect(openCircuits.length).toBe(1);
      expect(openCircuits[0].name).toBe('tool_a');
    });
  });

  describe('formatReport', () => {
    it('无记录时应返回简洁信息', () => {
      const report = registry.formatReport();
      expect(report).toContain('无记录');
    });

    it('有记录时应生成包含状态图标的 Markdown', async () => {
      await registry.execute('ok_tool', async () => 'ok');
      for (let i = 0; i < 3; i++) {
        await registry.execute('bad_tool', async () => { throw new Error('fail'); }).catch(() => {});
      }

      const report = registry.formatReport();
      expect(report).toContain('断路器状态');
      expect(report).toContain('ok_tool');
      expect(report).toContain('bad_tool');
      expect(report).toContain('🟢');
      expect(report).toContain('🔴');
    });
  });

  // ── onStateChange 回调 ─────────────────────────────────────

  describe('onStateChange 回调', () => {
    it('状态变化时应触发回调', async () => {
      const changes: Array<{ name: string; from: CircuitState; to: CircuitState }> = [];
      const registryWithCallback = new CircuitBreakerRegistry({
        defaults: { failureThreshold: 2 },
        onStateChange: (name, from, to) => {
          changes.push({ name, from, to });
        },
      });

      // 触发 CLOSED → OPEN
      await registryWithCallback.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      await registryWithCallback.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});

      expect(changes.length).toBe(1);
      expect(changes[0]).toEqual({
        name: 'tool',
        from: CircuitState.CLOSED,
        to: CircuitState.OPEN,
      });
    });
  });

  // ── rejectedRequests 统计 ──────────────────────────────────

  describe('rejectedRequests 统计', () => {
    it('OPEN 状态下拒绝请求时应增加 rejectedRequests', async () => {
      for (let i = 0; i < 3; i++) {
        await registry.execute('tool', async () => { throw new Error('fail'); }).catch(() => {});
      }

      // 被拒绝 2 次
      await registry.execute('tool', async () => 'ok').catch(() => {});
      await registry.execute('tool', async () => 'ok').catch(() => {});

      expect(registry.getSnapshot('tool')!.rejectedRequests).toBe(2);
    });
  });
});
