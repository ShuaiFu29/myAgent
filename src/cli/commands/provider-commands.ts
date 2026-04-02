/**
 * Provider / Model / Export / Import 命令处理器
 * /provider  /model  /export  /import
 */

import chalk from 'chalk';
import { listAvailableProviders, loadPersistedConfig, savePersistedConfig } from '../../core/config.js';
import { getModelContextConfig } from '../../core/model-context-limits.js';
import type { CommandContext } from './context.js';

/** 处理 /provider 命令 */
export async function cmdProvider(ctx: CommandContext, args: string[]): Promise<void> {
  const subCmd = args[0]?.trim();

  if (!subCmd) {
    // 无参数：列出所有可用 Provider
    const providers = listAvailableProviders();
    const persisted = loadPersistedConfig();
    const currentProvider = persisted.provider ?? 'kimi';

    // eslint-disable-next-line no-console
    console.log(`\n${chalk.bold.cyan('  可用 Provider:')}`);
    for (const p of providers) {
      const isCurrent = p.name === currentProvider;
      const prefix = isCurrent ? chalk.green('  ▸ ') : '    ';
      const badge = isCurrent ? chalk.green(' (当前)') : '';
      // eslint-disable-next-line no-console
      console.log(
        `${prefix}${chalk.bold(p.name)}${badge}  ${chalk.dim(p.model)}  ${chalk.dim(p.baseURL)}`,
      );
    }
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`\n  使用 ${chalk.cyan('/provider <名称>')} 切换 Provider`));
    // eslint-disable-next-line no-console
    console.log();
    return;
  }

  // 有参数：切换到指定 Provider
  const providerName = subCmd.toLowerCase();
  const providers = listAvailableProviders();
  const found = providers.find((p) => p.name === providerName);

  if (!found) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 未知 Provider: ${providerName}`));
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  可用: ${providers.map((p) => p.name).join(', ')}`));
    return;
  }

  if (!ctx.onProviderSwitch) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  Provider 切换未初始化'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(chalk.dim(`  正在切换到 ${providerName}...`));

  try {
    const result = await ctx.onProviderSwitch(providerName);
    if (result) {
      ctx.setAgentLoop(result.agentLoop);
      ctx.setModel(result.model);

      // 持久化选择
      const persisted = loadPersistedConfig();
      persisted.provider = providerName;
      savePersistedConfig(persisted);

      const ctxConfig = getModelContextConfig(result.model);
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 已切换到 ${chalk.bold(providerName)} (${result.model})`));
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`    上下文窗口: ${ctxConfig.maxContextTokens.toLocaleString()} tokens → maxTokens=${ctxConfig.defaultMaxTokens.toLocaleString()}`));
    } else {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  ❌ 切换失败: 缺少 API Key 或配置不完整`));
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`  请设置环境变量 LLM_API_KEY 或在 ~/.my-agent/config.json 中配置`));
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 切换失败: ${(error as Error).message}`));
  }
}

/** 处理 /model 命令 */
export async function cmdModel(ctx: CommandContext, args: string[]): Promise<void> {
  const modelName = args[0]?.trim();

  if (!modelName) {
    // eslint-disable-next-line no-console
    console.log(chalk.bold.cyan('\n  当前模型:') + ' ' + chalk.white(ctx.model ?? '未知'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  用法: /model <模型名称>'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  示例: /model gpt-4o  /model moonshot-v1-128k  /model deepseek-chat\n'));
    return;
  }

  if (!ctx.onModelSwitch) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  模型切换未初始化'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(chalk.dim(`  正在切换到模型 ${modelName}...`));

  try {
    const newAgentLoop = await ctx.onModelSwitch(modelName);
    if (newAgentLoop) {
      ctx.setAgentLoop(newAgentLoop);
      ctx.setModel(modelName);
      const ctxConfig = getModelContextConfig(modelName);
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 已切换到模型: ${chalk.bold(modelName)}`));
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`    上下文窗口: ${ctxConfig.maxContextTokens.toLocaleString()} tokens → maxTokens=${ctxConfig.defaultMaxTokens.toLocaleString()}\n`));
    } else {
      // eslint-disable-next-line no-console
      console.log(chalk.red('  ❌ 切换失败'));
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 切换失败: ${(error as Error).message}`));
  }
}

/** 处理 /export 命令 */
export async function cmdExport(ctx: CommandContext, args: string[]): Promise<void> {
  if (!ctx.contextManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  上下文管理器未初始化'));
    return;
  }

  const messages = ctx.contextManager.getMessages();
  if (messages.length === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  当前没有对话内容可导出'));
    return;
  }

  const fileName = args[0]?.trim() || `conversation-${Date.now()}.md`;
  const nodePath = await import('node:path');
  const fs = await import('node:fs/promises');

  const outputPath = nodePath.default.isAbsolute(fileName)
    ? fileName
    : nodePath.default.resolve(process.cwd(), fileName);

  // ── 机器可读元数据块（用于 /import 无损恢复） ──────────────────────────
  const meta = {
    version: 1,
    exportedAt: new Date().toISOString(),
    workingDir: process.cwd(),
    model: ctx.model ?? 'unknown',
    messageCount: messages.length,
  };
  const metaJson = JSON.stringify(meta, null, 2);

  // 将 messages 序列化到隐藏 JSON 块，base64 编码避免 Markdown 渲染问题
  const messagesJson = Buffer.from(JSON.stringify(messages), 'utf-8').toString('base64');

  const lines: string[] = [
    `# 对话导出`,
    ``,
    `<!-- EXPORT_META`,
    metaJson,
    `-->`,
    ``,
    `<!-- EXPORT_MESSAGES_BASE64`,
    messagesJson,
    `-->`,
    ``,
    `> 导出时间：${new Date().toLocaleString('zh-CN')}`,
    `> 工作目录：${process.cwd()}`,
    `> 模型：${ctx.model ?? 'unknown'}`,
    `> 消息数：${messages.length}`,
    ``,
    `---`,
    ``,
  ];

  let turnIndex = 0;
  for (const msg of messages) {
    if (msg.role === 'system') continue;

    if (msg.role === 'user') {
      turnIndex++;
      lines.push(`## 🧑 用户 (轮次 ${turnIndex})`);
      lines.push(``);
    } else if (msg.role === 'assistant') {
      lines.push(`## ✦ 助手`);
      lines.push(``);
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        for (const tc of msg.tool_calls) {
          lines.push(`> **工具调用** \`${tc.function.name}\``);
          lines.push(`> \`\`\`json`);
          try {
            const parsed = JSON.parse(tc.function.arguments);
            for (const l of JSON.stringify(parsed, null, 2).split('\n')) {
              lines.push(`> ${l}`);
            }
          } catch {
            lines.push(`> ${tc.function.arguments}`);
          }
          lines.push(`> \`\`\``);
          lines.push(``);
        }
      }
    } else if (msg.role === 'tool') {
      const toolContent = typeof msg.content === 'string' ? msg.content : '';
      lines.push(`> **工具结果** \`${msg.name ?? msg.tool_call_id ?? ''}\``);
      lines.push(`> \`\`\``);
      for (const l of toolContent.split('\n')) {
        lines.push(`> ${l}`);
      }
      lines.push(`> \`\`\``);
      lines.push(``);
      lines.push(`---`);
      lines.push(``);
      continue;
    } else {
      continue;
    }

    if (typeof msg.content === 'string') {
      lines.push(msg.content);
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === 'text') {
          lines.push(part.text ?? '');
        }
      }
    }

    lines.push(``);
    lines.push(`---`);
    lines.push(``);
  }

  const markdown = lines.join('\n');

  try {
    await fs.mkdir(nodePath.default.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, markdown, 'utf-8');
    const relPath = nodePath.default.relative(process.cwd(), outputPath);
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 对话已导出到: ${chalk.bold(relPath)}`));
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`    共 ${messages.length} 条消息，${(markdown.length / 1024).toFixed(1)} KB`));
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`    使用 ${chalk.cyan('/import ' + relPath)} 可还原此对话\n`));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 导出失败: ${(error as Error).message}`));
  }
}

