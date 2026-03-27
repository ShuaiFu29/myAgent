/**
 * PermissionChecker 单元测试
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PermissionChecker } from '../../../src/core/permission.js';
import { PermissionLevel } from '../../../src/core/types.js';

describe('PermissionChecker', () => {
  let checker: PermissionChecker;

  beforeEach(() => {
    checker = new PermissionChecker(false);
  });

  it('SAFE 级别工具应直接放行', async () => {
    const result = await checker.check('read_file', PermissionLevel.SAFE, {
      path: 'test.txt',
    });
    expect(result).toBe(true);
  });

  it('MODERATE 级别默认应需要确认（默认回调拒绝）', async () => {
    const result = await checker.check('write_file', PermissionLevel.MODERATE, {
      path: 'test.txt',
      content: 'hello',
    });
    // 默认 confirmCallback 返回 false
    expect(result).toBe(false);
  });

  it('DANGEROUS 级别应始终需要确认', async () => {
    const confirmMock = vi.fn().mockResolvedValue(true);
    checker.setConfirmCallback(confirmMock);

    const result = await checker.check('exec_command', PermissionLevel.DANGEROUS, {
      command: 'rm -rf /',
    });

    expect(result).toBe(true);
    expect(confirmMock).toHaveBeenCalledWith('exec_command', { command: 'rm -rf /' });
  });

  it('autoApprove=true 时 MODERATE 应自动放行', async () => {
    checker.setAutoApprove(true);

    const result = await checker.check('write_file', PermissionLevel.MODERATE, {
      path: 'test.txt',
      content: 'hello',
    });

    expect(result).toBe(true);
  });

  it('autoApprove=true 时 DANGEROUS 仍应需要确认', async () => {
    checker.setAutoApprove(true);
    // 默认回调返回 false
    const result = await checker.check('exec_command', PermissionLevel.DANGEROUS, {
      command: 'rm -rf /',
    });

    // 默认 confirmCallback 返回 false，不受 autoApprove 影响
    expect(result).toBe(false);
  });

  it('确认回调应接收到正确的工具名和参数', async () => {
    const confirmMock = vi.fn().mockResolvedValue(false);
    checker.setConfirmCallback(confirmMock);

    await checker.check('write_file', PermissionLevel.MODERATE, {
      path: 'src/index.ts',
      content: 'export {}',
    });

    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledWith('write_file', {
      path: 'src/index.ts',
      content: 'export {}',
    });
  });

  it('getAutoApprove 应返回当前状态', () => {
    expect(checker.getAutoApprove()).toBe(false);
    checker.setAutoApprove(true);
    expect(checker.getAutoApprove()).toBe(true);
  });
});
