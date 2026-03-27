/**
 * 上下文管理命令处理器
 * /compact  /memory  /undo  /mcp  /status  /index
 */

import chalk from 'chalk';
import { CostTracker } from '../../core/cost-tracker.js';
import { BackgroundTaskManager } from '../../core/background-tasks.js';
import { MemorySizeLimitError } from '../../core/memory.js';
import type { CommandContext } from './context.js';

/** 处理 /compact 命令 */
export async function cmdCompact(ctx: CommandContext): Promise<void> {
  if (!ctx.compactor || !ctx.contextManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  压缩功能未初始化'));
    return;
  }

  const messages = ctx.contextManager.getMessages();
  const systemPrompt = ctx.contextManager.getSystemPrompt();

  // eslint-disable-next-line no-console
  console.log(chalk.dim('  正在压缩对话历史...'));

  try {
    const result = await ctx.compactor.compact(messages, systemPrompt);
    if (!result) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  对话历史过短，无需压缩'));
      return;
    }

    ctx.contextManager.replaceMessages([result.summaryMessage, ...result.keptMessages]);

    const saved = result.beforeTokens - result.afterTokens;
    const percent = Math.round((saved / result.beforeTokens) * 100);

    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 压缩完成:`));
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('压缩消息:')} ${result.removedCount} 条 → 1 条摘要`);
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('Token:')}    ${result.beforeTokens} → ${result.afterTokens} (节省 ${percent}%)`);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 压缩失败: ${(error as Error).message}`));
  }
}

