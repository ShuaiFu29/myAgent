# MyAgent

终端 AI 编程助手 —— 类 Claude Code 的开源实现。

在终端中直接与 AI 结对编程：读写文件、执行命令、搜索代码、Git 操作，一切尽在命令行。

## 特性

- **多 LLM 支持** — Kimi/Moonshot、DeepSeek、OpenAI、Anthropic Claude、本地 Ollama，开箱即用
- **26+ 内置工具** — 文件读写、搜索、Diff 应用、Git 全系列、命令执行、Web 抓取等
- **MCP 协议支持** — 动态加载外部 MCP Server，无限扩展工具能力
- **交互式 REPL** — Markdown 渲染、代码高亮、自动补全、多行输入
- **会话管理** — 自动保存、恢复、搜索历史会话
- **对话分支** — 类似 Git 的对话分支管理，支持从任意位置分叉
- **代码库索引** — 支持 12 种语言的符号提取，实时文件监听增量更新
- **权限控制** — SAFE / MODERATE / DANGEROUS 三级权限，危险操作必须确认
- **成本追踪** — 实时追踪 Token 消耗与费用（人民币定价）
- **上下文压缩** — Token 逼近上限时自动压缩早期对话
- **结构化日志** — 完整的文件日志记录，方便调试和审计

## 快速开始

### 安装

```bash
# 需要 Node.js >= 22
npm install -g my-agent

# 或者从源码安装
git clone https://github.com/ShuaiFu29/myAgent.git
cd myAgent
pnpm install
pnpm build
npm link
```

### 配置 API Key

```bash
# 方式 1：环境变量
export LLM_API_KEY=your-api-key

# 方式 2：.env 文件
echo "LLM_API_KEY=your-api-key" > .env

# 方式 3：首次运行时自动进入初始化向导
my-agent
```

### 启动

```bash
# 交互模式（默认）
my-agent

# 指定 Provider
my-agent -p deepseek
my-agent -p openai
my-agent -p anthropic

# 单次执行模式
my-agent -m "解释一下这个项目的目录结构"

# 管道模式
echo "生成一个 hello world 程序" | my-agent --pipe

# 恢复上次会话
my-agent --resume
```

## 支持的 Provider

| Provider | 默认模型 | Base URL |
|----------|---------|----------|
| `kimi` (默认) | moonshot-v1-32k | api.moonshot.cn |
| `deepseek` | deepseek-chat | api.deepseek.com |
| `openai` | gpt-4o | api.openai.com |
| `openai-mini` | gpt-4o-mini | api.openai.com |
| `anthropic` | claude-opus-4-5 | api.anthropic.com |
| `claude-sonnet` | claude-sonnet-4-5 | api.anthropic.com |
| `claude-haiku` | claude-haiku-3-5 | api.anthropic.com |
| `local` | llama3 | localhost:11434 (Ollama) |

## 内置工具

### 文件操作
`read_file` · `write_file` · `apply_diff` · `patch_file` · `search_files` · `list_dir` · `glob_files` · `move_file` · `delete_file` · `create_directory`

### Git 操作
`git_status` · `git_diff` · `git_log` · `git_commit` · `git_branch` · `git_checkout` · `git_push` · `git_pull` · `git_stash` · `git_reset`

### 系统操作
`exec_command` · `system_shell` · `web_fetch`

### 代码分析
`find_symbol` — 基于代码索引的符号查找

## REPL 命令

在交互模式下，输入 `/` 开头的命令：

| 命令 | 说明 |
|------|------|
| `/help` | 显示帮助信息 |
| `/model <name>` | 切换模型 |
| `/provider <name>` | 切换 Provider |
| `/clear` | 清除对话历史 |
| `/compact` | 压缩上下文 |
| `/save` | 保存当前会话 |
| `/sessions` | 管理历史会话 |
| `/conv` | 命名对话管理 |
| `/branch` | 对话分支管理 |
| `/memory` | 持久记忆管理 |
| `/plan` | AI 生成分步计划 |
| `/monitor` | AI 行为监控与分析 |
| `/init` | 重新配置 |
| `/doctor` | 诊断工具 |
| `/cost` | 查看本次消耗 |
| `/exit` | 退出 |

