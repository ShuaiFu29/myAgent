/**
 * Session 命令处理器
 *
 * 提供完整的会话管理能力：
 *   /sessions             列出最近会话
 *   /sessions search <q>  搜索会话内容
 *   /sessions info <id>   查看会话详情
 *   /sessions resume <id> 恢复历史会话
 *   /sessions delete <id> 删除指定会话
 *   /sessions stats       查看会话统计
 *   /sessions cleanup     清理旧会话
 *   /save                 保存当前会话
 */

import chalk from 'chalk';
import type { SessionData } from '../../core/session.js';
import { getTextContent } from '../../core/types.js';
import type { CommandContext } from './context.js';

// ── /save ────────────────────────────────────────────────────────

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

// ── /sessions 统一入口 ──────────────────────────────────────────

/**
 * 处理 /sessions 命令（统一路由器）
 *
 * 解析子命令并分派到对应的处理函数。
 */
export async function cmdSessions(ctx: CommandContext, args: string[]): Promise<void> {
  if (!ctx.sessionManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  会话管理未初始化'));
    return;
  }

  const subCmd = args[0]?.toLowerCase();

  switch (subCmd) {
    case 'search':
    case 's':
      await cmdSessionSearch(ctx, args.slice(1));
      break;

    case 'info':
    case 'show':
      await cmdSessionInfo(ctx, args.slice(1));
      break;

    case 'resume':
    case 'r':
      await cmdSessionResume(ctx, args.slice(1));
      break;

    case 'delete':
    case 'del':
    case 'rm':
      await cmdSessionDelete(ctx, args.slice(1));
      break;

    case 'stats':
      await cmdSessionStats(ctx);
      break;

    case 'cleanup':
      await cmdSessionCleanup(ctx, args.slice(1));
      break;

    case 'help':
      printSessionHelp();
      break;

    default:
      // 无子命令或不认识的子命令：列出会话
      await cmdListSessions(ctx);
      break;
  }
}

// ── /sessions (list) ────────────────────────────────────────────

/** 列出最近会话 */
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
  console.log(chalk.dim(`\n  使用 ${chalk.cyan('/sessions help')} 查看更多子命令`));
  // eslint-disable-next-line no-console
  console.log();
}

// ── /sessions search <query> ────────────────────────────────────

