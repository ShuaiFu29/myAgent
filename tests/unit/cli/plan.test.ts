/**
 * /plan 命令辅助函数测试
 */

import { describe, it, expect } from 'vitest';
// plan-command.ts 中定义，repl.ts 通过 re-export 对外暴露
// 测试直接从源模块导入以避免加载整个 REPL
import { parsePlanSteps, buildPlanPrompt } from '../../../src/cli/commands/plan-command.js';

describe('buildPlanPrompt', () => {
  it('应包含任务描述', () => {
    const prompt = buildPlanPrompt('重构用户模块');
    expect(prompt).toContain('重构用户模块');
  });

  it('应包含 JSON 格式要求', () => {
    const prompt = buildPlanPrompt('添加登录功能');
    expect(prompt).toContain('json');
    expect(prompt).toContain('step');
    expect(prompt).toContain('title');
    expect(prompt).toContain('instruction');
  });
});

describe('parsePlanSteps', () => {
  it('应从 ```json 代码块中解析步骤', () => {
    const text = `好的，以下是计划：

\`\`\`json
[
  {
    "step": 1,
    "title": "分析现有代码",
    "description": "查看 src/utils 目录结构",
    "instruction": "读取 src/utils 目录下的所有文件，分析代码结构和依赖关系"
  },
  {
    "step": 2,
    "title": "创建新模块",
    "instruction": "将 helper 函数提取到独立的 helpers.ts 文件中"
  }
]
\`\`\`

以上就是执行计划。`;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(2);
    expect(steps[0].step).toBe(1);
    expect(steps[0].title).toBe('分析现有代码');
    expect(steps[0].description).toBe('查看 src/utils 目录结构');
    expect(steps[0].instruction).toContain('读取 src/utils 目录');
    expect(steps[1].step).toBe(2);
    expect(steps[1].title).toBe('创建新模块');
    expect(steps[1].description).toBeUndefined();
  });

  it('应从纯 ``` 代码块（无 json 标记）中解析', () => {
    const text = `计划如下：

\`\`\`
[
  {
    "step": 1,
    "title": "第一步",
    "instruction": "执行操作 A"
  }
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(1);
    expect(steps[0].title).toBe('第一步');
  });

  it('应从裸 JSON 数组中解析', () => {
    const text = `[
  {
    "step": 1,
    "title": "检查配置",
    "instruction": "查看 config.json 文件"
  },
  {
    "step": 2,
    "title": "修改设置",
    "instruction": "更新超时配置"
  }
]`;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(2);
    expect(steps[0].title).toBe('检查配置');
    expect(steps[1].title).toBe('修改设置');
  });

  it('step 编号缺失时应自动填充', () => {
    const text = `\`\`\`json
[
  { "title": "步骤 A", "instruction": "做 A" },
  { "title": "步骤 B", "instruction": "做 B" },
  { "title": "步骤 C", "instruction": "做 C" }
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(3);
    expect(steps[0].step).toBe(1);
    expect(steps[1].step).toBe(2);
    expect(steps[2].step).toBe(3);
  });

  it('title 缺失时应生成默认值', () => {
    const text = `\`\`\`json
[
  { "step": 1, "instruction": "做某事" }
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(1);
    expect(steps[0].title).toBe('步骤 1');
    expect(steps[0].instruction).toBe('做某事');
  });

  it('instruction 缺失时应回退到 title', () => {
    const text = `\`\`\`json
[
  { "step": 1, "title": "分析代码" }
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(1);
    expect(steps[0].instruction).toBe('分析代码');
  });

  it('无法解析时应返回空数组', () => {
    expect(parsePlanSteps('这是一段普通文本，没有 JSON')).toEqual([]);
    expect(parsePlanSteps('')).toEqual([]);
    expect(parsePlanSteps('```json\n{"not": "array"}\n```')).toEqual([]);
  });

  it('JSON 格式错误时应返回空数组', () => {
    const text = `\`\`\`json
[
  { "step": 1, "title": "不完整的 JSON"
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toEqual([]);
  });

  it('应忽略数组中的非对象元素', () => {
    const text = `\`\`\`json
[
  { "step": 1, "title": "有效步骤", "instruction": "做 A" },
  null,
  42,
  "字符串",
  { "step": 2, "title": "另一个有效步骤", "instruction": "做 B" }
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(2);
    expect(steps[0].title).toBe('有效步骤');
    expect(steps[1].title).toBe('另一个有效步骤');
  });

  it('应处理复杂的混合文本和代码块场景', () => {
    const text = `## 任务分析

经过分析，这个任务需要以下步骤来完成：

\`\`\`json
[
  {
    "step": 1,
    "title": "读取源文件",
    "description": "首先需要了解当前代码结构",
    "instruction": "使用 read_file 工具读取 src/index.ts"
  },
  {
    "step": 2,
    "title": "重构函数",
    "description": "将大函数拆分为小函数",
    "instruction": "将 processData 函数拆分为 validateInput、transformData、formatOutput 三个函数"
  },
  {
    "step": 3,
    "title": "添加测试",
    "instruction": "为新拆分的三个函数分别编写单元测试"
  }
]
\`\`\`

上述计划将帮助我们系统地完成重构工作。`;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(3);
    expect(steps[0].title).toBe('读取源文件');
    expect(steps[1].title).toBe('重构函数');
    expect(steps[1].description).toBe('将大函数拆分为小函数');
    expect(steps[2].title).toBe('添加测试');
    expect(steps[2].instruction).toContain('单元测试');
  });

  it('应处理包含特殊字符的 instruction', () => {
    const text = `\`\`\`json
[
  {
    "step": 1,
    "title": "执行命令",
    "instruction": "运行 npm install && npm run build"
  },
  {
    "step": 2,
    "title": "修改文件",
    "instruction": "在 src/config.ts 中将 timeout 从 30 改为 60"
  }
]
\`\`\``;

    const steps = parsePlanSteps(text);
    expect(steps).toHaveLength(2);
    expect(steps[0].instruction).toContain('npm install');
  });
});
