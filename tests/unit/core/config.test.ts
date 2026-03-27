/**
 * config.ts 单元测试
 *
 * 覆盖：loadPersistedConfig / savePersistedConfig / loadConfig /
 *       getActiveProviderConfig / listAvailableProviders / BUILTIN_PROVIDERS
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as path from 'node:path';
import * as os from 'node:os';

// Mock dotenv
vi.mock('dotenv', () => ({
  config: vi.fn(),
}));

// Mock node:fs 模块
const mockExistsSync = vi.fn();
const mockReadFileSync = vi.fn();
const mockMkdirSync = vi.fn();
const mockWriteFileSync = vi.fn();

vi.mock('node:fs', () => ({
  existsSync: (...args: unknown[]) => mockExistsSync(...args),
  readFileSync: (...args: unknown[]) => mockReadFileSync(...args),
  mkdirSync: (...args: unknown[]) => mockMkdirSync(...args),
  writeFileSync: (...args: unknown[]) => mockWriteFileSync(...args),
}));

// 引入被测模块（必须在 mock 之后）
import {
  BUILTIN_PROVIDERS,
  loadPersistedConfig,
  savePersistedConfig,
  listAvailableProviders,
  loadConfig,
  getActiveProviderConfig,
} from '../../../src/core/config.js';

// 保存原始环境变量
const originalEnv = { ...process.env };

describe('config', () => {
  const CONFIG_DIR = path.join(os.homedir(), '.my-claude-code');
  const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

  beforeEach(() => {
    // 重置所有 mock
    vi.clearAllMocks();
    // 清理环境变量
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_MODEL;
    delete process.env.AUTO_APPROVE;
    delete process.env.MAX_ITERATIONS;
  });

  afterEach(() => {
    // 恢复原始环境变量
    process.env = { ...originalEnv };
  });

  describe('BUILTIN_PROVIDERS', () => {
    it('应包含所有预设 Provider', () => {
      expect(BUILTIN_PROVIDERS).toHaveProperty('kimi');
      expect(BUILTIN_PROVIDERS).toHaveProperty('deepseek');
      expect(BUILTIN_PROVIDERS).toHaveProperty('openai');
      expect(BUILTIN_PROVIDERS).toHaveProperty('openai-mini');
      expect(BUILTIN_PROVIDERS).toHaveProperty('local');
    });

    it('每个 Provider 应包含 baseURL 和 model', () => {
      for (const [name, config] of Object.entries(BUILTIN_PROVIDERS)) {
        expect(config.baseURL, `${name} should have baseURL`).toBeTruthy();
        expect(config.model, `${name} should have model`).toBeTruthy();
      }
    });

    it('kimi Provider 配置正确', () => {
      expect(BUILTIN_PROVIDERS.kimi).toEqual({
        baseURL: 'https://api.moonshot.cn/v1',
        model: 'moonshot-v1-32k',
      });
    });

    it('local Provider 应指向 Ollama 默认地址', () => {
      expect(BUILTIN_PROVIDERS.local.baseURL).toBe('http://localhost:11434/v1');
    });
  });

  describe('loadPersistedConfig', () => {
    it('配置文件不存在时返回空对象', () => {
      mockExistsSync.mockReturnValue(false);
      const result = loadPersistedConfig();
      expect(result).toEqual({});
    });

    it('配置文件存在时正确解析', () => {
      const mockConfig = { provider: 'deepseek', autoApprove: true };
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockReturnValue(JSON.stringify(mockConfig));
      const result = loadPersistedConfig();
      expect(result).toEqual(mockConfig);
    });

    it('配置文件损坏时返回空对象', () => {
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockReturnValue('not valid json!!!');
      const result = loadPersistedConfig();
      expect(result).toEqual({});
    });

    it('读取文件异常时返回空对象', () => {
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockImplementation(() => {
        throw new Error('permission denied');
      });
      const result = loadPersistedConfig();
      expect(result).toEqual({});
    });
  });

  describe('savePersistedConfig', () => {
    it('应创建目录并写入配置', () => {
      const config = { provider: 'deepseek' };
      savePersistedConfig(config);

      expect(mockMkdirSync).toHaveBeenCalledWith(CONFIG_DIR, { recursive: true });
      expect(mockWriteFileSync).toHaveBeenCalledWith(
        CONFIG_FILE,
        JSON.stringify(config, null, 2),
        'utf-8',
      );
    });

    it('写入失败时不抛出异常', () => {
      mockMkdirSync.mockImplementation(() => {
        throw new Error('disk full');
      });
      // 不应抛出异常
      expect(() => savePersistedConfig({ provider: 'kimi' })).not.toThrow();
    });
  });

  describe('listAvailableProviders', () => {
    it('应返回所有内置 Provider 列表', () => {
      const list = listAvailableProviders();
      expect(list.length).toBe(9); // 5 个 OpenAI 兼容 + 4 个 Anthropic
      expect(list.map((p) => p.name)).toEqual([
        'kimi',
        'deepseek',
        'openai',
        'openai-mini',
        'local',
        'anthropic',
        'claude-opus',
        'claude-sonnet',
        'claude-haiku',
      ]);
    });

    it('每个条目应包含 name、baseURL、model', () => {
      const list = listAvailableProviders();
      for (const item of list) {
        expect(item).toHaveProperty('name');
        expect(item).toHaveProperty('baseURL');
        expect(item).toHaveProperty('model');
      }
    });
  });

  describe('loadConfig', () => {
    it('无参数时使用默认值', () => {
      mockExistsSync.mockReturnValue(false);
      const config = loadConfig();

      expect(config.provider).toBe('kimi');
      expect(config.autoApprove).toBe(false);
      expect(config.maxIterations).toBe(50);
    });

    it('CLI 参数覆盖默认值', () => {
      mockExistsSync.mockReturnValue(false);
      const config = loadConfig({
        provider: 'deepseek',
        autoApprove: true,
        maxIterations: 100,
      });

      expect(config.provider).toBe('deepseek');
      expect(config.autoApprove).toBe(true);
      expect(config.maxIterations).toBe(100);
    });

    it('环境变量覆盖默认值', () => {
      mockExistsSync.mockReturnValue(false);
      process.env.LLM_API_KEY = 'test-key-123';
      process.env.LLM_BASE_URL = 'https://custom-api.com/v1';
      process.env.LLM_MODEL = 'custom-model';
      process.env.AUTO_APPROVE = 'true';
      process.env.MAX_ITERATIONS = '25';

      const config = loadConfig();

      expect(config.autoApprove).toBe(true);
      expect(config.maxIterations).toBe(25);
      // Provider 配置应被环境变量覆盖
      const pc = config.providers[config.provider];
      expect(pc.apiKey).toBe('test-key-123');
      expect(pc.baseURL).toBe('https://custom-api.com/v1');
      expect(pc.model).toBe('custom-model');
    });

    it('CLI 参数优先于环境变量', () => {
      mockExistsSync.mockReturnValue(false);
      process.env.LLM_API_KEY = 'env-key';
      process.env.LLM_MODEL = 'env-model';

      const config = loadConfig({
        apiKey: 'cli-key',
        model: 'cli-model',
      });

      const pc = config.providers[config.provider];
      expect(pc.apiKey).toBe('cli-key');
      expect(pc.model).toBe('cli-model');
    });

    it('持久化配置被环境变量覆盖', () => {
      const persistedConfig = {
        provider: 'deepseek',
        providers: {
          deepseek: { apiKey: 'persisted-key', model: 'persisted-model' },
        },
      };
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockReturnValue(JSON.stringify(persistedConfig));
      process.env.LLM_API_KEY = 'env-key';

      const config = loadConfig();

      expect(config.provider).toBe('deepseek');
      const pc = config.providers['deepseek'];
      // 环境变量覆盖持久化
      expect(pc.apiKey).toBe('env-key');
    });

    it('解析出的 Provider 配置应包含正确的 baseURL', () => {
      mockExistsSync.mockReturnValue(false);
      const config = loadConfig({ provider: 'openai' });

      const pc = config.providers['openai'];
      expect(pc.baseURL).toBe('https://api.openai.com/v1');
      expect(pc.model).toBe('gpt-4o');
    });
  });

  describe('getActiveProviderConfig', () => {
    it('正常返回 Provider 配置', () => {
      const config = {
        provider: 'test',
        providers: { test: { apiKey: 'key', baseURL: 'https://api.test.com', model: 'test-model' } },
        autoApprove: false,
        maxIterations: 50,
      };

      const pc = getActiveProviderConfig(config);
      expect(pc.apiKey).toBe('key');
      expect(pc.baseURL).toBe('https://api.test.com');
      expect(pc.model).toBe('test-model');
    });

    it('Provider 不存在时抛出异常', () => {
      const config = {
        provider: 'nonexist',
        providers: {},
        autoApprove: false,
        maxIterations: 50,
      };

      expect(() => getActiveProviderConfig(config)).toThrow('未找到 Provider 配置');
    });

    it('API Key 为空时抛出异常', () => {
      const config = {
        provider: 'test',
        providers: { test: { apiKey: '', baseURL: 'https://api.test.com', model: 'test-model' } },
        autoApprove: false,
        maxIterations: 50,
      };

      expect(() => getActiveProviderConfig(config)).toThrow('API Key 未配置');
    });
  });
});
