/**
 * InitWizard 单元测试
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as readline from 'node:readline';
import { Readable, Writable } from 'node:stream';
import { InitWizard } from '../../../src/core/init-wizard.js';

// Mock fs 模块
vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  return {
    ...actual,
    existsSync: vi.fn().mockReturnValue(false),
    readFileSync: vi.fn().mockReturnValue('{}'),
    mkdirSync: vi.fn().mockReturnValue(undefined),
    writeFileSync: vi.fn().mockReturnValue(undefined),
  };
});

describe('InitWizard', () => {
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    vi.mocked(fs.existsSync).mockReturnValue(false);
    vi.mocked(fs.readFileSync).mockReturnValue('{}');
    vi.mocked(fs.mkdirSync).mockReturnValue(undefined);
    vi.mocked(fs.writeFileSync).mockReturnValue(undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.clearAllMocks();
  });

  /** 创建 mock readline，按顺序回答问题 */
  function createMockRL(answers: string[]): readline.Interface {
    let answerIndex = 0;
    const input = new Readable({ read() {} });
    const output = new Writable({ write(_chunk, _enc, cb) { cb(); } });

    const rl = readline.createInterface({ input, output, terminal: false });

    // Mock question 方法
    vi.spyOn(rl, 'question').mockImplementation(
      (_query: string, callback: (answer: string) => void) => {
        const answer = answers[answerIndex++] ?? '';
        callback(answer);
      },
    );

    return rl;
  }

  describe('needsInit', () => {
    it('有环境变量 API Key 时不需要初始化', () => {
      process.env.LLM_API_KEY = 'sk-test-key';
      expect(InitWizard.needsInit()).toBe(false);
    });

    it('有配置文件且包含 apiKey 时不需要初始化', () => {
      delete process.env.LLM_API_KEY;
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(
        JSON.stringify({
          provider: 'kimi',
          providers: {
            kimi: { apiKey: 'sk-saved-key' },
          },
        }),
      );
      expect(InitWizard.needsInit()).toBe(false);
    });

    it('无配置文件且无环境变量时需要初始化', () => {
      delete process.env.LLM_API_KEY;
      vi.mocked(fs.existsSync).mockReturnValue(false);
      expect(InitWizard.needsInit()).toBe(true);
    });

    it('配置文件存在但无 apiKey 时需要初始化', () => {
      delete process.env.LLM_API_KEY;
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue(
        JSON.stringify({
          provider: 'kimi',
          providers: {
            kimi: { baseURL: 'https://api.moonshot.cn/v1' },
          },
        }),
      );
      expect(InitWizard.needsInit()).toBe(true);
    });

    it('配置文件损坏时需要初始化', () => {
      delete process.env.LLM_API_KEY;
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.readFileSync).mockReturnValue('invalid json{{{');
      expect(InitWizard.needsInit()).toBe(true);
    });
  });

  describe('run', () => {
    it('向导生成正确配置 — 选择 kimi', async () => {
      const rl = createMockRL([
        '1',              // 选择 kimi (编号 1)
        'sk-test-api-key', // API Key
        '',               // 默认模型
        'y',              // 创建 MEMORY.md
      ]);

      const memoryManager = {
        ensureMemoryFiles: vi.fn().mockResolvedValue(undefined),
      };

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        memoryManager: memoryManager as any,
        rl,
      });

      const result = await wizard.run();

      expect(result.provider).toBe('kimi');
      expect(result.model).toBe('moonshot-v1-32k');
      expect(result.apiKey).toBe('sk-test-api-key');
      expect(result.baseURL).toBe('https://api.moonshot.cn/v1');
      expect(result.memoryCreated).toBe(true);
      expect(memoryManager.ensureMemoryFiles).toHaveBeenCalled();
      expect(fs.mkdirSync).toHaveBeenCalled();
      expect(fs.writeFileSync).toHaveBeenCalled();
    });

    it('选择 deepseek 并自定义模型', async () => {
      const rl = createMockRL([
        '2',                     // 选择 deepseek (编号 2)
        'sk-deepseek-key',       // API Key
        'deepseek-reasoner',     // 自定义模型
        'n',                     // 不创建 MEMORY.md
      ]);

      const memoryManager = {
        ensureMemoryFiles: vi.fn().mockResolvedValue(undefined),
      };

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        memoryManager: memoryManager as any,
        rl,
      });

      const result = await wizard.run();

      expect(result.provider).toBe('deepseek');
      expect(result.model).toBe('deepseek-reasoner');
      expect(result.apiKey).toBe('sk-deepseek-key');
      expect(result.memoryCreated).toBe(false);
      expect(memoryManager.ensureMemoryFiles).not.toHaveBeenCalled();
    });

    it('选择 local Provider 跳过 API Key', async () => {
      const rl = createMockRL([
        '5',  // 选择 local (编号 5)
        '',   // 默认模型
        'n',  // 不创建 MEMORY.md
      ]);

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        rl,
      });

      const result = await wizard.run();

      expect(result.provider).toBe('local');
      expect(result.apiKey).toBe('ollama');
      expect(result.model).toBe('llama3');
    });

    it('空 API Key 抛出错误', async () => {
      const rl = createMockRL([
        '1',  // 选择 kimi
        '',   // 空 API Key
      ]);

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        rl,
      });

      await expect(wizard.run()).rejects.toThrow('API Key 不能为空');
    });

    it('API Key 保存到配置文件', async () => {
      const rl = createMockRL([
        '1',
        'sk-my-key',
        '',
        'n',
      ]);

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        rl,
      });

      await wizard.run();

      // 验证写入了配置文件
      expect(fs.writeFileSync).toHaveBeenCalled();
      const writeCall = vi.mocked(fs.writeFileSync).mock.calls[0];
      const writtenContent = JSON.parse(writeCall[1] as string);
      expect(writtenContent.provider).toBe('kimi');
      expect(writtenContent.providers.kimi.apiKey).toBe('sk-my-key');
    });

    it('无效的 Provider 编号时使用默认值', async () => {
      const rl = createMockRL([
        '99',             // 无效编号 → 默认 1 (kimi)
        'sk-key',
        '',
        'n',
      ]);

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        rl,
      });

      const result = await wizard.run();
      expect(result.provider).toBe('kimi');
    });

    it('无 memoryManager 时跳过 MEMORY.md 步骤', async () => {
      const rl = createMockRL([
        '1',
        'sk-key',
        '',
        // 不会被问到 MEMORY.md 问题
      ]);

      const wizard = new InitWizard({
        workingDir: '/tmp/project',
        rl,
        // 不传 memoryManager
      });

      const result = await wizard.run();
      expect(result.memoryCreated).toBe(false);
    });
  });
});