/** 处理 /memory 命令 */
export async function cmdMemory(ctx: CommandContext, args: string[]): Promise<void> {
  if (!ctx.memoryManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  记忆管理未初始化'));
    return;
  }

  const subCmd = args[0]?.trim().toLowerCase();

  if (!subCmd) {
    const memory = await ctx.memoryManager.loadMemory();

    // 显示文件大小信息
    const [projSize, globalSize] = await Promise.all([
      ctx.memoryManager.checkMemorySize('project'),
      ctx.memoryManager.checkMemorySize('global'),
    ]);
    const sizeStr = (info: typeof projSize) => {
      const kb = (info.sizeBytes / 1024).toFixed(1);
      if (info.status === 'limit') return chalk.red(`${kb} KB ⚠ 已达上限`);
      if (info.status === 'warn')  return chalk.yellow(`${kb} KB ⚠ 建议整理`);
      return chalk.dim(`${kb} KB`);
    };

    if (!memory && !ctx.currentBranchMemory) {
      // eslint-disable-next-line no-console
      console.log(chalk.dim('\n  暂无记忆内容'));
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.dim('项目记忆:')} ${ctx.memoryManager.getProjectMemoryPath()}  ${sizeStr(projSize)}`);
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.dim('全局记忆:')} ${ctx.memoryManager.getGlobalMemoryPath()}  ${sizeStr(globalSize)}\n`);
    } else {
      // eslint-disable-next-line no-console
      console.log(`\n${chalk.bold.cyan('  当前记忆:')}`);
      if (memory) {
        const indented = memory.split('\n').map((l) => '  ' + l).join('\n');
        // eslint-disable-next-line no-console
        console.log(chalk.dim(indented));
      }
      // 显示分支记忆（如果在分支上下文中）
      if (ctx.currentBranchMemory) {
        // eslint-disable-next-line no-console
        console.log(`\n  ${chalk.bold.cyan(`分支记忆（${ctx.currentBranch}）:`)}`);
        const indented = ctx.currentBranchMemory.split('\n').map((l) => '  ' + l).join('\n');
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(indented));
      }
      // eslint-disable-next-line no-console
      console.log(`\n  ${chalk.dim('项目:')} ${sizeStr(projSize)}  ${chalk.dim('全局:')} ${sizeStr(globalSize)}\n`);
    }
    return;
  }

  if (subCmd === 'add') {
    const content = args.slice(1).join(' ').trim();
    if (!content) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /memory add <内容>'));
      return;
    }

    // ── 分支上下文：写入分支专属记忆，而非 MEMORY.md ──────────────
    if (ctx.appendBranchMemory) {
      try {
        await ctx.appendBranchMemory(`- ${content}`);
        // eslint-disable-next-line no-console
        console.log(chalk.green(`  ✓ 已添加到分支「${ctx.currentBranch}」的专属记忆`));
        // eslint-disable-next-line no-console
        console.log(chalk.dim('  💡 此记忆仅在当前分支有效，切换分支后不会带过去。'));
        // eslint-disable-next-line no-console
        console.log(chalk.dim('  💡 若要写入跨分支共享的项目记忆，请使用 /memory shared add <内容>'));
      } catch (error) {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 添加失败: ${(error as Error).message}`));
      }
      return;
    }

    // ── 非分支上下文：写入项目 MEMORY.md（原有逻辑）──────────────
    try {
      await ctx.memoryManager.appendToProjectMemory(`- ${content}`);
      // 追加成功后检查是否接近警告线
      const sizeInfo = await ctx.memoryManager.checkMemorySize('project');
      // eslint-disable-next-line no-console
      console.log(chalk.green('  ✓ 已添加到项目记忆'));
      if (sizeInfo.status === 'warn') {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(`  ⚠ 项目记忆已超过 ${Math.round(sizeInfo.sizeBytes / 1024)} KB，建议整理精简 ${sizeInfo.filePath}`));
      }
    } catch (error) {
      if (error instanceof MemorySizeLimitError) {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 记忆文件过大，追加被拒绝\n`));
        // eslint-disable-next-line no-console
        console.log(chalk.red(`     ${error.message}`));
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`  💡 使用 /memory edit 查看文件路径，在编辑器中手动整理后再继续。`));
      } else {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 添加失败: ${(error as Error).message}`));
      }
    }
    return;
  }

  // ── /memory shared add：在分支中也可强制写入项目 MEMORY.md ──────
  if (subCmd === 'shared' && args[1]?.toLowerCase() === 'add') {
    const content = args.slice(2).join(' ').trim();
    if (!content) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /memory shared add <内容>'));
      return;
    }
    try {
      await ctx.memoryManager.appendToProjectMemory(`- ${content}`);
      const sizeInfo = await ctx.memoryManager.checkMemorySize('project');
      // eslint-disable-next-line no-console
      console.log(chalk.green('  ✓ 已添加到项目共享记忆（跨分支生效）'));
      if (sizeInfo.status === 'warn') {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(`  ⚠ 项目记忆已超过 ${Math.round(sizeInfo.sizeBytes / 1024)} KB，建议整理`));
      }
    } catch (error) {
      if (error instanceof MemorySizeLimitError) {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 记忆文件过大，追加被拒绝: ${error.message}`));
      } else {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 添加失败: ${(error as Error).message}`));
      }
    }
    return;
  }

  if (subCmd === 'global' && args[1]?.toLowerCase() === 'add') {
    const content = args.slice(2).join(' ').trim();
    if (!content) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /memory global add <内容>'));
      return;
    }
    try {
      await ctx.memoryManager.appendToGlobalMemory(`- ${content}`);
      const sizeInfo = await ctx.memoryManager.checkMemorySize('global');
      // eslint-disable-next-line no-console
      console.log(chalk.green('  ✓ 已添加到全局记忆'));
      if (sizeInfo.status === 'warn') {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(`  ⚠ 全局记忆已超过 ${Math.round(sizeInfo.sizeBytes / 1024)} KB，建议整理精简 ${sizeInfo.filePath}`));
      }
    } catch (error) {
      if (error instanceof MemorySizeLimitError) {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 记忆文件过大，追加被拒绝\n`));
        // eslint-disable-next-line no-console
        console.log(chalk.red(`     ${error.message}`));
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`  💡 使用 /memory edit 查看文件路径，在编辑器中手动整理后再继续。`));
      } else {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`  ❌ 添加失败: ${(error as Error).message}`));
      }
    }
    return;
  }

  if (subCmd === 'edit') {
    // eslint-disable-next-line no-console
    console.log(`\n${chalk.bold.cyan('  记忆文件位置:')}`);
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('项目:')} ${ctx.memoryManager.getProjectMemoryPath()}`);
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('全局:')} ${ctx.memoryManager.getGlobalMemoryPath()}`);
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  请在编辑器中打开以上文件进行编辑\n'));
    return;
  }

  if (subCmd === 'reload') {
    if (!ctx.onRebuildSystemPrompt || !ctx.contextManager) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  System Prompt 重建回调未初始化'));
      return;
    }
    try {
      // 重建时保留当前分支记忆
      const newPrompt = await ctx.onRebuildSystemPrompt(ctx.currentBranchMemory || undefined);
      ctx.contextManager.setSystemPrompt(newPrompt);
      // eslint-disable-next-line no-console
      console.log(chalk.green('  ✓ 记忆已重新加载并刷新 System Prompt'));
    } catch (error) {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  ❌ 重新加载失败: ${(error as Error).message}`));
    }
    return;
  }

  // eslint-disable-next-line no-console
  console.log(chalk.red(`  未知子命令: ${subCmd}`));
  // eslint-disable-next-line no-console
  console.log(chalk.dim(
    '  可用:\n' +
    '    /memory                       查看所有记忆（含分支记忆）\n' +
    '    /memory add <内容>             在分支中：写入分支专属记忆；否则写入项目记忆\n' +
    '    /memory shared add <内容>      强制写入项目共享记忆（跨分支）\n' +
    '    /memory global add <内容>      写入全局记忆\n' +
    '    /memory edit                  查看记忆文件路径\n' +
    '    /memory reload                重新加载并刷新 System Prompt',
  ));
}

/** 处理 /undo 命令 */
export async function cmdUndo(ctx: CommandContext, args: string[]): Promise<void> {
  if (!ctx.editTracker) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  编辑追踪未初始化'));
    return;
  }

  if (ctx.editTracker.count === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  ⚠ 没有可撤销的编辑操作'));
    return;
  }

  try {
    let undone;
    const filePath = args[0]?.trim();

    if (filePath) {
      const path = await import('node:path');
      const fullPath = path.default.resolve(process.cwd(), filePath);
      undone = await ctx.editTracker.undoFile(fullPath);
      if (!undone) {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(`  ⚠ 没有 ${filePath} 的可撤销编辑`));
        return;
      }
    } else {
      undone = await ctx.editTracker.undoLast();
    }

    if (undone) {
      const path = await import('node:path');
      const relPath = path.default.relative(process.cwd(), undone.filePath);
      const action = undone.previousContent === null ? '已删除' : '恢复原内容';
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 已撤销: ${relPath} (${undone.operation} → ${action})`));
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 撤销失败: ${(error as Error).message}`));
  }
}

/** 处理 /mcp 命令 */
export function cmdMCP(ctx: CommandContext): void {
  if (!ctx.mcpManager || ctx.mcpManager.connectedCount === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  没有已连接的 MCP Server'));
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  在 ~/.my-claude-code/mcp.json 中配置 MCP Server\n`));
    return;
  }

  const serverNames = ctx.mcpManager.getConnectedServerNames();
  const allTools = ctx.mcpManager.getAllTools();

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan('  MCP Server 状态:')}`);

  for (const name of serverNames) {
    const serverTools = allTools.filter((t) => t.name.startsWith(`mcp__${name}__`));
    // eslint-disable-next-line no-console
    console.log(`\n  ${chalk.green('●')} ${chalk.bold(name)} ${chalk.dim(`(${serverTools.length} 个工具)`)}`);
    for (const tool of serverTools) {
      const originalName = tool.name.replace(`mcp__${name}__`, '');
      // eslint-disable-next-line no-console
      console.log(`    ${chalk.dim('•')} ${originalName} ${chalk.dim('—')} ${chalk.dim(tool.description.slice(0, 60))}`);
    }
  }
  // eslint-disable-next-line no-console
  console.log();
}

/** 处理 /status 命令 */
export function cmdStatus(ctx: CommandContext): void {
  const lines = [
    '',
    chalk.bold.cyan('  当前状态:'),
    `  ${chalk.dim('工作目录:')} ${process.cwd()}`,
    `  ${chalk.dim('Node.js:')}  ${process.version}`,
    `  ${chalk.dim('平台:')}     ${process.platform} ${process.arch}`,
  ];

  if (ctx.contextManager) {
    const status = ctx.contextManager.getContextStatus();
    const usageColor = status.usagePercent > 80 ? chalk.red : status.usagePercent > 50 ? chalk.yellow : chalk.green;
    lines.push('');
    lines.push(chalk.bold.cyan('  上下文:'));
    lines.push(`  ${chalk.dim('消息数:')}   ${status.messageCount}`);
    lines.push(`  ${chalk.dim('Token:')}    ${usageColor(`${status.estimatedTokens} / ${status.maxTokens} (${status.usagePercent}%)`)}`);
    lines.push(`  ${chalk.dim('计数策略:')} ${status.strategy}`);
  }

  if (ctx.editTracker && ctx.editTracker.count > 0) {
    lines.push('');
    lines.push(chalk.bold.cyan('  编辑追踪:'));
    lines.push(`  ${chalk.dim('可撤销编辑:')} ${ctx.editTracker.count} 个`);
  }

  if (ctx.mcpManager && ctx.mcpManager.connectedCount > 0) {
    const serverNames = ctx.mcpManager.getConnectedServerNames();
    const toolCount = ctx.mcpManager.getAllTools().length;
    lines.push('');
    lines.push(chalk.bold.cyan('  MCP:'));
    lines.push(`  ${chalk.dim('Server:')}   ${serverNames.join(', ')} (${serverNames.length} 个)`);
    lines.push(`  ${chalk.dim('远程工具:')} ${toolCount} 个`);
  }

  lines.push('');
  for (const line of lines) {
    // eslint-disable-next-line no-console
    console.log(line);
  }
}

/** 处理 /cost 命令 */
export function cmdCost(ctx: CommandContext): void {
  if (!ctx.costTracker) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  成本追踪未初始化'));
    return;
  }

  const stats = ctx.costTracker.getSessionStats();

  if (stats.totalCalls === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  本次会话暂无 API 调用记录\n'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan('  本次会话 Token 消耗:')}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('API 调用次数:')}  ${stats.totalCalls}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('Prompt Token:')} ${CostTracker.formatTokens(stats.totalPromptTokens)}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('输出 Token:')}   ${CostTracker.formatTokens(stats.totalCompletionTokens)}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('总计 Token:')}   ${CostTracker.formatTokens(stats.totalTokens)}`);
  // eslint-disable-next-line no-console
  console.log(`  ${chalk.dim('预估费用:')}     ${CostTracker.formatCost(stats.estimatedCost)}`);

  const records = ctx.costTracker.getRecords();
  const recent = records.slice(-5);
  if (recent.length > 0) {
    // eslint-disable-next-line no-console
    console.log(`\n  ${chalk.dim('最近调用:')}`);
    for (const r of recent) {
      const time = new Date(r.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      // eslint-disable-next-line no-console
      console.log(
        `    ${chalk.dim(time)} ${r.model.padEnd(22)} ${CostTracker.formatTokens(r.totalTokens).padStart(8)} tokens  ${CostTracker.formatCost(r.estimatedCost)}`,
      );
    }
  }
  // eslint-disable-next-line no-console
  console.log();
}

