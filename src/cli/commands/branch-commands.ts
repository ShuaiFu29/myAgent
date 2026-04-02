/**
 * /branch 命令处理器
 *
 * 用法:
 *   /branch            — 等同 /branch list
 *   /branch list       — 列出所有分支
 *   /branch tree       — 树形展示分支结构
 *   /branch new <名称> [描述]  — 从当前位置创建新分支（并切换过去）
 *   /branch switch <名称>      — 切换到指定分支
 *   /branch delete <名称>      — 删除分支
 */

/* eslint-disable no-console */

import chalk from 'chalk';
import type { CommandContext } from './context.js';
import { BranchManager } from '../../core/branch-manager.js';
import { invalidateGitContextCache } from '../../core/git-context.js';

// 每个 REPL 实例共享一个 BranchManager 单例
let _branchManager: BranchManager | null = null;
function getBranchManager(): BranchManager {
  if (!_branchManager) {
    _branchManager = new BranchManager();
  }
  return _branchManager;
}

/** 当前分支名的全局状态（REPL 层持有后注入） */
export interface BranchState {
  conversationName: string;    // 所属对话名（从 ctx.conversationName 读取）
  currentBranch: string;       // 当前分支名
  setBranch: (name: string) => void;
}

// ──────────────────────────────────────────────────
// 主命令入口
// ──────────────────────────────────────────────────

export async function cmdBranch(
  ctx: CommandContext,
  args: string[],
  branchState: BranchState,
): Promise<void> {
  const manager = getBranchManager();
  const subCmd = args[0]?.trim().toLowerCase() ?? 'list';

  // 必须有对话名才能使用分支功能
  const convName = branchState.conversationName || ctx.conversationName;
  if (!convName) {
    console.log(chalk.yellow(
      '  ⚠ 分支功能需要先命名当前对话。\n' +
      '    请先执行 /conv save <名称> 保存对话，再使用 /branch。',
    ));
    return;
  }

  switch (subCmd) {
    case 'list':
      await handleList(manager, convName, branchState);
      break;
    case 'tree':
      await handleTree(manager, convName, branchState);
      break;
    case 'new':
      await handleNew(ctx, manager, convName, args.slice(1), branchState);
      break;
    case 'switch':
    case 'checkout':
      await handleSwitch(ctx, manager, convName, args[1]?.trim(), branchState);
      break;
    case 'delete':
    case 'del':
    case 'rm':
      await handleDelete(manager, convName, args[1]?.trim(), branchState);
      break;
    default:
      // 如果 subCmd 不是子命令，尝试把它当作分支名（快速切换：/branch <名称>）
      if (args[0] && !['list', 'tree', 'new', 'switch', 'checkout', 'delete', 'del', 'rm'].includes(subCmd)) {
        await handleSwitch(ctx, manager, convName, args[0].trim(), branchState);
      } else {
        console.log(chalk.red(`  未知子命令: ${subCmd}`));
        printBranchHelp();
      }
  }
}

// ──────────────────────────────────────────────────
// 子命令实现
// ──────────────────────────────────────────────────

async function handleList(
  manager: BranchManager,
  convName: string,
  state: BranchState,
): Promise<void> {
  const tree = await manager.load(convName);
  if (!tree) {
    console.log(chalk.dim(`  当前对话「${convName}」尚未创建分支树。`));
    console.log(chalk.dim('  使用 /branch new <名称> 创建第一个子分支。'));
    return;
  }

  const count = Object.keys(tree.branches).length;
  console.log(`\n${chalk.bold.cyan(`  分支列表 (${convName})`)}  共 ${count} 个分支\n`);
  console.log(chalk.dim('  (* 标记当前分支)\n'));

  const listStr = manager.renderList(tree);
  for (const line of listStr.split('\n')) {
    const isCurrent = line.startsWith('*');
    console.log(isCurrent ? chalk.green(`  ${line}`) : chalk.white(`  ${line}`));
  }

  console.log(chalk.dim(`\n  当前: ${state.currentBranch}\n`));
}

async function handleTree(
  manager: BranchManager,
  convName: string,
  state: BranchState,
): Promise<void> {
  const tree = await manager.load(convName);
  if (!tree) {
    console.log(chalk.dim(`  当前对话「${convName}」尚未创建分支树。`));
    console.log(chalk.dim('  使用 /branch new <名称> 创建第一个子分支。'));
    return;
  }

  console.log(`\n${chalk.bold.cyan(`  分支树 (${convName})`)}\n`);
  console.log(chalk.dim('  (* 标记当前分支)\n'));

  const treeStr = manager.renderTree(tree);
  for (const line of treeStr.split('\n')) {
    const isCurrent = line.includes(`* ${state.currentBranch}`);
    const formatted = isCurrent ? chalk.green(line) : chalk.white(line);
    console.log(`  ${formatted}`);
  }
  console.log('');
}

