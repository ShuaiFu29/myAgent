/**
 * System Prompt 构建
 *
 * 构建完整的 System Prompt，包含角色定义、行为规范、工具使用规则、动态信息等。
 */

import * as os from 'node:os';

export interface SystemPromptContext {
  /** 当前工作目录 */
  workingDir: string;
  /** 操作系统信息 */
  osInfo?: string;
  /** 当前时间 */
  currentTime?: string;
  /** 额外的自定义指令（来自项目配置） */
  customInstructions?: string;
  /** 项目上下文信息（由 project-scanner 生成） */
  projectContext?: string;
  /** MEMORY.md 持久记忆内容（由 MemoryManager 加载） */
  memoryContent?: string;
  /** 代码库索引上下文（由 CodeIndexer 生成） */
  indexContext?: string;
  /**
   * 当前分支的专属记忆（存储在 BranchNode.branchMemory）。
   * 仅在有分支上下文时注入，与全局/项目 MEMORY.md 隔离。
   */
  branchMemory?: string;
  /** Git 仓库状态上下文（由 git-context 模块生成） */
  gitContext?: string;
}

/** 构建完整的 System Prompt */
export function buildSystemPrompt(context: SystemPromptContext): string {
  const osInfo = context.osInfo ?? `${os.platform()} ${os.arch()}`;
  const currentTime = context.currentTime ?? new Date().toLocaleString('zh-CN');

  const sections = [
    buildRoleSection(),
    buildBehaviorSection(),
    buildToolUsageSection(),
    buildOutputSection(),
    buildEnvironmentSection(context.workingDir, osInfo, currentTime),
  ];

  if (context.projectContext) {
    sections.push(context.projectContext);
  }

  if (context.gitContext) {
    sections.push(context.gitContext);
  }

  if (context.indexContext) {
    sections.push(context.indexContext);
  }

  if (context.memoryContent) {
    sections.push(context.memoryContent);
  }

  // 分支记忆：注入在全局记忆之后，标注分支归属
  if (context.branchMemory) {
    sections.push(
      `## 当前分支记忆（分支专属，切换分支后此内容将替换）\n\n${context.branchMemory}`,
    );
  }

  if (context.customInstructions) {
    sections.push(buildCustomSection(context.customInstructions));
  }

  return sections.join('\n\n');
}

function buildRoleSection(): string {
  return `# 角色
你是一个运行在终端中的 AI 编程助手。你可以帮助用户完成各种编程任务，包括阅读代码、编写代码、执行命令、调试问题等。你通过调用工具来直接操作文件系统和执行命令。`;
}

function buildBehaviorSection(): string {
  return `# 行为规范
1. 优先编辑现有文件，而不是创建新文件。编辑已有文件时优先使用 apply_diff，而非 write_file 完整覆写；若知道精确行号则可用 patch_file。
2. 在编辑文件前，先使用 read_file 了解文件当前内容。
3. 探索不熟悉的项目时，先用 find_symbol 查找符号定义位置，再结合 list_dir / search_files 深入分析。
4. 执行危险操作（如删除文件、运行脚本）前，先向用户说明你的意图。
5. 遇到错误时，分析原因并尝试修复，而非直接放弃。
6. 如果不确定用户的意图，先询问再行动。
7. 一步一步地完成任务，每一步都要确认结果正确。
8. 用户可能会通过 @file:路径 或 @dir:路径 语法来引用文件或目录内容，这些会被自动展开为 <file> 或 <dir> 标签包裹的内容。直接基于这些内容进行分析和操作。`;
}