/** 处理 /tasks 命令 */
export function cmdTasks(ctx: CommandContext, args: string[]): void {
  if (!ctx.backgroundTaskManager) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  后台任务管理未初始化'));
    return;
  }

  const subArg = args[0]?.trim();

  if (subArg === 'cancel') {
    const idStr = args[1]?.trim();
    if (!idStr) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow('  用法: /tasks cancel <id>'));
      return;
    }
    const id = parseInt(idStr, 10);
    if (isNaN(id)) {
      // eslint-disable-next-line no-console
      console.log(chalk.red(`  ❌ 无效的任务 ID: ${idStr}`));
      return;
    }
    const cancelled = ctx.backgroundTaskManager.cancel(id);
    if (cancelled) {
      // eslint-disable-next-line no-console
      console.log(chalk.green(`  ✓ 已取消任务 #${id}`));
    } else {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow(`  ⚠ 无法取消任务 #${id}（不存在或已完成）`));
    }
    return;
  }

  if (subArg === 'clear') {
    const cleared = ctx.backgroundTaskManager.clearFinished();
    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 已清除 ${cleared} 个已完成的任务记录`));
    return;
  }

  if (subArg && /^\d+$/.test(subArg)) {
    const id = parseInt(subArg, 10);
    const task = ctx.backgroundTaskManager.get(id);
    if (!task) {
      // eslint-disable-next-line no-console
      console.log(chalk.yellow(`  ⚠ 任务 #${id} 不存在`));
      return;
    }
    const status = BackgroundTaskManager.formatStatus(task.status);
    const duration = BackgroundTaskManager.formatDuration(task.startedAt, task.completedAt);
    // eslint-disable-next-line no-console
    console.log(`\n${chalk.bold.cyan(`  后台任务 #${task.id}:`)}`);
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('命令:')}   ${task.command}`);
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('目录:')}   ${task.cwd}`);
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('状态:')}   ${status}`);
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.dim('耗时:')}   ${duration}`);
    if (task.exitCode !== undefined && task.exitCode !== null) {
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.dim('退出码:')} ${task.exitCode}`);
    }
    if (task.output) {
      // eslint-disable-next-line no-console
      console.log(`  ${chalk.dim('输出:')}`);
      const lines = task.output.split('\n');
      const maxLines = 50;
      for (const line of lines.slice(0, maxLines)) {
        // eslint-disable-next-line no-console
        console.log(`    ${line}`);
      }
      if (lines.length > maxLines) {
        // eslint-disable-next-line no-console
        console.log(chalk.dim(`    ... (省略 ${lines.length - maxLines} 行)`));
      }
    }
    // eslint-disable-next-line no-console
    console.log();
    return;
  }

  const all = ctx.backgroundTaskManager.getAll();
  if (all.length === 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim('\n  暂无后台任务\n'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(`\n${chalk.bold.cyan('  后台任务:')}`);
  for (const task of all) {
    const status = BackgroundTaskManager.formatStatus(task.status);
    const duration = BackgroundTaskManager.formatDuration(task.startedAt, task.completedAt);
    const cmdPreview = task.command.length > 50 ? task.command.slice(0, 50) + '...' : task.command;
    // eslint-disable-next-line no-console
    console.log(`  ${chalk.cyan(`#${task.id}`)} ${status}  ${chalk.dim(duration.padEnd(8))} ${cmdPreview}`);
  }
  // eslint-disable-next-line no-console
  console.log(chalk.dim(`\n  使用 /tasks <id> 查看详情, /tasks cancel <id> 取消任务\n`));
}

/** 处理 /index 命令 */
export async function cmdIndex(ctx: CommandContext): Promise<void> {
  if (!ctx.codeIndexer) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  代码索引器未初始化'));
    return;
  }

  // eslint-disable-next-line no-console
  console.log(chalk.dim('  正在重建代码库索引...'));

  try {
    const index = await ctx.codeIndexer.buildIndex();

    // eslint-disable-next-line no-console
    console.log(chalk.green(`  ✓ 索引完成:`));
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('文件数:')}  ${index.totalFiles}`);
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('符号数:')}  ${index.totalSymbols}`);
    // eslint-disable-next-line no-console
    console.log(`    ${chalk.dim('更新时间:')} ${new Date(index.updatedAt).toLocaleString('zh-CN')}`);

    if (index.files.length > 0) {
      const sorted = [...index.files].sort((a, b) => b.symbols.length - a.symbols.length);
      const top = sorted.slice(0, 10);
      // eslint-disable-next-line no-console
      console.log(`\n  ${chalk.bold.cyan('符号最多的文件:')}`);
      for (const file of top) {
        const exported = file.symbols.filter((s) => s.exported).length;
        // eslint-disable-next-line no-console
        console.log(`    ${chalk.dim(file.filePath)} — ${file.symbols.length} 个符号 (${exported} 个导出)`);
      }
    }

    if (ctx.contextManager && ctx.onRebuildSystemPrompt) {
      const newPrompt = await ctx.onRebuildSystemPrompt();
      ctx.contextManager.setSystemPrompt(newPrompt);
      // eslint-disable-next-line no-console
      console.log(chalk.dim('\n  System Prompt 已刷新'));
    }

    // eslint-disable-next-line no-console
    console.log();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(chalk.red(`  ❌ 索引失败: ${(error as Error).message}`));
  }
}
