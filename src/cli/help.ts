/**
 * /help 交互式帮助 TUI
 *
 * 提供三分类的交互式帮助界面，支持方向键切换，非 TTY 降级为文本输出。
 * 从 repl.ts 拆分，保持向后兼容。
 */

import chalk from 'chalk';

// ── 帮助分类内容 ─────────────────────────────────────────────

type Category = { label: string; content: string };

/** 构建四个帮助分类的内容 */
function buildCategories(): Category[] {
  return [
    {
      label: '💬 对话与分支',
      content: [
        '',
        chalk.bold('  对话管理 /conv'),
        `  ${chalk.cyan('/conv')}  或  ${chalk.cyan('/conv list')}        列出所有命名对话`,
        `  ${chalk.cyan('/conv save')} ${chalk.dim('<名称>')}             保存当前对话`,
        `  ${chalk.cyan('/conv new')} ${chalk.dim('<名称>')}              新建空白对话`,
        `  ${chalk.cyan('/conv switch')} ${chalk.dim('<名称>')}           切换到已有对话`,
        `  ${chalk.cyan('/conv inject')} ${chalk.dim('<名称>')}           注入另一对话的上下文`,
        `  ${chalk.cyan('/conv delete')} ${chalk.dim('<名称>')}           删除命名对话`,
        '',
        chalk.bold('  对话分支 /branch') + chalk.dim('（需先 /conv save 命名对话）'),
        `  ${chalk.cyan('/branch')}  或  ${chalk.cyan('/branch list')}    列出所有分支`,
        `  ${chalk.cyan('/branch tree')}                   树形展示分支结构`,
        `  ${chalk.cyan('/branch new')} ${chalk.dim('<名称>')} ${chalk.dim('[描述]')}  从当前位置创建子分支并切换`,
        `  ${chalk.cyan('/branch switch')} ${chalk.dim('<名称>')}         切换到指定分支`,
        `  ${chalk.cyan('/branch delete')} ${chalk.dim('<名称>')}         删除分支`,
        '',
        chalk.bold('  导入导出'),
        `  ${chalk.cyan('/export')}                        导出对话为 Markdown（含时间戳文件名）`,
        `  ${chalk.cyan('/export')} ${chalk.dim('<文件名>')}              导出到指定文件`,
        `  ${chalk.cyan('/import')} ${chalk.dim('<文件名>')}              从 Markdown 导入/恢复对话`,
        '',
        chalk.bold('  上下文处理'),
        `  ${chalk.cyan('/compact')}                       压缩对话历史（减少 token 占用）`,
        `  ${chalk.cyan('/undo')}                          撤销最近的文件编辑`,
        `  ${chalk.cyan('/undo')} ${chalk.dim('<路径>')}                  撤销指定文件的编辑`,
        '',
      ].join('\n'),
    },
    {
      label: '🤖 AI 与工具',
      content: [
        '',
        chalk.bold('  预设任务 /run'),
        `  ${chalk.cyan('/run review')}                    代码审查`,
        `  ${chalk.cyan('/run test')}                      生成测试`,
        `  ${chalk.cyan('/run explain')}                   解释代码`,
        `  ${chalk.cyan('/run fix')}                       修复问题`,
        `  ${chalk.cyan('/run refactor')}                  重构代码`,
        `  ${chalk.cyan('/run doc')}                       生成文档`,
        '',
        chalk.bold('  规划与记忆'),
        `  ${chalk.cyan('/plan')} ${chalk.dim('<描述>')}                  AI 生成分步计划，确认后逐步执行`,
        `  ${chalk.cyan('/memory')}                        显示已加载的持久记忆`,
        `  ${chalk.cyan('/memory add')} ${chalk.dim('<内容>')}            追加到项目记忆`,
        `  ${chalk.cyan('/memory reload')}                 重新加载记忆并刷新 System Prompt`,
        '',
        chalk.bold('  模型与 Provider'),
        `  ${chalk.cyan('/model')}                         显示当前模型`,
        `  ${chalk.cyan('/model')} ${chalk.dim('<名称>')}                 切换到同 Provider 下的另一模型`,
        `  ${chalk.cyan('/provider')}                      列出可用 Provider`,
        `  ${chalk.cyan('/provider')} ${chalk.dim('<名称>')}              切换 Provider`,
        '',
        chalk.bold('  索引与扩展工具'),
        `  ${chalk.cyan('/index')}                         重建代码库索引（符号提取）`,
        `  ${chalk.cyan('/mcp')}                           显示 MCP Server 和已注册工具`,
        '',
        chalk.bold('  内置工具（AI 可自动调用）'),
        `  ${chalk.dim('read_file / write_file / apply_diff / patch_file')}   文件读写与编辑`,
        `  ${chalk.dim('search_files / list_dir / glob_files / find_symbol')} 搜索与符号查找`,
        `  ${chalk.dim('exec_command / web_fetch')}                            命令执行与网页抓取`,
        `  ${chalk.dim('git_status / git_diff / git_log / git_commit')}       Git 操作`,
        '',
      ].join('\n'),
    },
    {
      label: '📊 AI 监控与分析',
      content: [
        '',
        chalk.bold('  会话监控'),
        `  ${chalk.cyan('/monitor report')}                显示完整的 AI 行为分析报告`,
        `  ${chalk.cyan('/monitor stats')}                 显示会话统计信息`,
        '',
        chalk.bold('  操作追踪'),
        `  ${chalk.cyan('/monitor actions')} ${chalk.dim('[type]')}       显示 AI 的操作列表`,
        `  ${chalk.cyan('/monitor action')} ${chalk.dim('<id>')}         查看特定操作的详细信息`,
        `  ${chalk.cyan('/monitor timeline')}              显示操作时间线`,
        '',
        chalk.bold('  决策分析'),
        `  ${chalk.cyan('/monitor decisions')}             显示 AI 的决策列表`,
        `  ${chalk.cyan('/monitor decision')} ${chalk.dim('<id>')}        查看特定决策的详细信息`,
        '',
        chalk.bold('  思考过程'),
        `  ${chalk.cyan('/monitor thinking')}              显示 AI 的思考过程`,
        '',
        chalk.bold('  数据导出'),
        `  ${chalk.cyan('/monitor export')} ${chalk.dim('[文件名]')}      导出会话数据为 JSON`,
        '',
      ].join('\n'),
    },
    {
      label: '⚙️  系统与设置',
      content: [
        '',
        chalk.bold('  初始化与诊断'),
        `  ${chalk.cyan('/init')}                          运行初始化向导（配置 Provider / API Key）`,
        `  ${chalk.cyan('/doctor')}                        诊断运行环境、API 配置、MCP 连通性`,
        '',
        chalk.bold('  会话管理'),
        `  ${chalk.cyan('/save')}                          保存当前会话到磁盘`,
        `  ${chalk.cyan('/sessions')}                      列出最近会话`,
        `  ${chalk.cyan('/sessions search')} ${chalk.dim('<关键词>')}       搜索会话内容`,
        `  ${chalk.cyan('/sessions info')} ${chalk.dim('<ID>')}            查看会话详情`,
        `  ${chalk.cyan('/sessions resume')} ${chalk.dim('[ID]')}          恢复历史会话`,
        `  ${chalk.cyan('/sessions delete')} ${chalk.dim('<ID>')}          删除指定会话`,
        `  ${chalk.cyan('/sessions stats')}                查看会话统计`,
        `  ${chalk.cyan('/sessions cleanup')} ${chalk.dim('[N]')}          清理旧会话，保留最近 N 个`,
        `  ${chalk.cyan('/status')}                        显示当前状态（模型/上下文/费用）`,
        '',
        chalk.bold('  费用与后台任务'),
        `  ${chalk.cyan('/cost')}                          显示本次会话 Token 消耗与费用估算`,
        `  ${chalk.cyan('/tasks')}                         查看后台任务列表`,
        `  ${chalk.cyan('/tasks')} ${chalk.dim('<id>')}                   查看指定任务详情和输出`,
        `  ${chalk.cyan('/tasks cancel')} ${chalk.dim('<id>')}            取消运行中的后台任务`,
        '',
        chalk.bold('  界面与操作'),
        `  ${chalk.cyan('/clear')}                         清空对话历史`,
        `  ${chalk.cyan('/exit')}  或  ${chalk.cyan('/quit')}             退出程序`,
        '',
        chalk.bold('  快捷键'),
        `  ${chalk.cyan('Tab')}        自动补全斜杠命令和文件路径`,
        `  ${chalk.cyan('↑ / ↓')}     浏览历史输入`,
        `  ${chalk.cyan('Ctrl+C')}     中断当前 AI 请求 / 清空当前输入行`,
        `  ${chalk.cyan('Ctrl+L')}     清屏`,
        `  ${chalk.cyan('Ctrl+D')}     退出程序`,
        '',
        chalk.bold('  输入技巧'),
        `  ${chalk.cyan('@file:路径')}   引用文件内容注入对话`,
        `  ${chalk.cyan('@dir:路径')}    引用目录结构注入对话`,
        `  ${chalk.cyan('@image:路径')}  引用图片（Vision 模型）`,
        `  ${chalk.dim('"""')} 开始多行输入，再次输入 ${chalk.dim('"""')} 结束`,
        `  在 ${chalk.dim('~/.my-claude-code/mcp.json')} 中配置 MCP Server`,
        '',
      ].join('\n'),
    },
  ];
}

