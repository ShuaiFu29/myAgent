/**
 * Conversation / Init 命令处理器
 * /conv  /init  _saveConversation
 */

import chalk from 'chalk';
import type { CommandContext } from './context.js';

/** 内部：保存命名对话 */
export async function saveConversation(ctx: CommandContext, name: string): Promise<void> {
  if (!ctx.conversationManager || !ctx.contextManager) return;

  try {
    const messages = ctx.contextManager.getMessages();
    await ctx.conversationManager.save(name, {
      name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      workingDir: process.cwd(),
      model: ctx.model ?? 'unknown',
      messageCount: messages.length,
      systemPrompt: ctx.contextManager.getSystemPrompt(),
      messages,
    });
    ctx.setConversationName(name);
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 对话已保存为「${name}」(${messages.length} 条消息)`));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 保存失败: ${(error as Error).message}`));
  }
}

/** 处理 /conv 命令 */
export async function cmdConversation(ctx: CommandContext, args: string[]): Promise<void> {
  if (!ctx.conversationManager || !ctx.contextManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  对话管理未初始化'));
    return;
  }

  const subCmd = args[0]?.trim().toLowerCase();

  if (!subCmd || subCmd === 'list') {
    const list = await ctx.conversationManager.list();
    if (list.length === 0) {
      // eslint-disable-next-line no-console
      console.log(chalk.dim('\n  暂无已保存的命名对话'));
      const curLabel = ctx.conversationName ? `「${ctx.conversationName}」` : '(未命名)';
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`  当前: ${curLabel}\n`));
      return;
    }

    // eslint-disable-next-line no-console
    console.log(`\n${chalk.bold.cyan('  命名对话:')}`);
    for (const conv of list) {
      const date = new Date(conv.updatedAt).toLocaleDateString('zh-CN');
      const isCurrent = conv.name === ctx.conversationName;
      const prefix = isCurrent ? chalk.green('  ▸ ') : '    ';
      // eslint-disable-next-line no-console
      console.log(
        `${prefix}${chalk.bold(conv.name.padEnd(20))} ${chalk.dim(date)} ${chalk.dim(`${conv.messageCount}条`)} ${chalk.dim(conv.model)} ${chalk.dim(`"${conv.preview}"`)}`
      );
    }
    const curLabel = ctx.conversationName ? `「${ctx.conversationName}」` : '(未命名)';
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`\n  当前: ${curLabel}\n`));
    return;
  }

  if (subCmd === 'save') {
    const name = args[1]?.trim() ?? ctx.conversationName;
    if (!name) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /conv save <名称>'));
      return;
    }
    await saveConversation(ctx, name);
    return;
  }

  if (subCmd === 'new') {
    const name = args[1]?.trim();
    if (!name) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /conv new <名称>'));
      return;
    }

    if (ctx.conversationName && ctx.contextManager.getMessages().length > 0) {
      await saveConversation(ctx, ctx.conversationName);
    }

    ctx.contextManager.clear();
    ctx.setConversationName(name);
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已创建新对话「${name}」`));
    return;
  }

  if (subCmd === 'switch') {
    const name = args[1]?.trim();
    if (!name) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /conv switch <名称>'));
      return;
    }

    const data = await ctx.conversationManager.load(name);
    if (!data) {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  ❌ 对话「${name}」不存在`));
      return;
    }

    if (ctx.conversationName && ctx.contextManager.getMessages().length > 0) {
      await saveConversation(ctx, ctx.conversationName);
    }

    ctx.contextManager.replaceMessages(data.messages);
    ctx.setConversationName(name);
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已切换到「${name}」(${data.messageCount} 条消息)`));
    return;
  }

  if (subCmd === 'inject') {
    const name = args[1]?.trim();
    if (!name) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /conv inject <名称>'));
      return;
    }

    const context = await ctx.conversationManager.extractContext(name, 'recent', 10);
    if (!context) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow(`  ⚠ 对话「${name}」为空或不存在`));
      return;
    }

    ctx.contextManager.addMessage({ role: 'user', content: context });
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已注入「${name}」的最近上下文作为参考`));
    return;
  }

  if (subCmd === 'delete') {
    const name = args[1]?.trim();
    if (!name) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /conv delete <名称>'));
      return;
    }

    const removed = await ctx.conversationManager.remove(name);
    if (removed) {
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 已删除对话「${name}」`));
      if (ctx.conversationName === name) {
        ctx.setConversationName('');
      }
    } else {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow(`  ⚠ 对话「${name}」不存在`));
    }
    return;
  }

  // eslint-disable-next-line no-console
  console.log(chalk.red(`  未知子命令: ${subCmd}`));
  // eslint-disable-next-line no-console
  console.log(chalk.dim('  可用: list, new, save, switch, inject, delete'));
}

/** 处理 /init 命令 */
export async function cmdInit(ctx: CommandContext): Promise<void> {
  if (!ctx.initWizard) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  初始化向导未配置'));
    return;
  }

  try {
    // eslint-disable-next-line no-console
    console.log(chalk.bold.cyan('\n  🔧 初始化向导\n'));
    const result = await ctx.initWizard.run();
    // eslint-disable-next-line no-console
    console.log(chalk.green(`\n  ✓ 配置完成！`));
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('Provider:')} ${result.provider}`);
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('Model:')}    ${result.model}`);
    if (result.memoryCreated) {
      // eslint-disable-next-line no-console
      console.log(`    ${chalk.dim('MEMORY.md:')} 已创建`);
    }
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  请重启程序以应用新配置\n'));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 初始化失败: ${(error as Error).message}`));
  }
}
