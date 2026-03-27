/**
 * /doctor 诊断命令
 *
 * 检查运行环境、API 配置、工具依赖、MCP 连通性、记忆文件等，
 * 帮助用户快速定位配置或环境问题。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execSync } from 'node:child_process';
import chalk from 'chalk';
import type { CommandContext } from './context.js';

// ── 内部工具 ──────────────────────────────────────────────────

interface CheckResult {
  label: string;
  status: 'ok' | 'warn' | 'error' | 'info';
  detail?: string;
}

function ok(label: string, detail?: string): CheckResult {
  return { label, status: 'ok', detail };
}
function warn(label: string, detail?: string): CheckResult {
  return { label, status: 'warn', detail };
}
function err(label: string, detail?: string): CheckResult {
  return { label, status: 'error', detail };
}
function info(label: string, detail?: string): CheckResult {
  return { label, status: 'info', detail };
}

function renderCheck(c: CheckResult): string {
  const icons = { ok: chalk.green('✓'), warn: chalk.yellow('⚠'), error: chalk.red('✗'), info: chalk.cyan('ℹ') };
  const colors = { ok: chalk.green, warn: chalk.yellow, error: chalk.red, info: chalk.cyan };
  const icon = icons[c.status];
  const label = colors[c.status](c.label);
  const detail = c.detail ? chalk.dim(` — ${c.detail}`) : '';
  return `  ${icon} ${label}${detail}`;
}

/** 执行 shell 命令并返回输出（失败时返回 null） */
function tryExec(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: 'pipe', encoding: 'utf-8' }).trim();
  } catch {
    return null;
  }
}