/** 处理 /import 命令 */
export async function cmdImport(ctx: CommandContext, args: string[]): Promise<void> {
  if (!ctx.contextManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  上下文管理器未初始化'));
    return;
  }

  const fileName = args[0]?.trim();
  if (!fileName) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  用法: /import <文件路径>'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  示例: /import conversation-1234567890.md'));
    return;
  }

  const nodePath = await import('node:path');
  const fs = await import('node:fs/promises');

  const filePath = nodePath.default.isAbsolute(fileName)
    ? fileName
    : nodePath.default.resolve(process.cwd(), fileName);

  let content: string;
  try {
    content = await fs.readFile(filePath, 'utf-8');
  } catch {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 无法读取文件: ${fileName}`));
    return;
  }

  // ── 优先使用机器可读的 base64 编码消息块 ─────────────────────────────
  const b64Match = content.match(/<!--\s*EXPORT_MESSAGES_BASE64\s*\n([\s\S]+?)\n-->/);
  if (b64Match) {
    try {
      const decoded = Buffer.from(b64Match[1].trim(), 'base64').toString('utf-8');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const imported: any[] = JSON.parse(decoded);

      // 询问是否追加或替换
      const currentCount = ctx.contextManager.getMessages().length;

      // 提取元信息用于展示
      const metaMatch = content.match(/<!--\s*EXPORT_META\s*\n([\s\S]+?)\n-->/);
      let metaInfo = '';
      if (metaMatch) {
        try {
          const meta = JSON.parse(metaMatch[1]);
          const exportDate = new Date(meta.exportedAt).toLocaleString('zh-CN');
          metaInfo = chalk.dim(`    来自: ${meta.model}，导出于 ${exportDate}`);
        } catch { /* 忽略解析失败 */ }
      }

      if (currentCount > 0) {
        // 有现有对话时追加到末尾
        for (const msg of imported) {
          ctx.contextManager.addMessage(msg);
        }
        // eslint-disable-next-line no-console
        console.log(chalk.green(`  ✓ 已追加 ${imported.length} 条消息（当前共 ${currentCount + imported.length} 条）`));
      } else {
        // 空对话时直接替换
        ctx.contextManager.replaceMessages(imported);
        // eslint-disable-next-line no-console
        console.log(chalk.green(`  ✓ 已导入 ${imported.length} 条消息`));
      }
      if (metaInfo) {
        // eslint-disable-next-line no-console
        console.log(metaInfo);
      }
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`    文件: ${nodePath.default.relative(process.cwd(), filePath)}\n`));
      return;
    } catch {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  ⚠ 元数据解析失败，尝试按 Markdown 文本解析...'));
    }
  }

  // ── Fallback：按 Markdown 文本解析（人工编辑过的文件） ──────────────────
  // eslint-disable-next-line no-console
  console.log(chalk.dim('  解析 Markdown 格式的对话...'));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parsedMessages: any[] = [];
  // 按 "## 🧑 用户" 和 "## ✦ 助手" 分块
  const sections = content.split(/^## /m).slice(1); // 去掉第一个空块
  for (const section of sections) {
    const firstLine = section.split('\n')[0].trim();
    const body = section.split('\n').slice(1).join('\n').trim();
    // 去掉末尾 "---" 分隔线
    const cleanBody = body.replace(/\n?---\s*$/, '').trim();

    if (firstLine.startsWith('🧑 用户')) {
      parsedMessages.push({ role: 'user', content: cleanBody });
    } else if (firstLine.startsWith('✦ 助手')) {
      parsedMessages.push({ role: 'assistant', content: cleanBody });
    }
  }

  if (parsedMessages.length === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.red('  ❌ 未能从文件中解析出对话内容'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('    请确保文件是由 /export 命令导出的 Markdown 格式'));
    return;
  }

  const currentCount = ctx.contextManager.getMessages().length;
  if (currentCount > 0) {
    for (const msg of parsedMessages) {
      ctx.contextManager.addMessage(msg);
    }
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已追加 ${parsedMessages.length} 条消息（当前共 ${currentCount + parsedMessages.length} 条）`));
  } else {
    ctx.contextManager.replaceMessages(parsedMessages);
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已导入 ${parsedMessages.length} 条消息（Markdown 文本模式）`));
  }
  // eslint-disable-next-line no-console
  console.log(chalk.dim(`    文件: ${nodePath.default.relative(process.cwd(), filePath)}\n`));
}
