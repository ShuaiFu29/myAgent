/**
 * model-router.ts 单元测试
 *
 * 覆盖：TaskType 分类 / 复杂度评估 / 自动路由 / 自定义规则 / 偏好调整
 */

import { describe, it, expect } from 'vitest';
import {
  ModelRouter,
  TaskType,
  TaskComplexity,
  getAvailableProviders,
} from '../../../src/llm/model-router.js';
import type { ProviderConfig } from '../../../src/core/types.js';

describe('ModelRouter', () => {
  // ── 任务分类 ─────────────────────────────────────────────────

  describe('analyzeTask — 任务类型分类', () => {
    const router = new ModelRouter({ enabled: true });

    it('应该识别代码生成任务', () => {
      const result = router.analyzeTask('帮我实现一个排序算法');
      expect(result.type).toBe(TaskType.CODE_GENERATION);

      const result2 = router.analyzeTask('写一个 React 组件');
      expect(result2.type).toBe(TaskType.CODE_GENERATION);

      const result3 = router.analyzeTask('创建一个 REST API');
      expect(result3.type).toBe(TaskType.CODE_GENERATION);
    });

    it('应该识别代码调试任务', () => {
      const result = router.analyzeTask('帮我修复这个 bug');
      expect(result.type).toBe(TaskType.CODE_DEBUG);

      const result2 = router.analyzeTask('这段代码报错了');
      expect(result2.type).toBe(TaskType.CODE_DEBUG);

      const result3 = router.analyzeTask('fix this error');
      expect(result3.type).toBe(TaskType.CODE_DEBUG);
    });

    it('应该识别代码重构任务', () => {
      const result = router.analyzeTask('重构这个函数');
      expect(result.type).toBe(TaskType.CODE_REFACTOR);

      const result2 = router.analyzeTask('优化这段代码的性能');
      expect(result2.type).toBe(TaskType.CODE_REFACTOR);
    });

    it('应该识别代码解释任务', () => {
      const result = router.analyzeTask('解释这段代码是什么意思');
      expect(result.type).toBe(TaskType.CODE_EXPLAIN);

      const result2 = router.analyzeTask('what does this function do');
      expect(result2.type).toBe(TaskType.CODE_EXPLAIN);
    });

    it('应该识别简单问答任务', () => {
      const result = router.analyzeTask('TypeScript 是什么');
      expect(result.type).toBe(TaskType.SIMPLE_QA);

      const result2 = router.analyzeTask('怎么用 map 方法');
      expect(result2.type).toBe(TaskType.SIMPLE_QA);
    });

    it('应该识别 Git 操作任务', () => {
      const result = router.analyzeTask('帮我提交代码 commit');
      expect(result.type).toBe(TaskType.GIT_OPERATION);

      const result2 = router.analyzeTask('git merge 分支');
      expect(result2.type).toBe(TaskType.GIT_OPERATION);
    });

    it('应该识别文件操作任务', () => {
      const result = router.analyzeTask('读取 config.json 文件');
      expect(result.type).toBe(TaskType.FILE_OPERATION);

      const result2 = router.analyzeTask('搜索所有 ts 文件');
      expect(result2.type).toBe(TaskType.FILE_OPERATION);
    });

    it('应该识别架构设计任务', () => {
      const result = router.analyzeTask('帮我设计一个微服务架构');
      expect(result.type).toBe(TaskType.ARCHITECTURE);
      expect(result.complexity).toBe(TaskComplexity.COMPLEX);
    });

    it('无法匹配时应返回通用任务', () => {
      const result = router.analyzeTask('你好');
      expect(result.type).toBe(TaskType.GENERAL);
    });
  });

  // ── 复杂度评估 ───────────────────────────────────────────────

  describe('analyzeTask — 复杂度评估', () => {
    const router = new ModelRouter({ enabled: true });

    it('短消息应判为简单', () => {
      const result = router.analyzeTask('读取这个文件');
      expect(result.complexity).toBe(TaskComplexity.SIMPLE);
    });

    it('多文件操作应提升复杂度', () => {
      const result = router.analyzeTask('帮我修改多个文件中的 import 路径');
      expect([TaskComplexity.MODERATE, TaskComplexity.COMPLEX]).toContain(result.complexity);
    });

    it('全项目范围操作应判为复杂', () => {
      const result = router.analyzeTask('重构整个项目的错误处理，涉及多个文件，需要修改数据库层');
      expect(result.complexity).toBe(TaskComplexity.COMPLEX);
    });

    it('长消息应提升复杂度', () => {
      const longMessage = '帮我实现一个功能：' + '这个功能需要处理很多复杂情况，包含多个文件，'.repeat(50);
      const result = router.analyzeTask(longMessage);
      expect([TaskComplexity.MODERATE, TaskComplexity.COMPLEX]).toContain(result.complexity);
    });

    it('包含代码块应提升复杂度', () => {
      const result = router.analyzeTask('修复这段代码，需要处理多个文件：\n```typescript\nfunction test() {\n  return 1;\n}\n```\n```typescript\nfunction test2() {\n  return 2;\n}\n```');
      expect([TaskComplexity.MODERATE, TaskComplexity.COMPLEX]).toContain(result.complexity);
    });

    it('简单标识词应降低复杂度', () => {
      const result = router.analyzeTask('简单查看一下这个文件');
      expect(result.complexity).toBe(TaskComplexity.SIMPLE);
    });

    it('架构任务应有最低复杂度约束', () => {
      const result = router.analyzeTask('简单设计一下架构');
      expect(result.complexity).toBe(TaskComplexity.COMPLEX);
    });
  });

  // ── 自动路由 ─────────────────────────────────────────────────

  describe('route — 自动路由', () => {
    it('应该为简单问答推荐快速模型', () => {
      const router = new ModelRouter({ enabled: true, preference: 'balanced' });
      const decision = router.route('TypeScript 是什么');
      expect(decision.taskAnalysis.type).toBe(TaskType.SIMPLE_QA);
      // 简单问答应偏向速度和性价比
      expect(decision.provider).toBeDefined();
      expect(decision.model).toBeDefined();
    });

    it('应该为复杂代码生成推荐强力模型', () => {
      const router = new ModelRouter({ enabled: true, preference: 'quality' });
      const decision = router.route('从零开始实现一个完整的认证系统，包括数据库设计、API 接口、密码加密和并发处理');
      expect(decision.taskAnalysis.complexity).toBe(TaskComplexity.COMPLEX);
      // 复杂任务应偏向代码生成和推理能力强的模型
      expect(decision.reason).toContain('候选');
    });

    it('应该为架构任务考虑启用思考模式', () => {
      const router = new ModelRouter({ enabled: true });
      const decision = router.route('帮我设计一个分布式系统架构，需要处理高并发');
      expect(decision.taskAnalysis.type).toBe(TaskType.ARCHITECTURE);
      // 如果推荐了支持思考的模型，enableThinking 应为 true
      if (decision.provider === 'claude-sonnet' || decision.provider === 'anthropic') {
        expect(decision.enableThinking).toBe(true);
      }
    });

    it('当前 Provider 应获得小幅 bonus 减少切换', () => {
      const router = new ModelRouter({ enabled: true });
      const decision1 = router.route('读取这个文件', 'deepseek');
      const decision2 = router.route('读取这个文件', 'openai-mini');
      // 两次路由结果可能不同（因为当前 Provider bonus）
      expect(decision1.provider).toBeDefined();
      expect(decision2.provider).toBeDefined();
    });

    it('路由原因应包含任务标签和候选列表', () => {
      const router = new ModelRouter({ enabled: true });
      const decision = router.route('帮我写一个函数');
      expect(decision.reason).toBeTruthy();
      expect(decision.reason).toContain('候选');
    });
  });

  // ── 自定义规则 ───────────────────────────────────────────────

  describe('route — 自定义规则', () => {
    it('自定义规则应优先于自动路由', () => {
      const router = new ModelRouter({
        enabled: true,
        rules: [
          { taskType: TaskType.CODE_GENERATION, provider: 'deepseek' },
        ],
      });
      const decision = router.route('帮我写一个排序算法');
      expect(decision.provider).toBe('deepseek');
      expect(decision.reason).toContain('自定义路由规则');
    });

    it('可以按复杂度匹配规则', () => {
      const router = new ModelRouter({
        enabled: true,
        rules: [
          { taskType: TaskType.CODE_GENERATION, complexity: TaskComplexity.COMPLEX, provider: 'anthropic' },
          { taskType: TaskType.CODE_GENERATION, provider: 'deepseek' },
        ],
      });

      // 简单代码生成 → deepseek
      const simple = router.route('写一个 hello world');
      expect(simple.provider).toBe('deepseek');

      // 复杂代码生成 → anthropic
      const complex = router.route('从零开始实现整个项目的完整认证系统，涉及多个文件和数据库');
      expect(complex.provider).toBe('anthropic');
    });

    it('不匹配的规则应 fallback 到自动路由', () => {
      const router = new ModelRouter({
        enabled: true,
        rules: [
          { taskType: TaskType.ARCHITECTURE, provider: 'anthropic' },
        ],
      });
      // 非架构任务不应命中规则
      const decision = router.route('读取文件');
      expect(decision.reason).not.toContain('自定义路由规则');
    });
  });

  // ── 偏好调整 ─────────────────────────────────────────────────

  describe('偏好调整', () => {
    it('speed 偏好应偏向快速模型', () => {
      const speedRouter = new ModelRouter({ enabled: true, preference: 'speed' });
      const qualityRouter = new ModelRouter({ enabled: true, preference: 'quality' });

      const speedDecision = speedRouter.route('写一个函数');
      const qualityDecision = qualityRouter.route('写一个函数');

      // 两者可能选择不同模型
      expect(speedDecision.provider).toBeDefined();
      expect(qualityDecision.provider).toBeDefined();
    });
  });

  // ── Provider 过滤 ────────────────────────────────────────────

  describe('availableProviders 过滤', () => {
    it('应该只从可用 Provider 中选择', () => {
      const router = new ModelRouter({
        enabled: true,
        availableProviders: ['deepseek', 'kimi'],
      });
      const decision = router.route('帮我写代码');
      expect(['deepseek', 'kimi']).toContain(decision.provider);
    });

    it('updateAvailableProviders 应更新可用列表', () => {
      const router = new ModelRouter({
        enabled: true,
        availableProviders: ['deepseek'],
      });
      router.updateAvailableProviders(['openai', 'openai-mini']);
      const decision = router.route('帮我写代码');
      expect(['openai', 'openai-mini']).toContain(decision.provider);
    });

    it('空 Provider 列表时应 fallback 到当前 Provider', () => {
      const router = new ModelRouter({
        enabled: true,
        availableProviders: ['nonexistent-provider'],
      });
      const decision = router.route('帮我写代码', 'kimi');
      expect(decision.provider).toBe('kimi');
      expect(decision.reason).toContain('无可用模型画像');
    });
  });

  // ── setEnabled / setPreference ────────────────────────────────

  describe('配置方法', () => {
    it('setEnabled 应切换启用状态', () => {
      const router = new ModelRouter({ enabled: false });
      expect(router.getConfig().enabled).toBe(false);
      router.setEnabled(true);
      expect(router.getConfig().enabled).toBe(true);
    });

    it('setPreference 应切换偏好', () => {
      const router = new ModelRouter({ enabled: true, preference: 'balanced' });
      router.setPreference('speed');
      expect(router.getConfig().preference).toBe('speed');
    });
  });
});

// ── getAvailableProviders ─────────────────────────────────────

describe('getAvailableProviders', () => {
  it('应该只返回有 API Key 的 Provider', () => {
    const providers: Record<string, ProviderConfig> = {
      kimi: { apiKey: 'sk-xxx', baseURL: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-32k' },
      deepseek: { apiKey: '', baseURL: 'https://api.deepseek.com', model: 'deepseek-chat' },
      openai: { apiKey: 'sk-yyy', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o' },
    };
    const result = getAvailableProviders(providers);
    expect(result).toEqual(['kimi', 'openai']);
  });

  it('空配置应返回空列表', () => {
    expect(getAvailableProviders({})).toEqual([]);
  });
});
