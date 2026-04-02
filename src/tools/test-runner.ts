/**
 * test_runner 工具
 *
 * 自动检测项目测试框架并执行测试。支持:
 * - 运行全部测试
 * - 运行指定文件/目录的测试
 * - 运行匹配模式的测试
 * - 自动检测 vitest/jest/mocha/pytest/go test 等框架
 *
 * 输出包含结构化的测试结果摘要，方便 Agent 分析失败原因并修复。
 */

import { exec } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';

// ── 参数定义 ────────────────────────────────────────────────────

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    target: {
      type: 'string',
      description:
        '测试目标：可以是文件路径（如 "tests/unit/foo.test.ts"）、目录（如 "tests/unit/"）、测试名称模式（如 "user login"）。留空则运行全部测试。',
    },
    framework: {
      type: 'string',
      description:
        '测试框架（可选，通常自动检测）。可选值: vitest, jest, mocha, pytest, go, cargo, npm',
      enum: ['vitest', 'jest', 'mocha', 'pytest', 'go', 'cargo', 'npm'],
    },
    grep: {
      type: 'string',
      description: '按名称模式过滤测试用例（grep/filter），只运行匹配的测试。',
    },
    watch: {
      type: 'boolean',
      description: '是否以 watch 模式运行（不推荐在 Agent 模式下使用）。默认 false。',
      default: false,
    },
    cwd: {
      type: 'string',
      description: '测试执行的工作目录，默认项目根目录。',
    },
  },
};

// ── 框架检测 ────────────────────────────────────────────────────

type TestFramework = 'vitest' | 'jest' | 'mocha' | 'pytest' | 'go' | 'cargo' | 'npm';

interface DetectedFramework {
  framework: TestFramework;
  command: string;
}

/** 从 package.json 的 scripts.test 推断框架 */
function detectFromPackageJson(workingDir: string): DetectedFramework | null {
  const pkgPath = path.join(workingDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;

  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>;
    const scripts = pkg.scripts as Record<string, string> | undefined;
    const devDeps = pkg.devDependencies as Record<string, string> | undefined;
    const deps = pkg.dependencies as Record<string, string> | undefined;

    // 优先检查 devDependencies 中的测试框架
    if (devDeps?.vitest || deps?.vitest) {
      return { framework: 'vitest', command: 'npx vitest run' };
    }
    if (devDeps?.jest || deps?.jest) {
      return { framework: 'jest', command: 'npx jest' };
    }
    if (devDeps?.mocha || deps?.mocha) {
      return { framework: 'mocha', command: 'npx mocha' };
    }

    // 通过 test script 内容推断
    const testScript = scripts?.test;
    if (testScript) {
      if (testScript.includes('vitest')) return { framework: 'vitest', command: 'npx vitest run' };
      if (testScript.includes('jest')) return { framework: 'jest', command: 'npx jest' };
      if (testScript.includes('mocha')) return { framework: 'mocha', command: 'npx mocha' };
      // 通用 npm test 兜底
      return { framework: 'npm', command: 'npm test' };
    }
  } catch {
    // package.json 解析失败
  }

  return null;
}

/** 检测项目使用的测试框架 */
function detectTestFramework(workingDir: string): DetectedFramework {
  // 1. Node.js 项目：从 package.json 推断
  const fromPkg = detectFromPackageJson(workingDir);
  if (fromPkg) return fromPkg;

  // 2. Python 项目
  if (
    fs.existsSync(path.join(workingDir, 'pytest.ini')) ||
    fs.existsSync(path.join(workingDir, 'setup.cfg')) ||
    fs.existsSync(path.join(workingDir, 'pyproject.toml'))
  ) {
    return { framework: 'pytest', command: 'python -m pytest' };
  }

  // 3. Go 项目
  if (fs.existsSync(path.join(workingDir, 'go.mod'))) {
    return { framework: 'go', command: 'go test ./...' };
  }

  // 4. Rust 项目
  if (fs.existsSync(path.join(workingDir, 'Cargo.toml'))) {
    return { framework: 'cargo', command: 'cargo test' };
  }

  // 5. 兜底：npm test
  return { framework: 'npm', command: 'npm test' };
}

// ── 命令构建 ────────────────────────────────────────────────────