async function cmdSessionSearch(ctx: CommandContext, args: string[]): Promise<void> {
  const query = args.join(' ').trim();
  if (!query) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  用法: /sessions search <关键词>'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  示例: /sessions search 登录功能'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(chalk.dim(`  搜索中: "${query}" ...`));

  const results = await ctx.sessionManager!.search({ query, limit: 10 });

  if (results.length === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  未找到匹配的会话'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan(`  搜索结果 (${results.length}):`)}`);

  for (const result of results) {
    const date = new Date(result.updatedAt).toLocaleDateString('zh-CN');
    const time = new Date(result.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const isCurrent = result.id === ctx.sessionId;
    const prefix = isCurrent ? chalk.green('  ▸ ') : '    ';
    const scoreBar = chalk.dim(`[相关度: ${Math.min(result.score, 100)}]`);

    // eslint-disable-next-line no-console
    console.log(
      `${prefix}${chalk.dim(`${date} ${time}`)} ${result.title} ${chalk.dim(`(${result.messageCount}条)`)} ${scoreBar}`,
    );

    // 显示匹配片段
    for (const snippet of result.matchSnippets) {
      // 高亮关键词
      const highlighted = highlightKeywords(snippet, query.split(/\s+/));
      // eslint-disable-next-line no-console
      console.log(`      ${chalk.dim('│')} ${highlighted}`);
    }

    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim(result.id)}`);
  }

  // eslint-disable-next-line no-console
  console.log(chalk.dim(`\n  使用 ${chalk.cyan('/sessions resume <id>')} 恢复会话`));
  // eslint-disable-next-line no-console
  console.log();
}

// ── /sessions info <id> ─────────────────────────────────────────

async function cmdSessionInfo(ctx: CommandContext, args: string[]): Promise<void> {
  const sessionId = args[0]?.trim();
  if (!sessionId) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  用法: /sessions info <会话ID>'));
    return;
  }

  const data = await ctx.sessionManager!.load(sessionId);
  if (!data) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  未找到会话: ${sessionId}`));
    return;
  }

  const createdDate = new Date(data.createdAt).toLocaleString('zh-CN');
  const updatedDate = new Date(data.updatedAt).toLocaleString('zh-CN');
  const isCurrent = data.id === ctx.sessionId;

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan('  会话详情:')}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('ID:')}         ${data.id}${isCurrent ? chalk.green(' (当前)') : ''}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('标题:')}       ${data.title}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('模型:')}       ${data.model}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('消息数:')}     ${data.messageCount}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('工作目录:')}   ${data.workingDir}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('创建时间:')}   ${createdDate}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('更新时间:')}   ${updatedDate}`);

  // 显示消息摘要（前 5 条 user/assistant 消息）
  const conversationMsgs = data.messages.filter(m => m.role === 'user' || m.role === 'assistant');
  const previewCount = Math.min(conversationMsgs.length, 5);

  if (previewCount > 0) {
    // eslint-disable-next-line no-console
    console.log(`\n  ${chalk.dim('消息预览:')}`);
    for (let i = 0; i < previewCount; i++) {
      const msg = conversationMsgs[i];
      const roleLabel = msg.role === 'user' ? chalk.cyan('用户') : chalk.green('AI');
      const text = getTextContent(msg.content);
      const preview = text.length > 80 ? text.slice(0, 80) + '...' : text;
      // eslint-disable-next-line no-console
      console.log(`    ${roleLabel}: ${preview}`);
    }
    if (conversationMsgs.length > previewCount) {
      // eslint-disable-next-line no-console
      console.log(chalk.dim(`    ... 还有 ${conversationMsgs.length - previewCount} 条消息`));
    }
  }

  // eslint-disable-next-line no-console
  console.log();
}

// ── /sessions resume <id> ───────────────────────────────────────

async function cmdSessionResume(ctx: CommandContext, args: string[]): Promise<void> {
  let sessionId = args[0]?.trim();

  if (!sessionId) {
    // 无参数时恢复最近的会话
    sessionId = (await ctx.sessionManager!.getLastSessionId()) ?? '';
    if (!sessionId) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  没有可恢复的会话'));
      return;
    }
  }

  if (sessionId === ctx.sessionId) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  该会话已是当前活动会话'));
    return;
  }

  const data = await ctx.sessionManager!.load(sessionId);
  if (!data) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  未找到会话: ${sessionId}`));
    return;
  }

  if (!ctx.contextManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  上下文管理器未初始化'));
    return;
  }

  // 清空当前上下文并加载历史消息
  ctx.onClear();
  for (const msg of data.messages) {
    ctx.contextManager.addMessage(msg);
  }

  ctx.setSessionId(data.id);

  // eslint-disable-next-line no-console
  console.log(chalk.green(`  ✓ 已恢复会话: ${data.title}`));
  // eslint-disable-next-line no-console
  console.log(chalk.dim(`    ID: ${data.id}, ${data.messageCount} 条消息, 模型: ${data.model}`));
}

// ── /sessions delete <id> ───────────────────────────────────────

async function cmdSessionDelete(ctx: CommandContext, args: string[]): Promise<void> {
  const sessionId = args[0]?.trim();
  if (!sessionId) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  用法: /sessions delete <会话ID>'));
    return;
  }

  // 防止删除当前活动会话
  if (sessionId === ctx.sessionId) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  不能删除当前活动会话。请先 /save 然后退出再删除。'));
    return;
  }

  const success = await ctx.sessionManager!.delete(sessionId);
  if (success) {
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已删除会话: ${sessionId}`));
  } else {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  未找到会话: ${sessionId}`));
  }
}

// ── /sessions stats ─────────────────────────────────────────────

