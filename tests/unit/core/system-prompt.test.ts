/**
 * system-prompt.ts 单元测试
 *
 * 覆盖：
 * - buildSystemPrompt 各个 section 的注入逻辑
 * - branchMemory 的注入与隔离
 * - 各可选字段存在/缺失时的行为
 */

import { describe, it, expect } from 'vitest';
import { buildSystemPrompt, type SystemPromptContext } from '../../../src/core/system-prompt.js';

function baseCtx(overrides: Partial<SystemPromptContext> = {}): SystemPromptContext {
  return {
    workingDir: '/home/user/project',
    ...overrides,
  };
}

describe('buildSystemPrompt', () => {
  describe('固定 section（始终存在）', () => {
    it('包含角色定义', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).toContain('角色');
      expect(prompt).toContain('AI 编程助手');
    });

    it('包含行为规范', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).toContain('行为规范');
      expect(prompt).toContain('apply_diff');
    });

    it('包含工具使用规则', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).toContain('工具使用规则');
      expect(prompt).toContain('read_file');
      expect(prompt).toContain('write_file');
    });

    it('包含输出格式', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).toContain('输出格式');
      expect(prompt).toContain('Markdown');
    });

    it('包含环境信息 — workingDir', () => {
      const prompt = buildSystemPrompt(baseCtx({ workingDir: '/custom/path' }));
      expect(prompt).toContain('/custom/path');
    });

    it('osInfo 传入时使用传入值', () => {
      const prompt = buildSystemPrompt(baseCtx({ osInfo: 'FreeBSD amd64' }));
      expect(prompt).toContain('FreeBSD amd64');
    });

    it('currentTime 传入时使用传入值', () => {
      const prompt = buildSystemPrompt(baseCtx({ currentTime: '2025-01-15 10:30:00' }));
      expect(prompt).toContain('2025-01-15 10:30:00');
    });
  });

  describe('可选 section', () => {
    it('projectContext 存在时注入', () => {
      const prompt = buildSystemPrompt(baseCtx({ projectContext: '## 项目概述\n这是一个测试项目' }));
      expect(prompt).toContain('## 项目概述');
      expect(prompt).toContain('这是一个测试项目');
    });

    it('projectContext 不存在时不注入', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).not.toContain('项目概述');
    });

    it('indexContext 存在时注入', () => {
      const prompt = buildSystemPrompt(baseCtx({ indexContext: '## 代码索引\nfoo: src/foo.ts:1' }));
      expect(prompt).toContain('## 代码索引');
      expect(prompt).toContain('src/foo.ts');
    });

    it('indexContext 不存在时不注入', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).not.toContain('代码索引');
    });

    it('memoryContent 存在时注入', () => {
      const prompt = buildSystemPrompt(baseCtx({ memoryContent: '## 持久记忆\n- 使用 vitest' }));
      expect(prompt).toContain('## 持久记忆');
      expect(prompt).toContain('使用 vitest');
    });

    it('memoryContent 不存在时不注入', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).not.toContain('持久记忆');
    });

    it('customInstructions 存在时注入', () => {
      const prompt = buildSystemPrompt(baseCtx({ customInstructions: '务必使用中文回复' }));
      expect(prompt).toContain('自定义指令');
      expect(prompt).toContain('务必使用中文回复');
    });

    it('customInstructions 不存在时不注入', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt).not.toContain('自定义指令');
    });
  });

  describe('branchMemory 分支记忆注入', () => {
    it('branchMemory 存在时注入专属节', () => {
      const prompt = buildSystemPrompt(baseCtx({ branchMemory: '- 这是分支记忆内容' }));
      expect(prompt).toContain('当前分支记忆');
      expect(prompt).toContain('- 这是分支记忆内容');
    });

    it('branchMemory 为空字符串时不注入', () => {
      const prompt = buildSystemPrompt(baseCtx({ branchMemory: '' }));
      expect(prompt).not.toContain('当前分支记忆');
    });

    it('branchMemory 为 undefined 时不注入', () => {
      const prompt = buildSystemPrompt(baseCtx({ branchMemory: undefined }));
      expect(prompt).not.toContain('当前分支记忆');
    });

    it('branchMemory 注入在 memoryContent 之后', () => {
      const prompt = buildSystemPrompt(baseCtx({
        memoryContent: '## 共享记忆',
        branchMemory: '- 分支专属',
      }));
      const sharedIdx = prompt.indexOf('## 共享记忆');
      const branchIdx = prompt.indexOf('当前分支记忆');
      expect(sharedIdx).toBeGreaterThanOrEqual(0);
      expect(branchIdx).toBeGreaterThan(sharedIdx);
    });

    it('branchMemory 注入在 customInstructions 之前', () => {
      const prompt = buildSystemPrompt(baseCtx({
        branchMemory: '- 分支专属',
        customInstructions: '自定义规则',
      }));
      const branchIdx = prompt.indexOf('当前分支记忆');
      const customIdx = prompt.indexOf('自定义指令');
      expect(branchIdx).toBeGreaterThanOrEqual(0);
      expect(customIdx).toBeGreaterThan(branchIdx);
    });

    it('分支记忆包含"切换分支后此内容将替换"提示', () => {
      const prompt = buildSystemPrompt(baseCtx({ branchMemory: '- 测试' }));
      expect(prompt).toContain('切换分支后此内容将替换');
    });
  });

  describe('sections 顺序', () => {
    it('角色 在 行为规范 之前', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt.indexOf('角色')).toBeLessThan(prompt.indexOf('行为规范'));
    });

    it('行为规范 在 工具使用规则 之前', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt.indexOf('行为规范')).toBeLessThan(prompt.indexOf('工具使用规则'));
    });

    it('环境信息 在 项目上下文 之前', () => {
      const prompt = buildSystemPrompt(baseCtx({ projectContext: '## 项目上下文' }));
      expect(prompt.indexOf('环境信息')).toBeLessThan(prompt.indexOf('## 项目上下文'));
    });
  });

  describe('输出格式', () => {
    it('返回非空字符串', () => {
      const prompt = buildSystemPrompt(baseCtx());
      expect(prompt.length).toBeGreaterThan(100);
    });

    it('各 section 之间有双换行分隔', () => {
      const prompt = buildSystemPrompt(baseCtx());
      // sections.join('\n\n') 的结果应含有 \n\n
      expect(prompt).toContain('\n\n');
    });
  });
});