/** 检查文件是否存在 */
function fileExists(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

/** 获取文件大小（字节），文件不存在返回 -1 */
function fileSize(p: string): number {
  try {
    return fs.statSync(p).size;
  } catch {
    return -1;
  }
}

// ── 各项检测 ──────────────────────────────────────────────────

function checkNodeVersion(): CheckResult {
  const version = process.version; // 例如 "v20.11.0"
  const major = parseInt(version.slice(1).split('.')[0], 10);
  if (major >= 20) {
    return ok('Node.js 版本', version);
  }
  if (major >= 18) {
    return warn('Node.js 版本', `${version} — 推荐 v20+`);
  }
  return err('Node.js 版本', `${version} — 需要 v18+（当前版本过旧）`);
}

function checkApiKey(): CheckResult {
  const key = process.env.LLM_API_KEY;
  if (!key) {
    // 尝试读取持久化配置
    const configFile = path.join(os.homedir(), '.my-claude-code', 'config.json');
    if (fileExists(configFile)) {
      try {
        const config = JSON.parse(fs.readFileSync(configFile, 'utf-8'));
        const providers = config?.providers ?? {};
        const hasKey = Object.values(providers).some(
          (p: unknown) => typeof p === 'object' && p !== null && (p as Record<string, unknown>).apiKey,
        );
        if (hasKey) {
          return ok('API Key', '已通过配置文件设置');
        }
      } catch {
        // ignore
      }
    }
    return err('API Key', 'LLM_API_KEY 未设置，且配置文件中无有效 Key（运行 /init 配置）');
  }
  const masked = key.slice(0, 4) + '****' + key.slice(-4);
  return ok('API Key', `已从环境变量读取 (${masked})`);
}

function checkConfigFile(): CheckResult {
  const configFile = path.join(os.homedir(), '.my-claude-code', 'config.json');
  if (!fileExists(configFile)) {
    return warn('配置文件', `未找到 ${configFile}（运行 /init 初始化）`);
  }
  try {
    const content = fs.readFileSync(configFile, 'utf-8');
    JSON.parse(content); // 验证 JSON 格式
    const size = fileSize(configFile);
    return ok('配置文件', `${configFile} (${size} B)`);
  } catch {
    return err('配置文件', `${configFile} — JSON 格式无效`);
  }
}

function checkMemoryFiles(workingDir: string): CheckResult[] {
  const results: CheckResult[] = [];

  const globalMemory = path.join(os.homedir(), '.my-claude-code', 'MEMORY.md');
  if (fileExists(globalMemory)) {
    const size = fileSize(globalMemory);
    results.push(ok('全局 MEMORY.md', `${globalMemory} (${size} B)`));
  } else {
    results.push(info('全局 MEMORY.md', '未创建（运行 /memory global add 创建）'));
  }

  const projectMemory = path.join(workingDir, '.my-claude-code', 'MEMORY.md');
  if (fileExists(projectMemory)) {
    const size = fileSize(projectMemory);
    results.push(ok('项目 MEMORY.md', `${projectMemory} (${size} B)`));
  } else {
    results.push(info('项目 MEMORY.md', '未创建（运行 /memory add 创建）'));
  }

  return results;
}

function checkGit(): CheckResult {
  const version = tryExec('git --version');
  if (!version) {
    return warn('Git', '未安装或不在 PATH 中（Git 工具将不可用）');
  }
  const inRepo = tryExec('git rev-parse --is-inside-work-tree');
  if (inRepo !== 'true') {
    return ok('Git', `${version} — 当前目录不是 Git 仓库`);
  }
  const branch = tryExec('git branch --show-current') ?? '未知分支';
  return ok('Git', `${version} — 当前分支: ${branch}`);
}

function checkMCPConfig(): CheckResult {
  const mcpFile = path.join(os.homedir(), '.my-claude-code', 'mcp.json');
  if (!fileExists(mcpFile)) {
    return info('MCP 配置', '未找到 ~/.my-claude-code/mcp.json（可选）');
  }
  try {
    const content = fs.readFileSync(mcpFile, 'utf-8');
    const config = JSON.parse(content) as { servers?: unknown[] };
    const count = Array.isArray(config.servers) ? config.servers.length : 0;
    return ok('MCP 配置', `${mcpFile} — ${count} 个 Server`);
  } catch {
    return err('MCP 配置', `${mcpFile} — JSON 格式无效`);
  }
}

function checkCodeIndex(workingDir: string): CheckResult {
  const indexFile = path.join(workingDir, '.my-claude-code', 'code-index.json');
  if (!fileExists(indexFile)) {
    return info('代码索引', '未构建（运行 /index 生成）');
  }
  try {
    const content = fs.readFileSync(indexFile, 'utf-8');
    const idx = JSON.parse(content) as { totalFiles?: number; totalSymbols?: number; builtAt?: string };
    const time = idx.builtAt ? new Date(idx.builtAt).toLocaleString() : '未知';
    return ok('代码索引', `${idx.totalFiles ?? 0} 文件, ${idx.totalSymbols ?? 0} 符号 — 构建于 ${time}`);
  } catch {
    return warn('代码索引', `${indexFile} — 格式有误，建议运行 /index 重建`);
  }
}

function checkMCPConnections(ctx: CommandContext): CheckResult[] {
  const mcpManager = ctx.mcpManager;
  if (!mcpManager) return [info('MCP 连接', '未初始化')];
  const count = mcpManager.connectedCount;
  if (count === 0) return [info('MCP 连接', '无已连接的 MCP Server')];
  return [ok('MCP 连接', `${count} 个 Server 已连接`)];
}

function checkSessionDir(): CheckResult {
  const sessionDir = path.join(os.homedir(), '.my-claude-code', 'sessions');
  if (!fileExists(sessionDir)) {
    return info('会话目录', '尚无保存的会话');
  }
  try {
    const files = fs.readdirSync(sessionDir).filter((f) => f.endsWith('.json'));
    const size = files
      .map((f) => fileSize(path.join(sessionDir, f)))
      .reduce((a, b) => a + b, 0);
    const kb = (size / 1024).toFixed(1);
    return ok('会话目录', `${files.length} 个会话文件, ${kb} KB`);
  } catch {
    return warn('会话目录', '无法读取会话目录');
  }
}

// ── 主函数 ────────────────────────────────────────────────────

export async function cmdDoctor(ctx: CommandContext): Promise<void> {
  const workingDir = process.cwd();

  // eslint-disable-next-line no-console
  console.log('');
  // eslint-disable-next-line no-console
  console.log(chalk.bold.cyan('  ╭─ 🩺 诊断报告 ─────────────────────────────'));

  const sections: { title: string; checks: CheckResult[] }[] = [
    {
      title: '运行环境',
      checks: [checkNodeVersion(), checkGit()],
    },
    {
      title: 'API 配置',
      checks: [checkApiKey(), checkConfigFile()],
    },
    {
      title: '记忆与索引',
      checks: [...checkMemoryFiles(workingDir), checkCodeIndex(workingDir)],
    },
    {
      title: 'MCP 扩展',
      checks: [checkMCPConfig(), ...checkMCPConnections(ctx)],
    },
    {
      title: '会话存储',
      checks: [checkSessionDir()],
    },
  ];

  let totalOk = 0;
  let totalWarn = 0;
  let totalErr = 0;

  for (const section of sections) {
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  │`));
    // eslint-disable-next-line no-console
    console.log(chalk.dim(`  ├─ `) + chalk.bold(section.title));
    for (const c of section.checks) {
      // eslint-disable-next-line no-console
      console.log('  │  ' + renderCheck(c).trimStart());
      if (c.status === 'ok') totalOk++;
      else if (c.status === 'warn') totalWarn++;
      else if (c.status === 'error') totalErr++;
    }
  }

  // eslint-disable-next-line no-console
  console.log(chalk.dim(`  │`));
  // eslint-disable-next-line no-console
  console.log(chalk.bold.cyan('  ╰────────────────────────────────────────────'));

  // 摘要
  const parts: string[] = [];
  if (totalOk > 0) parts.push(chalk.green(`${totalOk} 项正常`));
  if (totalWarn > 0) parts.push(chalk.yellow(`${totalWarn} 项警告`));
  if (totalErr > 0) parts.push(chalk.red(`${totalErr} 项错误`));

  // eslint-disable-next-line no-console
  console.log('');
  // eslint-disable-next-line no-console
  console.log(chalk.dim('  摘要: ') + parts.join(chalk.dim(' · ')));

  if (totalErr > 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.red('  ❗ 发现错误项，请根据提示进行修复。'));
  } else if (totalWarn > 0) {
    // eslint-disable-next-line no-console
    console.log(chalk.yellow('  ⚠  有警告项，建议检查。'));
  } else {
    // eslint-disable-next-line no-console
    console.log(chalk.green('  ✓  环境配置一切正常！'));
  }
  // eslint-disable-next-line no-console
  console.log('');
}