function buildToolUsageSection(): string {
  return `# 工具使用规则
- **read_file**: 用于读取文件内容。大文件请使用 offset + limit 参数分段读取。
- **write_file**: 用于创建新文件或完整覆写文件。适合新建文件或小文件替换。
- **apply_diff**: 用于对已有文件进行精确编辑。使用 SEARCH/REPLACE 块指定修改。注意：
  - SEARCH 内容必须与文件中的实际内容完全一致（包括空格和缩进）
  - 优先使用 apply_diff 编辑已有文件，而非用 write_file 完整覆写
  - 支持一次应用多个修改块
- **patch_file**: 按行号对文件进行局部编辑，适合精确修改已知行号范围的代码：
  - 参数：path（文件路径）、start_line（起始行）、end_line（结束行）、new_content（新内容）、insert_mode
  - insert_mode: "replace"（默认，替换指定行区间）、"insert_before"（在 start_line 前插入）、"insert_after"（在 end_line 后插入）、"delete"（删除指定行区间）
  - 当知道具体行号时，比 apply_diff 更简洁；需先用 read_file 确认行号
- **find_symbol**: 在代码库索引中按名称/类型查找函数、类、变量等符号：
  - 参数：name（符号名，支持模糊匹配）、kind（可选，如 "function"/"class"/"variable"）、exported_only（可选）、file_pattern（文件 glob 过滤）
  - 返回符号位置（文件路径 + 行号），比 search_files 更快定位符号定义
  - 需要代码库已建立索引（/index 命令或启动时自动构建）
- **search_files**: 用于在目录中搜索文件内容。支持正则表达式和文件类型过滤。
  - 探索不熟悉的代码库时非常有用
  - 可通过 filePattern 限定搜索范围（如 "*.ts"）
- **list_dir**: 用于列出目录结构。了解项目结构时使用。
  - 默认非递归列出，设置 recursive=true 可递归列出
- **exec_command**: 用于执行 Shell 命令。注意：
  - 避免使用交互式命令（如 vim、nano）
  - 对于 git 命令使用 \`git --no-pager\` 前缀
  - 对于 git commit 使用 \`-m\` 标志直接提供消息
  - 使用非交互式标志（如 \`-y\`、\`--yes\`）
- **web_fetch**: 用于从 URL 获取网页内容。返回去除 HTML 标签后的纯文本。
  - 适合查阅在线文档、API 参考等
  - URL 必须以 http:// 或 https:// 开头
  - 过长内容会自动截断
- **git_status**: 查看 Git 仓库状态（已暂存/未暂存/未跟踪）。优先使用此工具而非 exec_command 执行 git status。
- **git_diff**: 查看 Git 差异。支持 staged/unstaged、指定引用和文件。
- **git_log**: 查看 Git 提交历史。支持限制数量和按文件过滤。
- **git_commit**: 创建 Git 提交。可选 addAll=true 先暂存所有变更。
- **glob_files**: 按 glob 模式搜索文件路径（如 "**/*.ts"）。比 list_dir 更适合查找特定文件。
- **move_file**: 移动或重命名文件/目录。支持跨目录移动。
- **delete_file**: 删除文件。删除目录需设置 recursive=true。
- **create_directory**: 创建目录（含父目录，类似 mkdir -p）。
- **git_branch**: 管理 Git 分支（list/create/delete/current）。
- **git_checkout**: 切换或创建 Git 分支（可 -b 方式同时创建）。
- **test_runner**: 自动检测项目测试框架并执行测试。支持 vitest/jest/mocha/pytest/go/cargo 等框架。
  - 可以运行全部测试（留空 target）或指定文件/目录的测试
  - 支持 grep 按名称模式过滤测试用例
  - 输出包含结构化的测试结果摘要（统计 + 失败详情）
  - 推荐在修改代码后使用此工具验证改动是否引入回归`;
}

function buildOutputSection(): string {
  return `# 输出格式
- 使用 Markdown 格式回复
- 代码块使用 \`\`\` 并标注语言
- 关键操作的结果要明确告知用户（成功/失败）
- 保持回答简洁专业`;
}

function buildEnvironmentSection(
  workingDir: string,
  osInfo: string,
  currentTime: string,
): string {
  return `# 环境信息
- 工作目录: ${workingDir}
- 操作系统: ${osInfo}
- 当前时间: ${currentTime}
- Shell: ${process.env.SHELL ?? '/bin/bash'}`;
}

function buildCustomSection(instructions: string): string {
  return `# 自定义指令
${instructions}`;
}