## 上下文引用

在消息中使用 `@` 引用文件或目录：

```
@file:src/index.ts 解释一下这个文件
@dir:src/core 分析这个目录的架构
@image:screenshot.png 这个截图中的问题是什么
```

## MCP Server 配置

在项目目录或 `~/.my-agent/` 下创建 `mcp.json`：

```json
{
  "mcpServers": {
    "my-server": {
      "command": "npx",
      "args": ["-y", "@some/mcp-server"],
      "env": {
        "API_KEY": "xxx"
      }
    }
  }
}
```

## 配置

### 配置优先级

1. CLI 参数（最高）
2. 环境变量
3. 配置文件 `~/.my-agent/config.json`
4. 默认值（最低）

### 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `LLM_API_KEY` | API Key | — |
| `LLM_BASE_URL` | API 基础 URL | Provider 默认 |
| `LLM_MODEL` | 模型名称 | Provider 默认 |
| `AUTO_APPROVE` | 自动批准中等风险操作 | `false` |
| `MAX_ITERATIONS` | 最大工具迭代次数 | `50` |
| `NO_PARALLEL_TOOLS` | 禁用并发工具执行 | `false` |
| `LOG_LEVEL` | 日志级别（debug/info） | `info` |
| `LOG_CONSOLE` | 输出日志到控制台 | `false` |

### CLI 参数

```
my-agent [options]

选项：
  -p, --provider <name>     LLM Provider 名称（默认: kimi）
  --model <name>             模型名称
  -m, --message <text>       非交互模式：执行一次后退出
  -k, --api-key <key>        API Key
  -u, --base-url <url>       API Base URL
  --auto-approve             自动批准中等风险操作
  --pipe                     管道模式（纯文本输出）
  --max-iterations <n>       最大迭代次数（默认: 50）
  --no-parallel-tools        禁用并发工具执行
  --resume [sessionId]       恢复会话
  -V, --version              显示版本号
  -h, --help                 显示帮助
```

## 项目架构

```
src/
├── core/           # 核心引擎
│   ├── agent-loop.ts         # ReAct 主循环
│   ├── context-manager.ts    # 上下文与 Token 管理
│   ├── config.ts             # 配置加载（Zod 验证）
│   ├── permission.ts         # 权限控制
│   ├── session.ts            # 会话持久化
│   ├── code-indexer.ts       # 代码库索引
│   ├── cost-tracker.ts       # 成本追踪
│   └── ...
├── cli/            # 终端界面
│   ├── repl.ts               # REPL 主循环
│   ├── renderer.ts           # Markdown 渲染
│   ├── commands/             # 斜杠命令
│   └── ...
├── llm/            # LLM Provider
│   ├── openai-compat.ts      # OpenAI 兼容接口
│   └── anthropic.ts          # Anthropic 原生
├── tools/          # 工具系统（26+ 工具）
├── mcp/            # MCP 协议支持
├── skills/         # 技能编排系统
└── index.ts        # 主入口
```

## 开发

```bash
# 安装依赖
pnpm install

# 开发模式运行
pnpm dev

# 类型检查
pnpm typecheck

# 代码检查
pnpm lint
pnpm lint:fix

# 格式化
pnpm format

# 单元测试
pnpm test

# 全部测试（含集成测试和 E2E）
pnpm test:all

# 覆盖率报告
pnpm test:cov

# 完整检查（typecheck + lint + test）
pnpm check

# 构建
pnpm build
```

## 技术栈

- **语言**: TypeScript (ES2023, strict mode)
- **运行时**: Node.js >= 22
- **LLM SDK**: openai, @anthropic-ai/sdk
- **MCP**: @modelcontextprotocol/sdk
- **构建**: tsup (ESM)
- **测试**: vitest + @vitest/coverage-v8
- **验证**: zod
- **CLI**: commander, chalk, marked-terminal

## License

MIT
