/* eslint-disable no-console */
/**
 * 插件系统 (Plugin System)
 *
 * 支持从 ~/.my-agent/plugins/ 目录加载自定义插件。
 * 每个插件是一个独立的目录，包含 manifest.json 描述文件和 ESM 入口模块。
 *
 * 插件可以：
 * 1. 注册自定义工具 (tools)
 * 2. 注册命令钩子 (hooks)
 * 3. 提供自定义 Prompt 片段 (prompts)
 *
 * 目录结构示例:
 *   ~/.my-agent/plugins/
 *     my-plugin/
 *       manifest.json   ← 插件元信息
 *       index.js         ← ESM 入口
 *
 * manifest.json 格式:
 * {
 *   "name": "my-plugin",
 *   "version": "1.0.0",
 *   "description": "A custom plugin",
 *   "entry": "index.js",
 *   "permissions": ["file:read", "file:write"]
 * }
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { z } from 'zod';
import type { Tool, ToolExecuteResult, JsonSchema } from './types.js';
import { PermissionLevel } from './types.js';
import type { ToolRegistry } from '../tools/registry.js';
import { getLogger, type StructuredLogger } from './structured-logger.js';

// ── 常量 ──────────────────────────────────────────────────────

const PLUGINS_DIR = path.join(os.homedir(), '.my-agent', 'plugins');

// ── Schema ─────────────────────────────────────────────────────

/** 插件清单 Schema */
const PluginManifestSchema = z.object({
  name: z.string().min(1, '插件名称不能为空').regex(
    /^[a-z0-9_-]+$/,
    '插件名称只能包含小写字母、数字、连字符和下划线',
  ),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, '版本号必须是 semver 格式 (x.y.z)'),
  description: z.string().optional(),
  entry: z.string().min(1, '入口文件不能为空').default('index.js'),
  permissions: z.array(z.string()).optional(),
  /** 插件提供的工具定义（静态声明模式，不需要 JS 入口） */
  tools: z.array(z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    parameters: z.record(z.unknown()).optional(),
    permissionLevel: z.enum(['safe', 'moderate', 'dangerous']).optional(),
    /** Shell 命令模板，使用 {{param}} 插值 */
    command: z.string().optional(),
  })).optional(),
  /** 自定义 Prompt 片段（注入到 System Prompt） */
  systemPrompt: z.string().optional(),
});

type PluginManifest = z.infer<typeof PluginManifestSchema>;

// ── 插件接口 ──────────────────────────────────────────────────

/** 插件模块导出的接口 */
export interface PluginModule {
  /** 插件激活时调用 */
  activate?: (context: PluginContext) => Promise<void> | void;
  /** 插件停用时调用 */
  deactivate?: () => Promise<void> | void;
}

/** 提供给插件的上下文 API */
export interface PluginContext {
  /** 注册一个工具 */
  registerTool(tool: Tool): void;
  /** 获取插件数据目录（持久存储） */
  getDataDir(): string;
  /** 日志记录 */
  log: {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
  /** 当前工作目录 */
  workingDir: string;
}

/** 已加载插件的元数据 */
export interface LoadedPlugin {
  /** 插件名称 */
  name: string;
  /** 版本号 */
  version: string;
  /** 描述 */
  description?: string;
  /** 插件目录路径 */
  path: string;
  /** 加载状态 */
  status: 'active' | 'error' | 'disabled';
  /** 提供的工具名称列表 */
  tools: string[];
  /** 自定义 System Prompt 片段 */
  systemPrompt?: string;
  /** 错误信息（当 status='error' 时） */
  error?: string;
  /** 模块实例（用于 deactivate） */
  module?: PluginModule;
}

// ── 插件管理器 ─────────────────────────────────────────────────

export class PluginManager {
  private plugins: Map<string, LoadedPlugin> = new Map();
  private toolRegistry: ToolRegistry;
  private workingDir: string;
  private logger: StructuredLogger;

  constructor(options: { toolRegistry: ToolRegistry; workingDir: string }) {
    this.toolRegistry = options.toolRegistry;
    this.workingDir = options.workingDir;
    this.logger = getLogger('PluginManager');
  }

