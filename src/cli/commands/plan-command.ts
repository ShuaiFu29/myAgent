/**
 * /plan 命令辅助工具
 *
 * 提供计划步骤结构定义、Prompt 构建和 LLM 响应解析功能。
 * 从 repl.ts 拆分，保持向后兼容（repl.ts 重新 export 这些符号）。
 */

// ── 计划步骤结构 ───────────────────────────────────────────

/** 单个计划步骤 */
export interface PlanStep {
  step: number;
  title: string;
  description?: string;
  instruction: string;
}

// ── Prompt 构建 ────────────────────────────────────────────

/**
 * 构建生成计划的 prompt
 *
 * 要求 LLM 返回包含 JSON 代码块的计划，格式明确易于解析。
 */
export function buildPlanPrompt(taskDescription: string): string {
  return `请为以下任务创建一个分步执行计划。

任务描述: ${taskDescription}

请以如下 JSON 格式输出计划，用 \`\`\`json 代码块包裹：

\`\`\`json
[
  {
    "step": 1,
    "title": "步骤标题（简短）",
    "description": "可选的详细说明",
    "instruction": "给 AI 的具体执行指令，描述这一步需要做什么"
  },
  {
    "step": 2,
    "title": "...",
    "instruction": "..."
  }
]
\`\`\`

要求：
1. 每个步骤应该是独立可执行的
2. 步骤之间有明确的先后顺序
3. instruction 字段要足够详细，让 AI 能独立执行该步骤
4. 通常 3-8 个步骤为宜，不要拆分得过于细碎
5. 请分析任务后直接输出 JSON 计划，不需要额外的解释`;
}

// ── 响应解析 ────────────────────────────────────────────────

/**
 * 从 LLM 响应文本中解析计划步骤
 *
 * 支持两种格式：
 * 1. ```json [...] ``` 代码块
 * 2. 直接 JSON 数组 [...]
 */
export function parsePlanSteps(text: string): PlanStep[] {
  // 尝试提取 ```json ... ``` 代码块
  const codeBlockMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/);
  const jsonStr = codeBlockMatch ? codeBlockMatch[1].trim() : null;

  // 候选 JSON 来源
  const candidates: string[] = [];
  if (jsonStr) candidates.push(jsonStr);

  // 尝试直接匹配最外层的 JSON 数组
  const arrayMatch = text.match(/\[\s*\{[\s\S]*\}\s*\]/);
  if (arrayMatch) candidates.push(arrayMatch[0]);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (!Array.isArray(parsed)) continue;

      const steps: PlanStep[] = [];
      for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i];
        if (!item || typeof item !== 'object') continue;

        steps.push({
          step: typeof item.step === 'number' ? item.step : i + 1,
          title: String(item.title || `步骤 ${i + 1}`),
          description: item.description ? String(item.description) : undefined,
          instruction: String(item.instruction || item.title || ''),
        });
      }

      if (steps.length > 0) return steps;
    } catch {
      // 解析失败，尝试下一个候选
    }
  }

  return [];
}