// ── 公共帮助渲染函数 ─────────────────────────────────────────

/**
 * 显示交互式帮助 TUI
 *
 * 用 ←→（或 ↑↓）方向键在四个分类之间切换，实时重绘内容区域，
 * 按 q / Enter / Escape 退出。非 TTY 环境降级为一次性打印所有内容。
 *
 * @param directCategory 直接跳转到指定分类编号（"1"/"2"/"3"/"4"），不进入交互模式
 */
export async function printHelp(directCategory?: string): Promise<void> {
  const CATS = buildCategories();

  // ── /help 1/2/3 直接跳转（不进交互模式）────────────────────
  if (directCategory) {
    const idx = parseInt(directCategory, 10) - 1;
    if (idx >= 0 && idx < CATS.length) {
      // eslint-disable-next-line no-console
      console.log(CATS[idx].content);
      return;
    }
  }

  // ── 非 TTY 降级：一次性打印全部 ─────────────────────────────
  if (!process.stdin.isTTY) {
    for (const cat of CATS) {
      // eslint-disable-next-line no-console
      console.log(`\n${chalk.bold.cyan('  ' + cat.label)}\n${cat.content}`);
    }
    return;
  }

  // ── 交互式 TUI ───────────────────────────────────────────────
  let currentIdx = 0;
  let drawnLineCount = 0; // 记录上次渲染输出了多少行，用于擦除重绘

  /**
   * 渲染标签栏 + 内容区，并记录行数
   * 使用 ANSI 序列 `\x1b[nF\x1b[0J` 先跳回顶部并清除，再重绘
   */
  const render = (idx: number): void => {
    // 擦除上次渲染内容（跳到渲染起始行，清除到屏幕末尾）
    if (drawnLineCount > 0) {
      process.stdout.write(`\x1b[${drawnLineCount}F\x1b[0J`);
    }

    // 标签栏：三个分类，当前分类高亮
    const tabBar = CATS.map((cat, i) => {
      const num = chalk.dim(`${i + 1}`);
      if (i === idx) {
        return chalk.bold.cyan(`▶ ${num} ${cat.label}`);
      }
      return chalk.dim(`  ${num} ${cat.label}`);
    }).join(chalk.dim('  ·  '));

    const hint = chalk.dim('← → 切换   q 退出');
    const sep = chalk.dim('─'.repeat(64));

    const output = `\n  ${tabBar}    ${hint}\n  ${sep}\n${CATS[idx].content}`;
    process.stdout.write(output);

    // 统计本次渲染输出的行数（\n 数量）以便下次擦除
    drawnLineCount = (output.match(/\n/g) ?? []).length;
  };

  render(0);

  // 进入 raw 模式捕获方向键（无需 Enter）
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');

  await new Promise<void>((resolve) => {
    const onKey = (key: string): void => {
      // 左方向键 / 上方向键 → 上一分类
      if (key === '\x1b[D' || key === '\x1bOD' || key === '\x1b[A' || key === '\x1bOA') {
        currentIdx = (currentIdx - 1 + CATS.length) % CATS.length;
        render(currentIdx);
        return;
      }
      // 右方向键 / 下方向键 → 下一分类
      if (key === '\x1b[C' || key === '\x1bOC' || key === '\x1b[B' || key === '\x1bOB') {
        currentIdx = (currentIdx + 1) % CATS.length;
        render(currentIdx);
        return;
      }
      // 数字键 1/2/3/4 直接跳
      if (key === '1' || key === '2' || key === '3' || key === '4') {
        const target = parseInt(key, 10) - 1;
        if (target < CATS.length && target !== currentIdx) {
          currentIdx = target;
          render(currentIdx);
        }
        return;
      }
      // q / Enter / Escape / Ctrl+C → 退出帮助
      if (key === 'q' || key === '\r' || key === '\n' || key === '\x1b' || key === '\x03') {
        process.stdin.off('data', onKey);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write('\n'); // 退出后换行，避免粘连到 prompt
        resolve();
      }
    };

    process.stdin.on('data', onKey);
  });
}