  /**
   * 从插件目录发现并加载所有插件
   * @returns 加载的插件列表
   */
  async loadAll(): Promise<LoadedPlugin[]> {
    // 确保插件目录存在
    if (!fs.existsSync(PLUGINS_DIR)) {
      fs.mkdirSync(PLUGINS_DIR, { recursive: true });
      return [];
    }

    const entries = fs.readdirSync(PLUGINS_DIR, { withFileTypes: true });
    const results: LoadedPlugin[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const pluginDir = path.join(PLUGINS_DIR, entry.name);
      try {
        const plugin = await this.loadPlugin(pluginDir);
        results.push(plugin);
      } catch (error) {
        const errorPlugin: LoadedPlugin = {
          name: entry.name,
          version: '0.0.0',
          path: pluginDir,
          status: 'error',
          tools: [],
          error: (error as Error).message,
        };
        this.plugins.set(entry.name, errorPlugin);
        results.push(errorPlugin);
        this.logger.warn(`插件 ${entry.name} 加载失败: ${(error as Error).message}`);
      }
    }

    return results;
  }

  /**
   * 加载单个插件
   */
  async loadPlugin(pluginDir: string): Promise<LoadedPlugin> {
    // 1. 读取 manifest.json
    const manifestPath = path.join(pluginDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`缺少 manifest.json 文件`);
    }

    const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    const parseResult = PluginManifestSchema.safeParse(rawManifest);
    if (!parseResult.success) {
      const issues = parseResult.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      throw new Error(`manifest.json 格式错误: ${issues}`);
    }
    const manifest = parseResult.data;

    // 2. 检查是否重复加载
    if (this.plugins.has(manifest.name)) {
      throw new Error(`插件 "${manifest.name}" 已加载`);
    }

    const registeredTools: string[] = [];
    const pluginDataDir = path.join(pluginDir, '.data');

    // 3. 创建插件上下文
    const context: PluginContext = {
      registerTool: (tool: Tool) => {
        // 给工具名添加插件前缀以避免冲突
        const prefixedName = `plugin__${manifest.name}__${tool.name}`;
        const wrappedTool: Tool = {
          ...tool,
          name: prefixedName,
          description: `[Plugin: ${manifest.name}] ${tool.description}`,
        };
        this.toolRegistry.register(wrappedTool);
        registeredTools.push(prefixedName);
        this.logger.info(`插件 ${manifest.name}: 注册工具 ${prefixedName}`);
      },
      getDataDir: () => {
        if (!fs.existsSync(pluginDataDir)) {
          fs.mkdirSync(pluginDataDir, { recursive: true });
        }
        return pluginDataDir;
      },
      log: {
        info: (msg: string) => this.logger.info(`[${manifest.name}] ${msg}`),
        warn: (msg: string) => this.logger.warn(`[${manifest.name}] ${msg}`),
        error: (msg: string) => this.logger.error(`[${manifest.name}] ${msg}`),
      },
      workingDir: this.workingDir,
    };

    // 4. 处理静态工具声明 (manifest.tools)
    if (manifest.tools && manifest.tools.length > 0) {
      for (const toolDef of manifest.tools) {
        const tool = this.createToolFromManifest(manifest.name, toolDef);
        context.registerTool(tool);
      }
    }

    // 5. 加载 JS 入口模块（如果存在）
    let pluginModule: PluginModule | undefined;
    const entryPath = path.join(pluginDir, manifest.entry);
    if (fs.existsSync(entryPath)) {
      try {
        const imported = await import(`file://${entryPath}`);
        pluginModule = imported.default ?? imported;

        if (pluginModule?.activate) {
          await pluginModule.activate(context);
        }
      } catch (error) {
        throw new Error(`入口模块加载失败: ${(error as Error).message}`);
      }
    }

    // 6. 构建已加载插件记录
    const loaded: LoadedPlugin = {
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      path: pluginDir,
      status: 'active',
      tools: registeredTools,
      systemPrompt: manifest.systemPrompt,
      module: pluginModule,
    };

    this.plugins.set(manifest.name, loaded);
    this.logger.info(`插件 ${manifest.name} v${manifest.version} 加载成功 (${registeredTools.length} 个工具)`);

    return loaded;
  }

  /**
   * 卸载所有插件
   */
  async unloadAll(): Promise<void> {
    for (const [name, plugin] of this.plugins) {
      try {
        if (plugin.module?.deactivate) {
          await plugin.module.deactivate();
        }
        this.logger.info(`插件 ${name} 已停用`);
      } catch (error) {
        this.logger.warn(`插件 ${name} 停用出错: ${(error as Error).message}`);
      }
    }
    this.plugins.clear();
  }

  /**
   * 获取所有已加载的插件信息
   */
  getLoadedPlugins(): LoadedPlugin[] {
    return Array.from(this.plugins.values());
  }

