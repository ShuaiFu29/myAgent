/**
 * 子命令注册中心
 *
 * 预设常见编程任务的 Prompt 模板，通过 /run 命令一键触发。
 * 减少重复输入，提升使用效率。
 */

export interface SubCommand {
  /** 子命令名称 */
  name: string;
  /** 简要描述 */
  description: string;
  /** 用法示例 */
  usage: string;
  /** 构建发送给 LLM 的 prompt */
  buildPrompt(args: string): string;
}

export class SubCommandRegistry {
  private commands = new Map<string, SubCommand>();

  /** 注册子命令 */
  register(cmd: SubCommand): void {
    this.commands.set(cmd.name, cmd);
  }

  /** 获取子命令 */
  get(name: string): SubCommand | undefined {
    return this.commands.get(name);
  }

  /** 获取所有子命令 */
  getAll(): SubCommand[] {
    return Array.from(this.commands.values());
  }

  /** 子命令是否存在 */
  has(name: string): boolean {
    return this.commands.has(name);
  }

  /** 创建包含内置子命令的注册中心 */
  static createBuiltins(): SubCommandRegistry {
    const registry = new SubCommandRegistry();

    registry.register({
      name: 'review',
      description: '代码审查',
      usage: '/run review <文件路径>',
      buildPrompt(args: string): string {
        if (!args.trim()) {
          return '请对当前项目中最近修改的文件进行代码审查。使用 git_diff 查看最近改动，然后对改动的文件进行审查。';
        }
        return `请对以下文件进行代码审查:
文件: ${args.trim()}

请从以下维度分析:
1. **代码质量**: 命名、结构、可读性
2. **潜在 Bug**: 边界情况、空指针、类型安全
3. **性能**: 是否有不必要的计算或内存分配
4. **安全**: 是否有注入风险或敏感信息泄露
5. **改进建议**: 具体的重构或优化建议

请先使用 read_file 读取文件内容，然后给出分析报告。`;
      },
    });

    registry.register({
      name: 'test',
      description: '生成单元测试',
      usage: '/run test <文件路径>',
      buildPrompt(args: string): string {
        if (!args.trim()) {
          return '请帮我生成当前项目中缺少测试的模块的单元测试。先用 list_dir 查看项目结构，找到缺少测试的文件。';
        }
        return `请为以下文件生成完善的单元测试:
文件: ${args.trim()}

要求:
1. 先使用 read_file 读取源文件内容，了解函数签名和逻辑
2. 使用项目已有的测试框架和风格（查看 tests/ 目录下的示例）
3. 覆盖正常场景、边界情况、错误处理
4. 测试名称使用中文描述
5. 使用 write_file 创建测试文件

请先读取文件，然后生成测试。`;
      },
    });

    registry.register({
      name: 'explain',
      description: '解释代码',
      usage: '/run explain <文件路径>',
      buildPrompt(args: string): string {
        if (!args.trim()) {
          return '请解释当前项目的整体架构和核心模块。先用 list_dir 查看项目结构。';
        }
        return `请解释以下文件的代码:
文件: ${args.trim()}

请从以下维度解释:
1. **功能概述**: 这个文件/模块的作用
2. **核心逻辑**: 关键函数/类的工作原理
3. **数据流**: 输入输出和数据流转
4. **依赖关系**: 依赖了哪些模块，被哪些模块使用
5. **关键设计决策**: 为什么这样设计

请先使用 read_file 读取文件内容。`;
      },
    });

    registry.register({
      name: 'fix',
      description: '修复问题',
      usage: '/run fix <问题描述>',
      buildPrompt(args: string): string {
        if (!args.trim()) {
          return '请检查当前项目是否有编译错误或常见问题。可以运行 exec_command 执行构建命令来发现错误。';
        }
        return `请帮我修复以下问题:
${args.trim()}

请按以下步骤操作:
1. 分析问题原因
2. 定位相关代码文件
3. 提出修复方案
4. 实施修复（使用 apply_diff 或 write_file）
5. 验证修复结果（如有必要，运行测试或构建命令）`;
      },
    });

    registry.register({
      name: 'refactor',
      description: '重构建议',
      usage: '/run refactor <文件路径>',
      buildPrompt(args: string): string {
        if (!args.trim()) {
          return '请分析当前项目中可以重构优化的代码。先查看项目结构和核心文件。';
        }
        return `请对以下文件提出重构建议:
文件: ${args.trim()}

请从以下维度分析:
1. **代码重复**: 是否有可以提取的公共逻辑
2. **函数复杂度**: 是否有过长或过于复杂的函数
3. **命名改进**: 是否有不够清晰的命名
4. **架构改进**: 是否有更好的模式或抽象
5. **TypeScript 优化**: 类型定义是否可以更精确

请先使用 read_file 读取文件，然后给出具体的重构建议和代码示例。`;
      },
    });

    registry.register({
      name: 'doc',
      description: '生成文档注释',
      usage: '/run doc <文件路径>',
      buildPrompt(args: string): string {
        if (!args.trim()) {
          return '请帮项目中缺少文档注释的核心文件添加 JSDoc 注释。';
        }
        return `请为以下文件中的函数和类添加 JSDoc 文档注释:
文件: ${args.trim()}

要求:
1. 先使用 read_file 读取源文件
2. 为每个导出的函数/类/接口添加 JSDoc 注释
3. 包含 @param, @returns, @throws, @example 等标签
4. 注释使用中文
5. 使用 apply_diff 添加注释，不要修改原有代码逻辑

请先读取文件，然后添加注释。`;
      },
    });

    return registry;
  }
}
