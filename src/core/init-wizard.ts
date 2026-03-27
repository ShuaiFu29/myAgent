/**
 * 初始化向导
 *
 * 首次使用时引导用户完成 Provider 选择、API Key 配置、项目 MEMORY.md 初始化等设置。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as readline from 'node:readline';
import { BUILTIN_PROVIDERS, savePersistedConfig, loadPersistedConfig } from './config.js';
import type { MemoryManager } from './memory.js';

const CONFIG_DIR = path.join(os.homedir(), '.my-claude-code');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export interface InitResult {
  provider: string;
  model: string;
  apiKey: string;
  baseURL: string;
  memoryCreated: boolean;
}

export interface InitWizardOptions {
  workingDir: string;
  memoryManager?: MemoryManager;
  /** 自定义 readline 接口（测试用） */
  rl?: readline.Interface;
}

export class InitWizard {
  private memoryManager?: MemoryManager;
  private rl?: readline.Interface;
  private ownsRl = false;

  constructor(options: InitWizardOptions) {
    this.memoryManager = options.memoryManager;
    this.rl = options.rl;
  }

  /**
   * 检查是否需要初始化
   * 条件：无配置文件 且 无环境变量中的 API Key
   */
  static needsInit(): boolean {
    // 有环境变量中的 API Key → 不需要初始化
    if (process.env.LLM_API_KEY) {
      return false;
    }

    // 有持久化配置文件 → 检查里面是否有任何 provider 有 apiKey
    try {
      if (fs.existsSync(CONFIG_FILE)) {
        const content = fs.readFileSync(CONFIG_FILE, 'utf-8');
        const config = JSON.parse(content);
        // 如果有任何 provider 配置了 apiKey，就不需要初始化
        if (config.providers) {
          for (const prov of Object.values(config.providers)) {
            if ((prov as { apiKey?: string }).apiKey) {
              return false;
            }
          }
        }
        // 配置文件存在但没有 apiKey → 需要初始化
        return true;
      }
    } catch {
      // 配置文件损坏
    }

    // 无配置文件 → 需要初始化
    return true;
  }

  /** 运行完整初始化向导 */
  async run(): Promise<InitResult> {
    // 如果没有传入 rl，创建一个
    if (!this.rl) {
      this.rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: true,
      });
      this.ownsRl = true;
    }

    try {
      return await this._runWizard();
    } finally {
      if (this.ownsRl && this.rl) {
        this.rl.close();
        this.rl = undefined;
      }
    }
  }

  private async _runWizard(): Promise<InitResult> {
    // 1. 选择 Provider
    const providerNames = Object.keys(BUILTIN_PROVIDERS);
    const providerList = providerNames
      .map((name, i) => {
        const p = BUILTIN_PROVIDERS[name];
        return `  ${i + 1}. ${name} (${p.model})`;
      })
      .join('\n');

    const providerPrompt = `\n选择 LLM Provider:\n${providerList}\n请输入编号 (1-${providerNames.length})`;
    const providerIndex = await this._askNumber(providerPrompt, 1, providerNames.length, 1);
    const provider = providerNames[providerIndex - 1];
    const builtin = BUILTIN_PROVIDERS[provider];

    // 2. API Key（local provider 不需要）
    let apiKey = '';
    if (provider !== 'local') {
      apiKey = await this._ask(`请输入 ${provider} 的 API Key`);
      if (!apiKey.trim()) {
        throw new Error('API Key 不能为空');
      }
      apiKey = apiKey.trim();
    } else {
      apiKey = 'ollama';
    }

    // 3. 确认/修改 Model
    const modelInput = await this._ask(
      `模型名称 (回车使用默认: ${builtin.model})`,
    );
    const model = modelInput.trim() || builtin.model;

    // 4. 是否创建项目 MEMORY.md
    let memoryCreated = false;
    if (this.memoryManager) {
      const createMemory = await this._askYesNo('是否创建项目 MEMORY.md 文件？(y/n)', true);
      if (createMemory) {
        await this.memoryManager.ensureMemoryFiles();
        memoryCreated = true;
      }
    }

    // 5. 保存配置
    const persisted = loadPersistedConfig();
    persisted.provider = provider;
    if (!persisted.providers) persisted.providers = {};
    persisted.providers[provider] = {
      apiKey,
      baseURL: builtin.baseURL,
      model,
    };
    savePersistedConfig(persisted);

    return {
      provider,
      model,
      apiKey,
      baseURL: builtin.baseURL,
      memoryCreated,
    };
  }

  /** 提示用户输入文本 */
  private _ask(question: string): Promise<string> {
    return new Promise((resolve) => {
      this.rl!.question(`  ${question}: `, (answer) => {
        resolve(answer);
      });
    });
  }

  /** 提示用户输入数字 */
  private async _askNumber(
    question: string,
    min: number,
    max: number,
    defaultValue: number,
  ): Promise<number> {
    const answer = await this._ask(`${question} [默认: ${defaultValue}]`);
    const trimmed = answer.trim();
    if (!trimmed) return defaultValue;
    const num = parseInt(trimmed, 10);
    if (isNaN(num) || num < min || num > max) {
      return defaultValue;
    }
    return num;
  }

  /** 提示用户回答 yes/no */
  private async _askYesNo(question: string, defaultYes: boolean): Promise<boolean> {
    const answer = await this._ask(question);
    const trimmed = answer.trim().toLowerCase();
    if (!trimmed) return defaultYes;
    return trimmed === 'y' || trimmed === 'yes' || trimmed === '是';
  }
}
