/**
 * Session 命令处理器
 * /save  /sessions  autoSaveSession
 */

import chalk from 'chalk';
import type { SessionData } from '../../core/session.js';
import type { CommandContext } from './context.js';

/** 处理 /save 命令 */
export async function cmdSave(ctx: CommandContext): Promise<void> {
  if (!ctx.sessionManager || !ctx.contextManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  会话管理未初始化'));
    return;
  }

  const messages = ctx.contextManager.getMessages();
  if (messages.length === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  当前没有对话内容可保存'));
    return;
  }

  let id = ctx.sessionId;
  if (!id) {
    id = ctx.sessionManager.generateId();
    ctx.setSessionId(id);
  }

  const sessionData: SessionData = {
    id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    workingDir: process.cwd(),
    model: ctx.model ?? 'unknown',
    messageCount: messages.length,
    title: '',
    systemPrompt: ctx.contextManager.getSystemPrompt(),
    messages,
  };

  await ctx.sessionManager.save(sessionData);
  // eslint-disable-next-line no-console
  console.log(chalk.green(`  ✓ 会话已保存 (${id})`));
}

/** 退出时自动保存会话 */
export async function autoSaveSession(ctx: CommandContext): Promise<void> {
  if (!ctx.sessionManager || !ctx.contextManager) return;

  const messages = ctx.contextManager.getMessages();
  if (messages.length === 0) return;

  try {
    let id = ctx.sessionId;
    if (!id) {
      id = ctx.sessionManager.generateId();
      ctx.setSessionId(id);
    }

    const sessionData: SessionData = {
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      workingDir: process.cwd(),
      model: ctx.model ?? 'unknown',
      messageCount: messages.length,
      title: '',
      systemPrompt: ctx.contextManager.getSystemPrompt(),
      messages,
    };

    await ctx.sessionManager.save(sessionData);
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  会话已自动保存 (${id})`));
  } catch {
    // 自动保存失败不阻塞退出
  }
}

/** 处理 /sessions 命令 */
export async function cmdListSessions(ctx: CommandContext): Promise<void> {
  if (!ctx.sessionManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  会话管理未初始化'));
    return;
  }

  const sessions = await ctx.sessionManager.list(10);
  if (sessions.length === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  暂无保存的会话'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan('  最近会话:')}`);
  for (const session of sessions) {
    const date = new Date(session.updatedAt).toLocaleDateString('zh-CN');
    const time = new Date(session.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const isCurrent = session.id === ctx.sessionId;
    const prefix = isCurrent ? chalk.green('  ▸ ') : '    ';
    // eslint-disable-next-line no-console
    console.log(
      `${prefix}${chalk.dim(`${date} ${time}`)} ${session.title} ${chalk.dim(`(${session.messageCount}条, ${session.model})`)}`,
    );
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim(session.id)}`);
  }
  // eslint-disable-next-line no-console
  console.log(chalk.dim(`\n  使用 ${chalk.cyan('--resume')} 或 ${chalk.cyan('--resume <id>')} 恢复会话`));
  // eslint-disable-next-line no-console
  console.log();
}