async function cmdSessionStats(ctx: CommandContext): Promise<void> {
  const stats = await ctx.sessionManager!.getStats();

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan('  会话统计:')}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('总会话数:')}   ${stats.totalSessions}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('总消息数:')}   ${stats.totalMessages}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('磁盘占用:')}   ${formatBytes(stats.diskUsageBytes)}`);

  if (stats.earliest) {
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('最早会话:')}   ${new Date(stats.earliest).toLocaleDateString('zh-CN')}`);
  }
  if (stats.latest) {
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('最近会话:')}   ${new Date(stats.latest).toLocaleDateString('zh-CN')}`);
  }

  // 模型使用分布
  const models = Object.entries(stats.modelUsage).sort((a, b) => b[1] - a[1]);
  if (models.length > 0) {
    // eslint-disable-next-line no-console
    console.log(`\n  ${chalk.dim('模型使用:')}`);
    for (const [model, count] of models) {
      const percent = stats.totalSessions > 0
        ? Math.round((count / stats.totalSessions) * 100)
        : 0;
      const bar = '█'.repeat(Math.max(1, Math.round(percent / 5)));
      // eslint-disable-next-line no-console
      console.log(`    ${chalk.dim(bar)} ${model} (${count}次, ${percent}%)`);
    }
  }

  // eslint-disable-next-line no-console
  console.log();
}

// ── /sessions cleanup ───────────────────────────────────────────

async function cmdSessionCleanup(ctx: CommandContext, args: string[]): Promise<void> {
  // 默认保留最近 50 个会话
  const keepCountStr = args[0]?.trim();
  const keepCount = keepCountStr ? parseInt(keepCountStr, 10) : 50;

  if (isNaN(keepCount) || keepCount < 1) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  用法: /sessions cleanup [保留数量]'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim('  示例: /sessions cleanup 30  (保留最近30个会话)'));
    return;
  }

  const sessions = await ctx.sessionManager!.list(Number.MAX_SAFE_INTEGER);
  const toDeleteCount = Math.max(0, sessions.length - keepCount);

  if (toDeleteCount === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  当前共 ${sessions.length} 个会话，无需清理`));
    return;
  }

  const deleted = await ctx.sessionManager!.cleanup({ keepCount });
  // eslint-disable-next-line no-console
  console.log(chalk.green(`  ✓ 已清理 ${deleted} 个旧会话，保留最近 ${keepCount} 个`));
}

// ── /sessions help ──────────────────────────────────────────────

function printSessionHelp(): void {
  // eslint-disable-next-line no-console
  console.log(`
${chalk.bold.cyan('  会话管理命令:')}

  ${chalk.cyan('/sessions')}                列出最近会话
  ${chalk.cyan('/sessions search <关键词>')} 搜索会话内容
  ${chalk.cyan('/sessions info <ID>')}      查看会话详情
  ${chalk.cyan('/sessions resume [ID]')}    恢复会话（无 ID 则恢复最近一个）
  ${chalk.cyan('/sessions delete <ID>')}    删除指定会话
  ${chalk.cyan('/sessions stats')}          查看会话统计信息
  ${chalk.cyan('/sessions cleanup [N]')}    清理旧会话，保留最近 N 个（默认50）
  ${chalk.cyan('/sessions help')}           显示此帮助

  ${chalk.dim('别名: search→s, resume→r, delete→del/rm, info→show')}
  ${chalk.dim('提示: 会话 ID 支持部分匹配，只需输入能唯一识别的前缀。')}
`);
}

// ── 辅助函数 ────────────────────────────────────────────────────

/** 在文本中高亮关键词 */
function highlightKeywords(text: string, keywords: string[]): string {
  let result = text;
  for (const kw of keywords) {
    // 使用正则进行大小写不敏感替换
    const regex = new RegExp(escapeRegExp(kw), 'gi');
    result = result.replace(regex, (match) => chalk.yellow.bold(match));
  }
  return result;
}

/** 转义正则表达式特殊字符 */
function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 格式化字节数 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