/** 根据框架和参数构建完整的测试命令 */
function buildTestCommand(
  detected: DetectedFramework,
  target?: string,
  grep?: string,
  watch?: boolean,
): string {
  const parts = [detected.command];

  switch (detected.framework) {
    case 'vitest':
      if (target) parts.push(target);
      if (grep) parts.push(`--reporter=verbose`, `-t "${grep}"`);
      if (watch) parts.push('--watch');
      else if (!detected.command.includes('run')) parts.push('--run');
      break;

    case 'jest':
      if (target) parts.push(target);
      if (grep) parts.push(`-t "${grep}"`);
      if (watch) parts.push('--watch');
      parts.push('--no-coverage', '--forceExit');
      break;

    case 'mocha':
      if (target) parts.push(target);
      if (grep) parts.push(`--grep "${grep}"`);
      if (watch) parts.push('--watch');
      break;

    case 'pytest':
      if (target) parts.push(target);
      if (grep) parts.push(`-k "${grep}"`);
      parts.push('-v', '--tb=short');
      break;

    case 'go':
      if (target) {
        // go test 需要包路径
        parts[0] = `go test ${target}`;
      }
      if (grep) parts.push(`-run "${grep}"`);
      parts.push('-v');
      break;

    case 'cargo':
      if (target) parts.push(target);
      if (grep) parts.push(`-- "${grep}"`);
      break;

    case 'npm':
      if (target) parts.push('--', target);
      break;
  }

  return parts.join(' ');
}

// ── 结果解析 ────────────────────────────────────────────────────

/** 最大输出长度 */
const MAX_OUTPUT_LENGTH = 40_000;

/** 从测试输出中提取失败摘要 */
function extractFailureSummary(output: string, framework: TestFramework): string {
  const lines = output.split('\n');
  const failureLines: string[] = [];
  let inFailure = false;

  for (const line of lines) {
    // 检测失败行开始
    const isFailStart =
      line.includes('FAIL') ||
      line.includes('✗') ||
      line.includes('×') ||
      line.includes('✕') ||
      line.includes('FAILED') ||
      (framework === 'pytest' && line.includes('ERRORS')) ||
      (framework === 'vitest' && line.includes('AssertionError')) ||
      line.includes('Error:') ||
      line.includes('expect(') ||
      line.includes('assert');

    if (isFailStart) {
      inFailure = true;
    }

    if (inFailure) {
      failureLines.push(line);
      // 一段失败信息结束（空行或通过的测试行）
      if (line.trim() === '' && failureLines.length > 3) {
        inFailure = false;
      }
    }
  }

  if (failureLines.length === 0) return '';

  const summary = failureLines.join('\n');
  // 限制摘要长度
  if (summary.length > 5000) {
    return summary.slice(0, 5000) + '\n... (failure output truncated)';
  }
  return summary;
}

/** 从测试输出中提取统计信息 */
function extractTestStats(output: string): string {
  const lines = output.split('\n');

  // 匹配常见测试结果行
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    // vitest: "Tests  5 passed (5)"
    // jest: "Tests:  5 passed, 5 total"
    // pytest: "5 passed, 2 failed"
    // go: "ok / FAIL"
    if (
      line.includes('Tests') ||
      line.includes('passed') ||
      line.includes('failed') ||
      line.includes('Test Files') ||
      line.match(/^\d+ tests?/) ||
      line.startsWith('ok ') ||
      line.startsWith('FAIL')
    ) {
      // 取最后几行统计信息
      return lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 4)).join('\n').trim();
    }
  }

  return '';
}

// ── 工具创建 ────────────────────────────────────────────────────

