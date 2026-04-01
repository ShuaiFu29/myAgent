# myAgent 架构文档


## 目录

1. [项目概述](#1-项目概述)
2. [设计哲学](#2-设计哲学)
3. [系统架构总览](#3-系统架构总览)
4. [目录结构](#4-目录结构)
5. [启动流程](#5-启动流程)
6. [核心模块详解](#6-核心模块详解)
   - 6.1 [ReAct Agent Loop](#61-react-agent-loop)
   - 6.2 [LLM Provider 抽象层](#62-llm-provider-抽象层)
   - 6.3 [工具系统](#63-工具系统)
   - 6.4 [权限系统](#64-权限系统)
   - 6.5 [上下文管理](#65-上下文管理)
   - 6.6 [上下文压缩](#66-上下文压缩)
   - 6.7 [会话管理](#67-会话管理)
   - 6.8 [对话与分支管理](#68-对话与分支管理)
   - 6.9 [记忆系统](#69-记忆系统)
   - 6.10 [代码索引器](#610-代码索引器)
   - 6.11 [项目扫描器](#611-项目扫描器)
   - 6.12 [System Prompt 构建](#612-system-prompt-构建)
   - 6.13 [费用追踪](#613-费用追踪)
   - 6.14 [MCP 集成](#614-mcp-集成)
   - 6.15 [Skill 编排系统](#615-skill-编排系统)
   - 6.16 [错误处理与重试](#616-错误处理与重试)
   - 6.17 [编辑追踪与撤销](#617-编辑追踪与撤销)
   - 6.18 [AI 行为追踪](#618-ai-行为追踪)
   - 6.19 [后台任务管理](#619-后台任务管理)
   - 6.20 [结构化日志](#620-结构化日志)
7. [CLI / REPL 交互层](#7-cli--repl-交互层)
8. [配置系统](#8-配置系统)
9. [数据流与交互时序](#9-数据流与交互时序)
10. [安全模型](#10-安全模型)
11. [性能优化策略](#11-性能优化策略)
12. [功能清单](#12-功能清单)
13. [技术栈](#13-技术栈)
14. [测试策略](#14-测试策略)

---

## 1. 项目概述

myAgent 是一个 **终端原生的 AI 编程助手**，以 Claude Code 为参考设计，运行在命令行中，通过 ReAct（Reasoning + Acting）范式实现自主代码编写、调试和项目管理。

**核心定位**:
- 纯终端 CLI 交互，无需 IDE 插件
- 支持多模型供应商（Kimi / DeepSeek / OpenAI / Anthropic / Ollama 本地模型）
- 内置 26+ 编程工具，覆盖文件操作、Git、搜索、Web 等
- 支持 MCP（Model Context Protocol）协议扩展
- Git 风格的对话分支管理
- 持久化记忆系统

---

## 2. 设计哲学

| 原则 | 具体体现 |
|------|---------|
| **接口抽象** | `LLMProvider` 统一接口屏蔽不同模型 SDK 差异，上层代码无感知 |
| **安全默认** | 三级权限系统，危险操作始终需要用户确认 |
| **渐进式上下文** | 精确 token 计数 + 智能压缩，在有限上下文窗口内最大化信息密度 |
| **可观测性** | 结构化日志 + AI 行为追踪 + 费用统计，全链路可审计 |
| **可扩展性** | 工具注册表 + MCP 协议 + Skill 编排，三层扩展机制 |
| **容错性** | 指数退避重试 + 死循环检测 + 优雅降级，对 LLM 不稳定性的系统性应对 |

---

## 3. 系统架构总览

```
┌──────────────────────────────────────────────────────────────────┐
│                         CLI / REPL 交互层                        │
│  ┌──────────┐ ┌────────────┐ ┌──────────┐ ┌──────────────────┐  │
│  │ 斜杠命令  │ │ Markdown   │ │ Tab 补全  │ │ @file/@dir/@image│  │
│  │ 处理器    │ │ 渲染引擎   │ │ 自动完成  │ │ 上下文引用       │  │
│  └──────────┘ └────────────┘ └──────────┘ └──────────────────┘  │
├──────────────────────────────────────────────────────────────────┤
│                       核心引擎层 (Core)                          │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │                     AgentLoop (ReAct)                      │  │
│  │  ┌──────────┐   ┌───────────┐   ┌───────────────────────┐ │  │
│  │  │ LLM 调用  │──→│ 工具执行   │──→│ 结果反馈 → 继续循环   │ │  │
│  │  └──────────┘   └───────────┘   └───────────────────────┘ │  │
│  └────────────────────────────────────────────────────────────┘  │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐           │
│  │ Context  │ │ Session  │ │ Memory   │ │ Branch   │           │
│  │ Manager  │ │ Manager  │ │ Manager  │ │ Manager  │           │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘           │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐           │
│  │ Code     │ │ Cost     │ │ Edit     │ │ AI Behav │           │
│  │ Indexer  │ │ Tracker  │ │ Tracker  │ │ Tracker  │           │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘           │
├──────────────────────────────────────────────────────────────────┤
│                       工具层 (Tools)                             │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐           │
│  │ 文件操作  │ │ Git 操作  │ │ 搜索工具  │ │ 系统命令  │           │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘           │
├──────────────────────────────────────────────────────────────────┤
│                       LLM 适配层                                 │
│  ┌────────────────────┐   ┌────────────────────┐                │
│  │ OpenAICompatProvider│   │ AnthropicProvider  │                │
│  │ (Kimi/DeepSeek/    │   │ (原生 SDK,         │                │
│  │  OpenAI/Ollama)    │   │  Extended Thinking) │                │
│  └────────────────────┘   └────────────────────┘                │
├──────────────────────────────────────────────────────────────────┤
│                       扩展层                                     │
│  ┌──────────┐ ┌──────────────────┐ ┌──────────────────────────┐ │
│  │ MCP 客户端│ │ Skill Orchestrator│ │ SubCommand Registry     │ │
│  └──────────┘ └──────────────────┘ └──────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

---

## 4. 目录结构

```
src/
├── index.ts                 # 主入口：CLI 参数解析、初始化、启动 REPL
├── core/                    # 核心引擎（39 个模块）
│   ├── agent-loop.ts        #   ReAct 循环主体
│   ├── types.ts             #   核心类型定义（LLMProvider / Tool / Message 等）
│   ├── config.ts            #   配置加载与 Zod 校验
│   ├── context-manager.ts   #   上下文与 token 管理
│   ├── compactor.ts         #   上下文压缩（LLM 摘要）
│   ├── system-prompt.ts     #   System Prompt 构建器
│   ├── session.ts           #   会话持久化
│   ├── conversation.ts      #   命名对话管理
│   ├── branch-manager.ts    #   Git 风格对话分支
│   ├── memory.ts            #   记忆系统（全局 + 项目级）
│   ├── code-indexer.ts      #   代码符号索引
│   ├── project-scanner.ts   #   项目结构扫描
│   ├── cost-tracker.ts      #   费用统计
│   ├── permission.ts        #   权限检查器
│   ├── retry.ts             #   重试策略（指数退避）
│   ├── edit-tracker.ts      #   文件编辑追踪 & 撤销
│   ├── ai-behavior-tracker.ts # AI 行为记录
│   ├── background-tasks.ts  #   后台任务管理
│   ├── sub-commands.ts      #   /run 子命令注册
│   ├── init-wizard.ts       #   首次使用向导
│   └── structured-logger.ts #   结构化日志系统
├── llm/                     # LLM 供应商适配
│   ├── openai-compat.ts     #   OpenAI 兼容协议（覆盖 Kimi/DeepSeek/OpenAI/Ollama）
│   └── anthropic.ts         #   Anthropic 原生 SDK（Extended Thinking）
├── tools/                   # 内置工具集（26 个）
│   ├── registry.ts          #   工具注册中心
│   ├── read-file.ts         #   读取文件
│   ├── write-file.ts        #   写入文件
│   ├── apply-diff.ts        #   差异补丁
│   ├── patch-file.ts        #   搜索替换修改
│   ├── exec-command.ts      #   执行 Shell 命令
│   ├── search-files.ts      #   文件内容搜索（ripgrep）
│   ├── glob-files.ts        #   文件名通配搜索
│   ├── list-dir.ts          #   目录浏览
│   ├── find-symbol.ts       #   符号查找
│   ├── git-*.ts             #   Git 系列工具（status/diff/commit/log/branch/push/pull/stash/reset）
│   ├── web-fetch.ts         #   网页内容获取
│   └── system-shell.ts      #   系统 Shell 集成
├── cli/                     # CLI 交互层
│   ├── repl.ts              #   REPL 主循环
│   ├── renderer.ts          #   Markdown / 代码高亮渲染
│   ├── completer.ts         #   Tab 自动补全
│   ├── context-refs.ts      #   @file/@dir/@image 引用解析
│   ├── help.ts              #   /help TUI 面板
│   ├── terminal-callbacks.ts #  流式输出回调
│   ├── input-history.ts     #   输入历史（跨会话持久化）
│   ├── multiline-input.ts   #   多行输入模式
│   ├── non-interactive.ts   #   非交互模式（-m 参数）
│   └── commands/            #   斜杠命令处理器
│       ├── index.ts
│       ├── branch-commands.ts
│       ├── session-commands.ts
│       ├── conversation-commands.ts
│       ├── provider-commands.ts
│       ├── context-commands.ts
│       ├── plan-command.ts
│       ├── monitor-command.ts
│       ├── doctor-command.ts
│       └── skill-commands.ts
├── mcp/                     # MCP 协议集成
│   ├── client.ts            #   MCP 客户端管理器
│   ├── connection-monitor.ts #  连接状态监控
│   ├── discovery.ts         #   服务发现
│   ├── server-discovery.ts  #   服务器自动发现
│   ├── server-registry.ts   #   服务器注册表
│   └── tool-cache.ts        #   工具缓存
└── skills/                  # Skill 扩展系统
    ├── skill-orchestrator.ts #   工作流编排引擎
    ├── skill-registry-remote.ts # 远程 Skill 仓库
    ├── skill-marketplace.ts #   Skill 市场
    ├── skill-installer.ts   #   Skill 安装器
    ├── skill-recommender.ts #   Skill 推荐引擎
    ├── skill-performance.ts #   Skill 性能监控
    ├── code-review.ts       #   内置 Skill: 代码审查
    ├── file-analysis.ts     #   内置 Skill: 文件分析
    └── git-workflow.ts      #   内置 Skill: Git 工作流
```

---

## 5. 启动流程

```
入口 (src/index.ts)
  │
  ├─ 1. Commander 解析 CLI 参数 (-m / -p / --model / --provider 等)
  │
  ├─ 2. 全局日志初始化
  │     LogManager.initialize({ level, targets: [Console?, File] })
  │
  ├─ 3. 配置加载与校验
  │     loadConfig() → Zod Schema 验证 → 合并环境变量 → AppConfig
  │
  ├─ 4. 首次使用检测
  │     InitWizard.needsInit() → 交互式向导引导配置
  │
  ├─ 5. LLM Provider 实例化
  │     根据 config.provider 选择 AnthropicProvider 或 OpenAICompatProvider
  │
  ├─ 6. 子系统初始化
  │     ├─ ToolRegistry (注册 26+ 工具)
  │     ├─ PermissionChecker
  │     ├─ ContextManager
  │     ├─ SessionManager
  │     ├─ ConversationManager
  │     ├─ BranchManager
  │     ├─ MemoryManager
  │     ├─ CodeIndexer (异步启动，后台构建索引)
  │     ├─ CostTracker
  │     ├─ EditTracker
  │     ├─ AIBehaviorTracker
  │     ├─ BackgroundTaskManager
  │     ├─ Compactor
  │     └─ MCPClientManager (连接配置中的 MCP 服务器)
  │
  ├─ 7. System Prompt 构建
  │     buildSystemPrompt() → 注入环境信息、项目上下文、记忆、索引
  │
  ├─ 8. AgentLoop 实例化
  │     传入 provider, tools, config, callbacks
  │
  └─ 9. 启动 REPL 或 非交互模式
        ├─ 有 -m 参数 → 非交互模式，执行完退出
        └─ 无 → 交互式 REPL，等待用户输入
```

---

## 6. 核心模块详解

### 6.1 ReAct Agent Loop

**文件**: `src/core/agent-loop.ts` (~886 行)

AgentLoop 是整个系统的 **心脏**，实现标准的 ReAct 范式：

```
用户消息 → LLM 推理 → 工具调用 → 执行结果反馈 → LLM 继续推理 → ... → 最终回复
```

#### 核心执行流程

```
AgentLoop.run(userMessage)
  │
  ├─ 将用户消息加入 ContextManager
  │
  ├─ 进入迭代循环（最多 50 轮）
  │   │
  │   ├─ callLLM()
  │   │   ├─ 组装完整消息（System Prompt + 历史消息）
  │   │   ├─ 调用 provider.chat() / chatStream()
  │   │   ├─ 解析 LLM 响应（文本 + 工具调用）
  │   │   └─ 通过 callbacks 流式输出文本
  │   │
  │   ├─ 如果 LLM 返回工具调用:
  │   │   ├─ 死循环检测（窗口 10，重复阈值 3）
  │   │   ├─ 权限检查（PermissionChecker）
  │   │   ├─ 并行/串行执行策略选择
  │   │   │   ├─ 全部 SAFE 级别 → 并行执行 (Promise.all)
  │   │   │   └─ 含 MODERATE/DANGEROUS → 串行执行
  │   │   ├─ 结果截断（>20K 字符截断 + 省略提示）
  │   │   └─ 结果反馈给 LLM，进入下一轮
  │   │
  │   └─ 如果无工具调用 → 循环结束，返回最终回复
  │
  └─ 返回 { response, toolCalls, tokenUsage }
```

#### 关键机制

| 机制 | 说明 |
|------|------|
| **死循环检测** | 在最近 10 次工具调用中，如果同一工具+参数组合出现 ≥3 次，自动终止并提示 |
| **工具结果截断** | 单个工具输出 >20,000 字符时截断，保留首尾各 10K 字符 |
| **优雅降级** | 当 LLM 调用失败但已有工具执行结果时，不丢弃已有工作，返回已执行结果 |
| **AbortSignal** | 支持 Ctrl+C 中断正在进行的 LLM 调用和工具执行 |
| **最大迭代** | 默认 50 轮上限，可通过配置调整 |

---

### 6.2 LLM Provider 抽象层

**文件**: `src/core/types.ts` (接口), `src/llm/openai-compat.ts`, `src/llm/anthropic.ts`

#### 统一接口

```typescript
interface LLMProvider {
  chat(request: ChatRequest): Promise<ChatResponse>;
  chatStream(request: ChatRequest): AsyncIterable<StreamChunk>;
  readonly name: string;
  readonly model: string;
}
```

#### 两种实现

| 实现 | 覆盖供应商 | SDK | 特殊能力 |
|------|-----------|-----|---------|
| **OpenAICompatProvider** | Kimi, DeepSeek, OpenAI, Ollama, 任意 OpenAI 兼容 API | `openai` SDK + 自定义 baseURL | 统一错误分类与友好消息 |
| **AnthropicProvider** | Anthropic Claude 系列 | `@anthropic-ai/sdk` | Extended Thinking（扩展思考模式） |

#### 8 个内置 Provider 预设

```
kimi          → Kimi (Moonshot AI)     → moonshot-v1-auto
deepseek      → DeepSeek               → deepseek-chat
openai        → OpenAI                 → gpt-4o
claude        → Anthropic Claude        → claude-3-5-sonnet-*
ollama        → Ollama 本地             → llama3.2
ollama-qwen   → Ollama Qwen            → qwen2.5-coder
siliconflow   → SiliconFlow            → Qwen/Qwen3-8B
custom        → 用户自定义 baseURL
```

#### 错误处理

`OpenAICompatProvider.wrapError()` 将底层 HTTP/网络错误映射为用户友好的分类提示：

| HTTP 状态码 | 错误分类 | 用户提示 |
|------------|---------|---------|
| 401 | `auth` | "API Key 无效或已过期" + 排查步骤 |
| 429 | `rate_limit` | "请求频率过高" + 自动重试 |
| 404 | `invalid_request` | "模型不存在" + 模型名称检查建议 |
| 500/502/503 | `server_error` | "服务端错误" + 自动重试 |
| 网络错误 | `network` | 区分 DNS/连接/超时 + 对应排查步骤 |

---

### 6.3 工具系统

**文件**: `src/tools/registry.ts` (注册中心), `src/tools/*.ts` (26+ 工具)

#### 工具注册表 (ToolRegistry)

```typescript
class ToolRegistry {
  register(tool: Tool): void;      // 注册工具（名称唯一，重复注册抛异常）
  get(name: string): Tool;         // 按名查询
  getAll(): Tool[];                // 获取全部
  getToolDefinitions(): ToolDef[]; // 生成 OpenAI 兼容的 JSON Schema 定义
}
```

#### 工具定义结构

```typescript
interface Tool {
  name: string;                          // 工具名（唯一标识）
  description: string;                   // 描述（供 LLM 理解用途）
  parameters: JSONSchema;                // 参数 JSON Schema
  permissionLevel: PermissionLevel;      // SAFE / MODERATE / DANGEROUS
  execute(params, cwd): Promise<string>; // 执行逻辑
}
```

#### 内置工具清单

| 类别 | 工具 | 权限级别 | 功能 |
|------|------|---------|------|
| **文件操作** | `read_file` | SAFE | 读取文件内容 |
| | `write_file` | MODERATE | 写入/创建文件 |
| | `apply_diff` | MODERATE | 应用差异补丁（精确行级修改） |
| | `patch_file` | MODERATE | 搜索替换修改 |
| | `delete_file` | DANGEROUS | 删除文件 |
| | `move_file` | MODERATE | 移动/重命名文件 |
| | `create_directory` | SAFE | 创建目录 |
| **搜索** | `search_files` | SAFE | 文件内容搜索（支持正则） |
| | `glob_files` | SAFE | 文件名通配搜索 |
| | `list_dir` | SAFE | 列出目录内容 |
| | `find_symbol` | SAFE | 查找代码符号定义 |
| **Git** | `git_status` | SAFE | 查看仓库状态 |
| | `git_diff` | SAFE | 查看文件差异 |
| | `git_log` | SAFE | 查看提交历史 |
| | `git_commit` | MODERATE | 提交更改 |
| | `git_branch` | MODERATE | 分支管理 |
| | `git_push` | DANGEROUS | 推送代码 |
| | `git_pull` | MODERATE | 拉取代码 |
| | `git_stash` | MODERATE | 暂存更改 |
| | `git_reset` | DANGEROUS | 重置提交 |
| **系统** | `exec_command` | MODERATE/DANGEROUS | 执行 Shell 命令 |
| | `system_shell` | DANGEROUS | 系统级 Shell |
| **网络** | `web_fetch` | SAFE | 获取网页内容 |

> `exec_command` 包含危险命令黑名单检测（`rm -rf /`, `mkfs`, `dd` 等），匹配到时自动升级为 DANGEROUS 级别。

---

### 6.4 权限系统

**文件**: `src/core/permission.ts`

三级权限模型确保操作安全：

```
┌─────────────────────────────────────────────────────────┐
│                     权限检查流程                          │
│                                                         │
│  工具调用 → 检查 SessionTrust → 检查 PermissionLevel     │
│                                                         │
│  ┌──────┐                                               │
│  │ SAFE │ → 直接放行                                     │
│  └──────┘                                               │
│  ┌──────────┐                                           │
│  │ MODERATE │ → autoApprove=true? → 放行                 │
│  │          │   autoApprove=false? → 弹出确认             │
│  └──────────┘                                           │
│  ┌───────────┐                                          │
│  │ DANGEROUS │ → 始终弹出确认（autoApprove 无效）         │
│  └───────────┘                                          │
└─────────────────────────────────────────────────────────┘
```

**会话信任机制**: 用户确认某工具后，可选择"本次会话信任"，后续调用该工具自动放行，无需重复确认。

---

### 6.5 上下文管理

**文件**: `src/core/context-manager.ts`

ContextManager 负责管理 LLM 的消息窗口，核心挑战是 **在有限 token 窗口内最大化有效信息**。

#### Token 计数策略

| 策略 | 方法 | 精度 | 适用场景 |
|------|------|------|---------|
| **精确计数** | `gpt-tokenizer` 库 + CJK 补偿系数 1.05 | 高 | 默认策略 |
| **估算计数** | 英文 ~4 字符/token, CJK ~1.5 字符/token | 中 | 降级/快速评估 |

#### CJK 补偿

中日韩字符在 GPT tokenizer 中的 token 数通常被低估，myAgent 对包含 CJK 字符的文本乘以 1.05 补偿系数，确保不超出模型上下文窗口。

---

### 6.6 上下文压缩

**文件**: `src/core/compactor.ts`

当消息历史接近 token 上限时，Compactor 使用 LLM 自身进行 **智能摘要压缩**：

```
消息历史 [m1, m2, m3, m4, m5, m6, m7, m8, m9, m10]
                                      ↓
触发条件: 总 token 数 ≥ 阈值（默认: 上下文窗口的 80%）
                                      ↓
保留最近 4 条消息 [m7, m8, m9, m10] 不压缩
                                      ↓
将 [m1..m6] 发送给 LLM 请求摘要
                                      ↓
压缩后: [summary_message, m7, m8, m9, m10]
```

**摘要指令要求 LLM**:
- 保留所有文件路径和代码片段
- 保留用户的关键决策和偏好
- 保留工具调用的结果摘要
- 压缩掉冗余的思考过程

---

### 6.7 会话管理

**文件**: `src/core/session.ts`

SessionManager 实现 **完整会话状态的持久化**，支持断点续接。

```
~/.my-agent/sessions/
├── session_2026-04-01T08-30-00.json
├── session_2026-04-01T10-15-00.json
└── ...
```

**存储内容**:
```typescript
interface SessionData {
  id: string;
  createdAt: string;
  updatedAt: string;
  workingDir: string;
  model: string;
  provider: string;
  systemPrompt: string;
  messages: Message[];      // 完整消息历史
  metadata: {
    messageCount: number;
    tokenEstimate: number;
  };
}
```

**管理能力**: 保存 / 加载 / 列出 / 搜索 / 删除 / 统计

---

### 6.8 对话与分支管理

#### 命名对话 (ConversationManager)

**文件**: `src/core/conversation.ts`

支持将对话保存为命名实体，方便在不同主题间切换：

```
/conversation save <name>     保存当前对话
/conversation load <name>     加载已保存的对话
/conversation list            列出所有对话
/conversation delete <name>   删除对话
```

存储路径: `~/.my-agent/conversations/{name}.json`

#### 对话分支 (BranchManager)

**文件**: `src/core/branch-manager.ts`

**像 Git 一样管理对话历史**——这是 myAgent 的一个创新特性。

```
main:     [m1] → [m2] → [m3] → [m4] → [m5]
                          │
feature:                  └──→ [m4'] → [m5'] → [m6']
                                │
fix:                            └──→ [m5''] → [m6'']
```

| 命令 | 功能 |
|------|------|
| `/branch new <name>` | 从当前消息位置创建新分支 |
| `/branch switch <name>` | 切换到另一个分支 |
| `/branch list` | 列出所有分支 |
| `/branch tree` | 树形展示分支结构 |
| `/branch delete <name>` | 删除分支 |

**核心数据模型**:

```typescript
interface BranchNode {
  name: string;              // 分支名
  parentName: string | null; // 父分支（main 为 null）
  forkIndex: number | null;  // 从父分支第几条消息处分叉
  messages: Message[];       // 本分支独有的消息
  branchMemory?: string;     // 分支专属记忆
}
```

**消息重建** (`resolveBranchMessages`): 递归沿父链回溯，在 forkIndex 处截断父分支消息，拼接本分支新增消息，还原出完整的消息序列。

**分支专属记忆**: 每个分支可以维护独立的 `branchMemory`，切换分支时自动注入对应的记忆到 System Prompt。

---

### 6.9 记忆系统

**文件**: `src/core/memory.ts`

双层持久化记忆，跨对话保留项目知识和用户偏好：

| 层级 | 存储位置 | 作用域 | 用途 |
|------|---------|-------|------|
| **全局记忆** | `~/.my-agent/MEMORY.md` | 所有项目 | 通用偏好（代码风格、命名约定、语言偏好） |
| **项目记忆** | `<project>/MEMORY.md` | 当前项目 | 项目架构、技术栈、特定约定 |

**注入机制**: 在每次构建 System Prompt 时，MemoryManager 加载两份记忆内容，按格式注入 System Prompt 的"记忆"节。

**管理命令**:
```
/memory add <内容>     添加记忆条目
/memory show           展示当前记忆
/memory clear          清除记忆
```

**大小限制**: 内置 `MemorySizeLimitError`，防止记忆文件无限增长影响上下文窗口。

---

### 6.10 代码索引器

**文件**: `src/core/code-indexer.ts`

CodeIndexer 在后台构建当前项目的 **代码符号索引**，为 `find_symbol` 工具和上下文注入提供数据支撑。

#### 支持的符号类型

`function` / `class` / `interface` / `type` / `enum` / `const` / `export` / `method`

#### 支持的语言 (12+)

TypeScript, JavaScript, Python, Rust, Go, Java, Kotlin, Ruby, PHP, C#, C/C++, Swift, Vue, Svelte

#### 实现策略

```
项目启动
  │
  ├─ 1. 递归扫描项目文件（遵循 .gitignore）
  │
  ├─ 2. 对每个文件：
  │     ├─ 计算文件内容 hash
  │     ├─ 与缓存 hash 比较 → 未变化则跳过
  │     └─ 使用语言对应的正则提取符号
  │
  ├─ 3. 持久化索引 → JSON 文件
  │
  └─ 4. 启动 fs.watch 实时监控
        └─ 文件变更 → debounce → 增量更新
```

#### 性能优化

- **增量更新**: 通过文件 hash 避免重复解析未修改的文件
- **实时监控**: `fs.watch` + debounce 机制，文件保存时自动更新索引
- **缓存持久化**: 索引结果以 JSON 存储，避免每次启动全量扫描

---

### 6.11 项目扫描器

**文件**: `src/core/project-scanner.ts`

启动时自动扫描项目结构，生成 `ProjectInfo` 供 System Prompt 使用：

```typescript
interface ProjectInfo {
  rootDir: string;       // 项目根目录
  name: string;          // 项目名称
  type: string;          // 推断的项目类型
  languages: string[];   // 主要编程语言
  keyFiles: string[];    // 关键文件列表
  treeSummary: string;   // 目录树摘要（文本）
  fileCount: number;     // 文件总数
  dirCount: number;      // 目录总数
}
```

**项目类型识别**: 通过关键文件匹配（`package.json` → Node.js, `Cargo.toml` → Rust, `go.mod` → Go 等）。

**语言统计**: 基于文件后缀统计项目中使用的编程语言分布。

---

### 6.12 System Prompt 构建

**文件**: `src/core/system-prompt.ts`

`buildSystemPrompt()` 将多个信息源组装成完整的 System Prompt：

```
┌─────────────────────────────────────────────┐
│            System Prompt 组成               │
│                                             │
│  ┌─────────────────────────────────────────┐│
│  │ 1. 角色定义                              ││
│  │    "你是一个终端 AI 编程助手..."          ││
│  ├─────────────────────────────────────────┤│
│  │ 2. 行为规则                              ││
│  │    输出格式、工具使用策略、安全约束        ││
│  ├─────────────────────────────────────────┤│
│  │ 3. 工具使用指南                          ││
│  │    每个工具的使用时机和最佳实践            ││
│  ├─────────────────────────────────────────┤│
│  │ 4. 环境信息                              ││
│  │    OS / Shell / CWD / Node 版本          ││
│  ├─────────────────────────────────────────┤│
│  │ 5. 项目上下文                            ││
│  │    ProjectScanner 的扫描结果              ││
│  ├─────────────────────────────────────────┤│
│  │ 6. 记忆内容                              ││
│  │    全局偏好 + 项目级 MEMORY.md            ││
│  ├─────────────────────────────────────────┤│
│  │ 7. 代码索引上下文                        ││
│  │    当前项目的符号索引摘要                  ││
│  ├─────────────────────────────────────────┤│
│  │ 8. 分支记忆                              ││
│  │    当前分支专属的记忆内容                  ││
│  └─────────────────────────────────────────┘│
└─────────────────────────────────────────────┘
```

---

### 6.13 费用追踪

**文件**: `src/core/cost-tracker.ts`

CostTracker 记录每次 API 调用的 token 消耗和费用：

**内置定价表** (单位: ¥/百万 token):

| 模型 | 输入价格 | 输出价格 |
|------|---------|---------|
| Kimi (moonshot-v1-auto) | ¥60 | ¥60 |
| DeepSeek Chat | ¥2 | ¥8 |
| DeepSeek Reasoner | ¥4 | ¥16 |
| GPT-4o | ¥17.5 | ¥70 |
| GPT-4o-mini | ¥1.05 | ¥4.2 |
| Claude 3.5 Sonnet | ¥21 | ¥105 |
| 本地模型 (Ollama) | ¥0 | ¥0 |

**统计维度**: 本次会话 / 历史累计 / 按模型分类

**查看命令**: `/cost` 显示当前会话费用统计

---

### 6.14 MCP 集成

**文件**: `src/mcp/client.ts`, `src/mcp/connection-monitor.ts`, `src/mcp/discovery.ts`, `src/mcp/server-registry.ts`, `src/mcp/tool-cache.ts`

myAgent 实现了 MCP (Model Context Protocol) 客户端，可连接外部 MCP 服务器扩展能力。

#### 架构

```
MCPClientManager
  │
  ├─ ServerRegistry        服务器配置注册
  ├─ ServerDiscovery       自动发现 MCP 服务器
  ├─ ConnectionMonitor     连接状态监控
  ├─ ToolCache             工具定义缓存
  │
  └─ 连接 MCP Server (stdio 传输)
       │
       └─ 将 MCP 工具桥接到 ToolRegistry
            └─ 命名格式: mcp__{serverName}__{toolName}
```

#### 工具桥接

MCP 服务器暴露的工具被自动注册到 `ToolRegistry`，对 AgentLoop 完全透明。LLM 可以像调用内置工具一样调用 MCP 工具。

#### 配置方式

在 `~/.my-agent/config.json` 或项目级 `.my-agent.json` 中配置：

```json
{
  "mcpServers": {
    "my-server": {
      "command": "npx",
      "args": ["-y", "@my/mcp-server"],
      "env": { "API_KEY": "..." }
    }
  }
}
```

---

### 6.15 Skill 编排系统

**文件**: `src/skills/skill-orchestrator.ts`

Skill Orchestrator 提供 **工作流编排引擎**，将多个步骤组合成自动化流水线。

#### 工作流定义

```typescript
interface WorkflowDefinition {
  name: string;
  description: string;
  steps: WorkflowStep[];       // 步骤列表
  globalTimeout?: number;      // 全局超时
  retryPolicy?: RetryPolicy;   // 默认重试策略
}

interface WorkflowStep {
  id: string;
  name: string;
  action: string;              // 执行动作
  params: Record<string, any>;
  dependsOn?: string[];        // 依赖的前置步骤
  condition?: string;          // 条件表达式
  retry?: RetryPolicy;         // 步骤级重试
  timeout?: number;            // 步骤超时
  parallel?: boolean;          // 是否可并行
}
```

#### 内置工作流模板

| 模板 | 描述 | 步骤 |
|------|------|------|
| **codeReview** | 代码审查 | diff 收集 → 代码分析 → 报告生成 |
| **gitCommitFlow** | Git 提交 | status 检查 → diff 审查 → commit → push |
| **batchFileProcess** | 批量文件处理 | 文件扫描 → 并行处理 → 结果汇总 |

#### 验证机制

使用 Zod Schema 对工作流定义进行编译期验证：
- 步骤 ID 唯一性检查
- 依赖关系有效性验证（不引用不存在的步骤）
- 参数格式校验

---

### 6.16 错误处理与重试

**文件**: `src/core/retry.ts`

#### 重试策略

```
withRetry(fn, config, signal)
  │
  ├─ 尝试执行 fn()
  │
  ├─ 失败 → 检查 isRetryableError()
  │   ├─ 不可重试 → 直接抛出
  │   └─ 可重试 → 计算延迟 → 等待 → 重试
  │
  └─ 延迟计算: baseDelay × 2^attempt ± 25% 随机抖动
```

**两套预设配置**:

| 配置 | 最大重试 | 初始延迟 | 最大延迟 | 场景 |
|------|---------|---------|---------|------|
| **默认** | 5 | 3s | 60s | 一般瞬态错误 |
| **限流** | 6 | 10s | 120s | 429 Rate Limit (Kimi 免费版) |

**抖动**: ±25% 随机抖动避免"雷群效应"（多个客户端同时重试导致再次限流）。

**中断支持**: 接受 `AbortSignal`，用户按 Ctrl+C 时可中断重试等待。

---

### 6.17 编辑追踪与撤销

**文件**: `src/core/edit-tracker.ts`

EditTracker 记录所有文件编辑操作的 **完整快照**，支持撤销：

```typescript
interface FileEdit {
  timestamp: number;
  filePath: string;              // 绝对路径
  previousContent: string | null; // 编辑前（null = 新文件）
  newContent: string;            // 编辑后
  operation: 'write' | 'diff';   // 操作类型
}
```

**撤销机制**: 取出最近一次编辑记录，将 `previousContent` 写回文件（如果原本不存在则删除文件）。

**用户命令**: `/undo` — 撤销最近一次文件编辑

---

### 6.18 AI 行为追踪

**文件**: `src/core/ai-behavior-tracker.ts`

AIBehaviorTracker 以结构化方式记录 AI 的所有行为，用于审计和调试。

**记录的行为类型**:

| 类别 | 类型 |
|------|------|
| 思考 | THINKING / ANALYSIS / PLANNING |
| 工具 | TOOL_CALL / TOOL_RESULT |
| 代码 | CODE_EDIT / CODE_REVIEW / CODE_GENERATION |
| 文件 | FILE_READ / FILE_WRITE / FILE_DELETE |
| Git | GIT_OPERATION |
| Skill | SKILL_EXECUTION |
| 决策 | DECISION |

**记录字段**: 操作 ID、类型、优先级、时间戳、持续时间、描述、详情、推理过程、考虑的替代方案、结果、影响的文件和工具。

---

### 6.19 后台任务管理

**文件**: `src/core/background-tasks.ts`

BackgroundTaskManager 支持将 **长时间运行的 Shell 命令** 放到后台执行，不阻塞交互：

```
/tasks submit "npm run build"    → 后台执行，返回任务 ID
/tasks list                      → 查看所有任务状态
/tasks get <id>                  → 查看指定任务的输出
```

**特性**:
- 超时保护（默认 5 分钟）
- 输出截断（>50,000 字符时截断）
- 完成回调通知
- 支持查看 running / completed / failed / timeout 状态

---

### 6.20 结构化日志

**文件**: `src/core/structured-logger.ts`

#### 日志架构

```
LogManager (单例)
  ├─ initialize() — 一次性全局配置
  │
  ├─ ConsoleTarget — 终端彩色输出
  ├─ FileTarget    — 文件输出（支持 rotation）
  └─ MemoryTarget  — 内存缓冲（调试/测试用）

getLogger(module) → StructuredLogger 实例
  ├─ logger.info(message, data?)
  ├─ logger.warn(message, data?)
  ├─ logger.error(message, data?)
  └─ logger.debug(message, data?)
```

**日志级别**: DEBUG < INFO < WARN < ERROR

**配置**: 通过环境变量控制
- `LOG_LEVEL` — 日志级别（默认 INFO）
- `LOG_CONSOLE` — 是否输出到终端（默认 false，避免干扰 REPL）

---

## 7. CLI / REPL 交互层

**文件**: `src/cli/repl.ts` (主循环), `src/cli/commands/*.ts` (命令处理器)

### REPL 主循环

```
启动 → 显示欢迎 Banner
  │
  ├──→ 等待用户输入
  │     │
  │     ├─ 空行 → 继续等待
  │     ├─ 斜杠命令 (/) → 路由到对应处理器
  │     ├─ @引用 → 解析并展开 @file/@dir/@image 内容
  │     └─ 普通文本 → 发送给 AgentLoop.run()
  │           │
  │           ├─ 流式输出 LLM 响应（Markdown 渲染 + 代码高亮）
  │           ├─ 显示工具调用过程
  │           └─ 显示 turn footer（token 用量、费用、耗时）
  │
  └──← 循环
```

### 斜杠命令清单

| 命令 | 功能 |
|------|------|
| `/help` | 显示帮助 TUI 面板 |
| `/clear` | 清空上下文 |
| `/compact` | 手动压缩上下文 |
| `/save [name]` | 保存会话 |
| `/sessions` | 管理会话 |
| `/conversation` | 命名对话管理 |
| `/branch` | 对话分支管理 |
| `/provider` | 切换 LLM 供应商 |
| `/model [name]` | 切换模型 |
| `/cost` | 查看费用统计 |
| `/status` | 查看系统状态 |
| `/memory` | 管理记忆 |
| `/undo` | 撤销最近文件编辑 |
| `/mcp` | 管理 MCP 连接 |
| `/tasks` | 管理后台任务 |
| `/index` | 管理代码索引 |
| `/export` | 导出对话 |
| `/import` | 导入对话 |
| `/init` | 重新运行初始化向导 |
| `/doctor` | 诊断系统状态 |
| `/plan` | AI 辅助任务规划 |
| `/monitor` | 系统监控面板 |
| `/run <subcmd>` | 执行预设子命令 |
| `/exit` 或 `/quit` | 退出 |

### 终端 UI 增强

| 特性 | 实现 |
|------|------|
| **Markdown 渲染** | `marked` + `marked-terminal` |
| **代码高亮** | `cli-highlight` |
| **Tab 自动补全** | 自定义 `Completer`：命令/文件路径/工具名 |
| **多行输入** | `MultilineInput` 类，支持 `{` 开头自动进入多行模式 |
| **输入历史** | `InputHistory` 跨会话持久化到 `~/.my-agent/input-history.json` |
| **上下文引用** | `@file:path` / `@dir:path` / `@image:path` 自动展开 |
| **非交互模式** | `my-agent -m "问题"` 直接输出结果，支持管道 |
| **Diff 预览** | `diff-preview.ts` 文件修改预览 |
| **欢迎 Banner** | 显示项目名、模型、工具数量等信息 |
| **Turn Footer** | 每轮对话后显示 token 消耗、费用、耗时 |

---

## 8. 配置系统

**文件**: `src/core/config.ts`

### 配置层级（优先级从高到低）

```
1. CLI 参数          (--provider, --model, -m)
2. 环境变量          (LLM_API_KEY, LLM_PROVIDER, LLM_MODEL, ...)
3. 持久化配置文件    (~/.my-agent/config.json)
4. 内置默认值
```

### Zod 校验

所有持久化配置和运行时配置使用 Zod Schema 进行 **运行时类型校验**，配置错误时提供友好的错误消息：

```typescript
const PersistedConfigSchema = z.object({
  providers: z.record(ProviderConfigSchema).optional(),
  activeProvider: z.string().optional(),
  autoApprove: z.boolean().optional(),
  // ...
});

// 校验失败时抛出 ConfigValidationError，包含详细字段路径和原因
```

### 内置 Provider 预设

8 个内置预设定义了各供应商的 baseURL、默认模型等，用户只需配置 API Key 即可使用。

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `LLM_API_KEY` | API 密钥 |
| `LLM_PROVIDER` | 供应商名称 |
| `LLM_MODEL` | 模型名称 |
| `LLM_BASE_URL` | 自定义 API 端点 |
| `ANTHROPIC_API_KEY` | Anthropic 专用密钥 |
| `NO_PARALLEL_TOOLS` | 禁用工具并行执行 |
| `LOG_LEVEL` | 日志级别 |
| `LOG_CONSOLE` | 是否在终端显示日志 |

---

## 9. 数据流与交互时序

### 单轮对话的完整数据流

```
用户输入 "帮我重构 utils.ts 中的 parse 函数"
  │
  │  [REPL 层]
  ├─ 解析 @引用（如有）
  ├─ 构造 Message { role: 'user', content: '...' }
  │
  │  [ContextManager]
  ├─ 添加到消息历史
  ├─ 检查 token 上限 → 需要压缩？ → Compactor 压缩
  │
  │  [AgentLoop - 第 1 轮]
  ├─ callLLM()
  │   ├─ 组装 [systemPrompt, ...history] → ChatRequest
  │   ├─ LLMProvider.chatStream() → 流式输出思考过程
  │   └─ 解析响应 → 工具调用: read_file(path="src/utils.ts")
  │
  ├─ executeToolCalls()
  │   ├─ PermissionChecker.check() → SAFE → 放行
  │   ├─ 执行 read_file → 返回文件内容
  │   └─ 结果加入消息历史
  │
  │  [AgentLoop - 第 2 轮]
  ├─ callLLM()  → LLM 看到文件内容，决定重构方案
  │   └─ 工具调用: apply_diff(path="src/utils.ts", diff="...")
  │
  ├─ executeToolCalls()
  │   ├─ PermissionChecker.check() → MODERATE → 自动放行(autoApprove)
  │   ├─ EditTracker.recordEdit() → 记录编辑快照
  │   ├─ 执行 apply_diff → 修改文件
  │   └─ 结果加入消息历史
  │
  │  [AgentLoop - 第 3 轮]
  ├─ callLLM() → LLM 看到修改成功，生成总结回复
  │   └─ 无工具调用 → 循环结束
  │
  │  [REPL 层]
  ├─ 渲染 Markdown 格式的总结
  ├─ 显示 Turn Footer (tokens: 3,456 / cost: ¥0.02 / time: 8.3s)
  │
  │  [后台]
  ├─ CostTracker.record() → 累计费用
  ├─ AIBehaviorTracker.record() → 记录行为
  └─ AutoSave (如开启) → 保存会话状态
```

---

## 10. 安全模型

### 多层安全防护

```
┌─────────────────────────────────────────────────────┐
│ 第 1 层: 工具权限分级                                 │
│   SAFE → MODERATE → DANGEROUS                       │
│   每个工具在注册时声明权限级别                         │
├─────────────────────────────────────────────────────┤
│ 第 2 层: 用户确认机制                                 │
│   MODERATE/DANGEROUS 操作需要用户交互确认             │
│   会话信任 (Session Trust) 减少重复确认               │
├─────────────────────────────────────────────────────┤
│ 第 3 层: 危险命令黑名单                               │
│   exec_command 内置危险命令检测                       │
│   匹配 rm -rf /, mkfs, dd 等 → 自动升级为 DANGEROUS  │
├─────────────────────────────────────────────────────┤
│ 第 4 层: 输出截断                                     │
│   工具输出 >20K 字符截断，防止上下文注入攻击           │
│   后台任务输出 >50K 字符截断                          │
├─────────────────────────────────────────────────────┤
│ 第 5 层: 死循环检测                                   │
│   窗口 10, 阈值 3 → 自动终止重复工具调用              │
│   最大迭代 50 轮 → 硬上限保护                        │
├─────────────────────────────────────────────────────┤
│ 第 6 层: AbortSignal                                 │
│   用户随时 Ctrl+C 中断任何操作                        │
└─────────────────────────────────────────────────────┘
```

---

## 11. 性能优化策略

| 优化点 | 策略 | 效果 |
|--------|------|------|
| **工具并行执行** | 全部 SAFE 级别的工具调用使用 `Promise.all` 并行 | 多文件读取等场景 2-5x 加速 |
| **代码索引增量更新** | 文件 hash 比对 + fs.watch | 避免每次全量扫描 |
| **Token 精确计数** | gpt-tokenizer + CJK 补偿 | 最大化利用上下文窗口 |
| **上下文智能压缩** | LLM 摘要保留关键信息 | 支持超长对话不丢失上下文 |
| **结果截断** | 工具输出 >20K 截断 | 防止单次工具输出撑爆上下文 |
| **输入历史持久化** | JSON 文件存储 | 跨会话保留输入历史 |
| **MCP 工具缓存** | ToolCache | 减少 MCP 服务器重复查询 |
| **debounce 文件监控** | 合并短时间内的多次变更 | 减少不必要的索引重建 |

---

## 12. 功能清单

### 核心功能

| 功能 | 描述 | 状态 |
|------|------|------|
| 🤖 **多模型对话** | 支持 8+ 供应商，运行时切换 | ✅ |
| 🔧 **工具调用** | 26+ 内置工具，LLM 自主选择和调用 | ✅ |
| 📝 **文件编辑** | 读/写/diff/补丁/删除/移动 | ✅ |
| 🔍 **代码搜索** | 内容搜索、文件名搜索、符号搜索 | ✅ |
| 🌿 **Git 集成** | status/diff/commit/push/pull/stash/reset/branch/log | ✅ |
| 💬 **流式输出** | LLM 响应流式渲染，带 Markdown + 代码高亮 | ✅ |
| 🧠 **上下文管理** | 精确 token 计数 + 智能压缩 | ✅ |
| 💾 **会话持久化** | 保存/加载/搜索会话 | ✅ |
| 🌳 **对话分支** | Git 风格分支管理，支持分叉/切换/合并 | ✅ |
| 📖 **记忆系统** | 跨对话持久化知识（全局 + 项目级） | ✅ |
| ↩️ **编辑撤销** | 记录文件快照，一键撤销 | ✅ |
| 🔌 **MCP 扩展** | 连接外部 MCP 服务器扩展工具 | ✅ |
| ⚡ **Skill 编排** | 工作流定义 + 模板 + 条件执行 | ✅ |
| 🔒 **权限控制** | 三级权限 + 会话信任 | ✅ |
| 💰 **费用追踪** | 按调用、按模型统计 token 和费用 | ✅ |
| 🔄 **自动重试** | 指数退避 + 抖动 + 限流专用配置 | ✅ |
| 🏗️ **项目感知** | 自动扫描项目结构、类型、语言 | ✅ |
| 📊 **代码索引** | 实时符号索引，12+ 语言 | ✅ |
| 📋 **后台任务** | 长命令后台执行，完成通知 | ✅ |
| 🔧 **初始化向导** | 首次使用交互式引导配置 | ✅ |
| 🩺 **系统诊断** | /doctor 命令检查系统状态 | ✅ |

### 交互功能

| 功能 | 描述 | 状态 |
|------|------|------|
| ⌨️ **Tab 自动补全** | 命令、文件路径、工具名 | ✅ |
| 📎 **上下文引用** | @file/@dir/@image 注入内容 | ✅ |
| 📝 **多行输入** | `{` 自动进入多行模式 | ✅ |
| 🔄 **输入历史** | 上下箭头浏览，跨会话持久化 | ✅ |
| 🖥️ **非交互模式** | `-m "问题"` 直接输出 | ✅ |
| 📊 **监控面板** | /monitor 实时系统指标 | ✅ |

---

## 13. 技术栈

| 领域 | 技术 |
|------|------|
| **语言** | TypeScript (ES2023, ESM 模块) |
| **运行时** | Node.js ≥ 22 |
| **包管理** | pnpm |
| **构建** | tsup (基于 esbuild) |
| **测试** | vitest (覆盖率目标: 行 85% / 分支 80% / 函数 90%) |
| **代码规范** | ESLint + Prettier |
| **LLM SDK** | openai (OpenAI 兼容), @anthropic-ai/sdk (Anthropic) |
| **MCP** | @modelcontextprotocol/sdk |
| **终端 UI** | chalk, marked, marked-terminal, cli-highlight, ora |
| **CLI 框架** | commander |
| **验证** | zod |
| **Token 计数** | gpt-tokenizer |

---

## 14. 测试策略

```
tests/
├── unit/                    # 单元测试（模块级隔离）
│   ├── core/  (28 files)    #   核心模块测试
│   ├── cli/   (17 files)    #   CLI 层测试
│   ├── llm/   (2 files)     #   LLM 适配层测试
│   ├── mcp/   (6 files)     #   MCP 模块测试
│   ├── skills/ (9 files)    #   Skill 系统测试
│   └── tools/ (15 files)    #   工具测试
├── integration/             # 集成测试
│   ├── agent-loop.test.ts   #   AgentLoop + MockLLM 端到端
│   └── performance-features.test.ts
├── e2e/                     # 端到端测试
│   └── cli.test.ts          #   CLI 启动与基本交互
└── helpers/
    └── mock-llm.ts          # Mock LLM Provider（测试用）
```

**覆盖率目标**:
- 行覆盖率: 85%
- 分支覆盖率: 80%
- 函数覆盖率: 90%

**Mock 策略**: 使用 `MockLLMProvider` 模拟 LLM 响应，可预设回复序列和工具调用指令，使集成测试确定性可复现。