  /**
   * 获取所有插件提供的 System Prompt 片段
   */
  getPluginSystemPrompts(): string[] {
    const prompts: string[] = [];
    for (const plugin of this.plugins.values()) {
      if (plugin.status === 'active' && plugin.systemPrompt) {
        prompts.push(plugin.systemPrompt);
      }
    }
    return prompts;
  }

  /**
   * 获取插件目录路径
   */
  getPluginsDir(): string {
    return PLUGINS_DIR;
  }

  /**
   * 初始化插件目录并创建示例插件
   */
  async initPluginsDir(): Promise<string> {
    fs.mkdirSync(PLUGINS_DIR, { recursive: true });

    // 创建示例插件
    const exampleDir = path.join(PLUGINS_DIR, 'example-plugin');
    if (!fs.existsSync(exampleDir)) {
      fs.mkdirSync(exampleDir, { recursive: true });

      const manifest = {
        name: 'example-plugin',
        version: '1.0.0',
        description: '示例插件 — 展示如何创建自定义工具',
        entry: 'index.js',
        tools: [
          {
            name: 'hello',
            description: '一个简单的示例工具，返回问候语',
            parameters: {
              type: 'object',
              properties: {
                name: {
                  type: 'string',
                  description: '要问候的名字',
                },
              },
              required: ['name'],
            },
            permissionLevel: 'safe',
          },
        ],
        systemPrompt: '你有一个 example-plugin 提供的 hello 工具可以使用。',
      };

      fs.writeFileSync(
        path.join(exampleDir, 'manifest.json'),
        JSON.stringify(manifest, null, 2),
        'utf-8',
      );

      const indexJs = `
/**
 * 示例插件入口
 *
 * 导出 activate/deactivate 生命周期函数。
 * 也可以在 activate 中通过 context.registerTool() 动态注册工具。
 */

export function activate(context) {
  context.log.info('示例插件已激活');

  // 动态注册工具的示例（也可以在 manifest.json 的 tools 中静态声明）
  // context.registerTool({
  //   name: 'custom_tool',
  //   description: '自定义工具',
  //   parameters: { type: 'object', properties: {} },
  //   permissionLevel: 'safe',
  //   execute: async (params) => {
  //     return { success: true, content: 'Hello from custom tool!' };
  //   },
  // });
}

export function deactivate() {
  // 清理资源
}
`.trimStart();

      fs.writeFileSync(path.join(exampleDir, 'index.js'), indexJs, 'utf-8');
    }

    return PLUGINS_DIR;
  }

  // ── 内部方法 ─────────────────────────────────────────────────────

  /** 从 manifest 工具声明创建 Tool 实例 */
  private createToolFromManifest(
    pluginName: string,
    toolDef: NonNullable<PluginManifest['tools']>[number],
  ): Tool {
    const permissionLevel = this.parsePermissionLevel(toolDef.permissionLevel);

    const execute = async (params: Record<string, unknown>): Promise<ToolExecuteResult> => {
      if (toolDef.command) {
        // Shell 命令模式：用参数替换模板中的 {{param}}
        return this.executeCommandTemplate(toolDef.command, params);
      }
      // 无命令的工具返回参数信息（占位）
      return {
        success: true,
        content: `Plugin "${pluginName}" tool "${toolDef.name}" executed with params: ${JSON.stringify(params)}`,
      };
    };

    return {
      name: toolDef.name,
      description: toolDef.description,
      parameters: (toolDef.parameters as unknown as JsonSchema) ?? { type: 'object', properties: {} } as JsonSchema,
      permissionLevel,
      execute,
    };
  }

  /** 解析权限级别字符串 */
  private parsePermissionLevel(level?: string): PermissionLevel {
    switch (level) {
      case 'moderate': return PermissionLevel.MODERATE;
      case 'dangerous': return PermissionLevel.DANGEROUS;
      case 'safe':
      default:
        return PermissionLevel.SAFE;
    }
  }

  /** 执行命令模板 */
  private async executeCommandTemplate(
    template: string,
    params: Record<string, unknown>,
  ): Promise<ToolExecuteResult> {
    // 替换 {{param}} 占位符
    let command = template;
    for (const [key, value] of Object.entries(params)) {
      command = command.replace(
        new RegExp(`\\{\\{${key}\\}\\}`, 'g'),
        String(value),
      );
    }

    try {
      const { execSync } = await import('node:child_process');
      const result = execSync(command, {
        cwd: this.workingDir,
        encoding: 'utf-8',
        timeout: 30_000,
      });
      return { success: true, content: result };
    } catch (error) {
      return {
        success: false,
        content: `命令执行失败: ${(error as Error).message}`,
      };
    }
  }
}