export function createTestRunnerTool(workingDir: string): Tool {
  return {
    name: 'test_runner',
    description:
      '自动检测项目测试框架并执行测试。支持 vitest/jest/mocha/pytest/go/cargo 等框架。' +
      '可以运行全部测试、指定文件的测试、或按名称模式过滤。' +
      '输出包含结构化的测试结果摘要，方便分析失败原因并修复。' +
      '推荐在修改代码后使用此工具验证改动是否引入回归。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const target = params.target as string | undefined;
      const frameworkHint = params.framework as TestFramework | undefined;
      const grep = params.grep as string | undefined;
      const watch = params.watch as boolean | undefined;
      const cwd = params.cwd as string | undefined;

      const effectiveDir = cwd ? path.resolve(workingDir, cwd) : workingDir;

      // 检测或使用指定的框架
      let detected: DetectedFramework;
      if (frameworkHint) {
        // 用户指定了框架，构建默认命令
        const defaultCommands: Record<TestFramework, string> = {
          vitest: 'npx vitest run',
          jest: 'npx jest',
          mocha: 'npx mocha',
          pytest: 'python -m pytest',
          go: 'go test ./...',
          cargo: 'cargo test',
          npm: 'npm test',
        };
        detected = { framework: frameworkHint, command: defaultCommands[frameworkHint] };
      } else {
        detected = detectTestFramework(effectiveDir);
      }

      const command = buildTestCommand(detected, target, grep, watch);

      // 超时 5 分钟（测试可能比较慢）
      const timeout = 300_000;

      return new Promise<ToolExecuteResult>((resolve) => {
        exec(
          command,
          {
            cwd: effectiveDir,
            timeout,
            maxBuffer: 10 * 1024 * 1024, // 10MB
            env: {
              ...process.env,
              FORCE_COLOR: '0', // 禁用颜色输出，方便解析
              CI: '1', // 模拟 CI 环境，禁用交互
              NODE_OPTIONS: process.env.NODE_OPTIONS ?? '',
            },
          },
          (error, stdout, stderr) => {
            // exec 回调的 error 对象 code 是进程退出码（number），
            // 但 NodeJS.ErrnoException.code 类型为 string，需安全提取
            const rawCode = error ? (error as unknown as Record<string, unknown>).code : 0;
            const exitCode = typeof rawCode === 'number' ? rawCode : 1;
            const isTimeout = error?.message?.includes('TIMEOUT') || error?.killed === true;

            // 合并输出
            let output = stdout || '';
            if (stderr) {
              // 过滤 stderr 中的噪音（如 warning、debug 信息）
              const stderrFiltered = stderr
                .split('\n')
                .filter(
                  (l) =>
                    !l.includes('ExperimentalWarning') &&
                    !l.includes('DeprecationWarning') &&
                    l.trim() !== '',
                )
                .join('\n');
              if (stderrFiltered) {
                output += '\n--- stderr ---\n' + stderrFiltered;
              }
            }

            // 截断过长输出
            if (output.length > MAX_OUTPUT_LENGTH) {
              const head = output.slice(0, MAX_OUTPUT_LENGTH * 0.6);
              const tail = output.slice(-MAX_OUTPUT_LENGTH * 0.3);
              output =
                head +
                `\n\n[... 输出过长，已省略中间部分 (共 ${output.length} 字符) ...]\n\n` +
                tail;
            }

            // 提取统计和失败摘要
            const stats = extractTestStats(output);
            const failureSummary = exitCode !== 0 ? extractFailureSummary(output, detected.framework) : '';

            // 构建结构化结果
            const resultParts: string[] = [];

            resultParts.push(`## 测试执行结果`);
            resultParts.push(`- **框架**: ${detected.framework}`);
            resultParts.push(`- **命令**: \`${command}\``);
            resultParts.push(`- **工作目录**: ${effectiveDir}`);
            resultParts.push(`- **退出码**: ${isTimeout ? 'TIMEOUT' : exitCode}`);
            resultParts.push(`- **状态**: ${exitCode === 0 ? '✅ 全部通过' : '❌ 存在失败'}`);

            if (stats) {
              resultParts.push(`\n### 统计\n\`\`\`\n${stats}\n\`\`\``);
            }

            if (failureSummary) {
              resultParts.push(`\n### 失败详情\n\`\`\`\n${failureSummary}\n\`\`\``);
            }

            resultParts.push(`\n### 完整输出\n\`\`\`\n${output}\n\`\`\``);

            resolve({
              success: exitCode === 0,
              content: resultParts.join('\n'),
              metadata: {
                framework: detected.framework,
                command,
                exitCode: isTimeout ? 'TIMEOUT' : exitCode,
                hasFailures: exitCode !== 0,
              },
            });
          },
        );
      });
    },
  };
}
