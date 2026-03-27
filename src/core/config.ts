/**
 * 配置加载与持久化
 *
 * 优先级：CLI 参数 > 环境变量 > 持久化配置文件 > 默认值
 * 配置文件位于 ~/.my-claude-code/config.json
 */

import * as dotenv from 'dotenv';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import type { AppConfig, ProviderConfig } from './types.js';

/** 配置文件目录 */
const CONFIG_DIR = path.join(os.homedir(), '.my-claude-code');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

/** 内置 Provider 预设 */
export const BUILTIN_PROVIDERS: Record<string, Omit<ProviderConfig, 'apiKey'> & { apiKey?: string }> = {
  kimi: {
    baseURL: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-32k',
  },
  deepseek: {
    baseURL: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
  openai: {
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-4o',
  },
  'openai-mini': {
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  local: {
    baseURL: 'http://localhost:11434/v1',
    model: 'llama3',
  },
  // ── Anthropic 原生 Provider ───────────────────────────────────
  anthropic: {
    type: 'anthropic',
    baseURL: 'https://api.anthropic.com',
    model: 'claude-opus-4-5',
  },
  'claude-opus': {
    type: 'anthropic',
    baseURL: 'https://api.anthropic.com',
    model: 'claude-opus-4-5',
  },
  'claude-sonnet': {
    type: 'anthropic',
    baseURL: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-5',
  },
  'claude-haiku': {
    type: 'anthropic',
    baseURL: 'https://api.anthropic.com',
    model: 'claude-haiku-3-5',
  },
};

/** 默认配置 */
const DEFAULT_CONFIG: AppConfig = {
  provider: 'kimi',
  providers: {
    kimi: {
      apiKey: '',
      baseURL: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-32k',
    },
  },
  autoApprove: false,
  maxIterations: 50,
};

export interface CLIOptions {
  provider?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  autoApprove?: boolean;
  maxIterations?: number;
  /** 禁用并发工具执行（默认启用，对弱模型可关闭） */
  noParallelTools?: boolean;
}

/** 持久化配置文件的格式（只存用户显式设置的内容） */
interface PersistedConfig {
  provider?: string;
  providers?: Record<string, Partial<ProviderConfig>>;
  autoApprove?: boolean;
  maxIterations?: number;
  allowParallelTools?: boolean;
}

/**
 * 加载持久化配置文件
 */
export function loadPersistedConfig(): PersistedConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const content = fs.readFileSync(CONFIG_FILE, 'utf-8');
      return JSON.parse(content) as PersistedConfig;
    }
  } catch {
    // 配置文件损坏，忽略
  }
  return {};
}

/**
 * 保存配置到持久化文件
 */
export function savePersistedConfig(config: PersistedConfig): void {
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
  } catch {
    // 保存失败不阻塞
  }
}

/**
 * 根据 provider 名称获取完整的 ProviderConfig
 * 合并内置预设 + 持久化配置 + 环境变量
 */
function resolveProviderConfig(
  providerName: string,
  persisted: PersistedConfig,
  cliOptions: CLIOptions,
): ProviderConfig {
  // 1. 内置预设
  const builtin = BUILTIN_PROVIDERS[providerName];
  const base: ProviderConfig = {
    apiKey: '',
    baseURL: builtin?.baseURL ?? '',
    model: builtin?.model ?? '',
    // 继承预设中的 type（Anthropic 预设会携带 type: 'anthropic'）
    type: builtin?.type,
    enableThinking: builtin?.enableThinking,
    thinkingBudget: builtin?.thinkingBudget,
  };

  // 2. 持久化配置覆盖
  const persistedProvider = persisted.providers?.[providerName];
  if (persistedProvider) {
    if (persistedProvider.apiKey) base.apiKey = persistedProvider.apiKey;
    if (persistedProvider.baseURL) base.baseURL = persistedProvider.baseURL;
    if (persistedProvider.model) base.model = persistedProvider.model;
    if (persistedProvider.type) base.type = persistedProvider.type;
    if (persistedProvider.enableThinking !== undefined)
      base.enableThinking = persistedProvider.enableThinking;
    if (persistedProvider.thinkingBudget !== undefined)
      base.thinkingBudget = persistedProvider.thinkingBudget;
  }

  // 3. 环境变量覆盖
  const envApiKey = process.env.LLM_API_KEY;
  const envBaseURL = process.env.LLM_BASE_URL;
  const envModel = process.env.LLM_MODEL;
  if (envApiKey) base.apiKey = envApiKey;
  if (envBaseURL) base.baseURL = envBaseURL;
  if (envModel) base.model = envModel;

  // 4. CLI 参数覆盖
  if (cliOptions.apiKey) base.apiKey = cliOptions.apiKey;
  if (cliOptions.baseUrl) base.baseURL = cliOptions.baseUrl;
  if (cliOptions.model) base.model = cliOptions.model;

  return base;
}

/**
 * 加载并合并配置
 *
 * @param cliOptions - CLI 传入的选项
 * @returns 合并后的完整配置
 */
export function loadConfig(cliOptions: CLIOptions = {}): AppConfig {
  // 加载 .env 文件
  dotenv.config();

  // 加载持久化配置
  const persisted = loadPersistedConfig();

  // 从环境变量读取全局配置
  const envAutoApprove = process.env.AUTO_APPROVE === 'true';
  const envMaxIterations = process.env.MAX_ITERATIONS
    ? parseInt(process.env.MAX_ITERATIONS, 10)
    : undefined;

  // 确定 provider 名称
  const providerName =
    cliOptions.provider ?? persisted.provider ?? DEFAULT_CONFIG.provider;

  // allowParallelTools: CLI --no-parallel-tools > env > persisted > 默认 true
  const envNoParallel = process.env.NO_PARALLEL_TOOLS === 'true';
  const allowParallelTools = cliOptions.noParallelTools
    ? false
    : envNoParallel
      ? false
      : (persisted.allowParallelTools ?? true);

  // 合并配置
  const config: AppConfig = {
    provider: providerName,
    providers: {},
    autoApprove:
      cliOptions.autoApprove ?? envAutoApprove ?? persisted.autoApprove ?? DEFAULT_CONFIG.autoApprove,
    maxIterations:
      cliOptions.maxIterations ?? envMaxIterations ?? persisted.maxIterations ?? DEFAULT_CONFIG.maxIterations,
    allowParallelTools,
  };

  // 解析当前 provider 的配置
  config.providers[providerName] = resolveProviderConfig(providerName, persisted, cliOptions);

  return config;
}

/** 获取当前激活的 Provider 配置 */
export function getActiveProviderConfig(config: AppConfig) {
  const providerConfig = config.providers[config.provider];
  if (!providerConfig) {
    throw new Error(`未找到 Provider 配置: ${config.provider}`);
  }
  if (!providerConfig.apiKey) {
    throw new Error(
      `API Key 未配置。请设置环境变量 LLM_API_KEY 或通过 --api-key 参数传入。`,
    );
  }
  return providerConfig;
}

/**
 * 列出所有可用的 Provider
 */
export function listAvailableProviders(): Array<{ name: string; baseURL: string; model: string }> {
  return Object.entries(BUILTIN_PROVIDERS).map(([name, config]) => ({
    name,
    baseURL: config.baseURL,
    model: config.model,
  }));
}