async function handleNew(
  ctx: CommandContext,
  manager: BranchManager,
  convName: string,
  args: string[],
  state: BranchState,
): Promise<void> {
  const branchName = args[0]?.trim();
  if (!branchName) {
    console.log(chalk.yellow('  用法: /branch new <分支名> [描述]'));
    return;
  }

  const description = args.slice(1).join(' ') || undefined;
  const currentMessages = ctx.contextManager?.getMessages() ?? [];

  // 如果分支树不存在，先初始化（把当前消息作为 main 分支内容）
  let tree = await manager.load(convName);
  if (!tree) {
    tree = await manager.initForConversation(convName, currentMessages);
    console.log(chalk.dim(`  ✓ 已初始化对话「${convName}」的分支树（main 分支）`));
  } else {
    // 先把当前消息同步到当前分支
    await manager.pushMessages(convName, state.currentBranch, currentMessages, tree);
    tree = (await manager.load(convName))!;
  }

  const { tree: newTree, error } = await manager.createBranch(
    convName,
    branchName,
    currentMessages,
    state.currentBranch,
    description,
  );

  if (error) {
    console.log(chalk.red(`  ❌ ${error}`));
    return;
  }

  // 切换到新分支（消息不变，因为分叉点就是当前位置）
  state.setBranch(branchName);
  newTree.currentBranch = branchName;
  await manager.save(newTree);

  const forkIndex = newTree.branches[branchName].forkIndex ?? 0;
  console.log(chalk.green(
    `  ✓ 已从「${state.currentBranch}」@${forkIndex} 创建并切换到新分支「${branchName}」`,
  ));
  if (description) {
    console.log(chalk.dim(`    描述: ${description}`));
  }
  console.log(chalk.dim('    接下来的对话将保存到新分支，使用 /branch switch <名称> 切换回去。'));
}

async function handleSwitch(
  ctx: CommandContext,
  manager: BranchManager,
  convName: string,
  branchName: string | undefined,
  state: BranchState,
): Promise<void> {
  if (!branchName) {
    console.log(chalk.yellow('  用法: /branch switch <分支名>'));
    return;
  }

  const currentMessages = ctx.contextManager?.getMessages() ?? [];

  const { messages, tree, branchMemory, error } = await manager.switchBranch(
    convName,
    branchName,
    currentMessages,
    state.currentBranch,
    ctx.currentBranchMemory,  // 保存当前分支记忆
  );

  if (error) {
    console.log(chalk.red(`  ❌ ${error}`));
    return;
  }

  // 更新上下文消息
  ctx.contextManager?.replaceMessages(messages);
  state.setBranch(branchName);

  // 更新分支记忆状态
  ctx.setCurrentBranchMemory(branchMemory);

  // 分支切换后强制刷新 Git 上下文缓存，使 System Prompt 反映新分支状态
  invalidateGitContextCache();

  // 重建 System Prompt（注入目标分支的专属记忆）
  if (ctx.onRebuildSystemPrompt && ctx.contextManager) {
    try {
      const newPrompt = await ctx.onRebuildSystemPrompt(branchMemory || undefined);
      ctx.contextManager.setSystemPrompt(newPrompt);
    } catch {
      // System Prompt 刷新失败不影响分支切换
    }
  }

  const newBranch = tree.branches[branchName];
  const parentStr = newBranch.parentName
    ? `（从「${newBranch.parentName}」@${newBranch.forkIndex ?? 0} 分叉）`
    : '（根分支）';
  const memStr = branchMemory ? chalk.dim(`  [含分支记忆 ${branchMemory.length} 字符]`) : '';
  console.log(chalk.green(
    `  ✓ 已切换到分支「${branchName}」${parentStr}，共 ${messages.length} 条消息${memStr}`,
  ));
}

async function handleDelete(
  manager: BranchManager,
  convName: string,
  branchName: string | undefined,
  state: BranchState,
): Promise<void> {
  if (!branchName) {
    console.log(chalk.yellow('  用法: /branch delete <分支名>'));
    return;
  }

  const { tree, error } = await manager.deleteBranch(convName, branchName, state.currentBranch);

  if (error) {
    console.log(chalk.red(`  ❌ ${error}`));
    return;
  }

  const remaining = Object.keys(tree.branches).length;
  console.log(chalk.green(`  ✓ 已删除分支「${branchName}」，剩余 ${remaining} 个分支`));
}

// ──────────────────────────────────────────────────
// 帮助
// ──────────────────────────────────────────────────

export function printBranchHelp(): void {
  console.log(`
${chalk.bold.cyan('  /branch 分支管理')}

  ${chalk.bold('/branch')}  或  ${chalk.bold('/branch list')}   列出所有分支
  ${chalk.bold('/branch tree')}                   树形展示分支结构（推荐！）
  ${chalk.bold('/branch new')} ${chalk.dim('<名称>')} ${chalk.dim('[描述]')}  从当前消息位置创建子分支并切换
  ${chalk.bold('/branch switch')} ${chalk.dim('<名称>')}         切换到指定分支（会保存当前分支）
  ${chalk.bold('/branch <名称>')}                快速切换分支（同 switch）
  ${chalk.bold('/branch delete')} ${chalk.dim('<名称>')}         删除分支（不能删 main 或有子分支的分支）

  ${chalk.dim('分支名支持: 字母、数字、- _ /（如 feature/my-idea）')}
  ${chalk.dim('注意: 需先执行 /conv save <名称> 为对话命名，才能使用分支功能')}
`);
}
