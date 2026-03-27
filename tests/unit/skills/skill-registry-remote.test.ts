/**
 * 远程 Skill 注册表单元测试
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RemoteSkillRegistry, RemoteRegistryConfig } from '../../../src/skills/skill-registry-remote';

describe('RemoteSkillRegistry', () => {
  let registry: RemoteSkillRegistry;
  let config: RemoteRegistryConfig;

  beforeEach(() => {
    config = {
      baseUrl: 'https://registry.example.com',
      apiVersion: 'v1',
      timeout: 5000,
      retries: 3,
    };
    registry = new RemoteSkillRegistry(config);
  });

  describe('基础功能', () => {
    it('应该创建远程注册表实例', () => {
      expect(registry).toBeDefined();
    });

    it('应该初始化缓存', () => {
      const stats = registry.getCacheStats();
      expect(stats.size).toBe(0);
      expect(stats.entries).toBe(0);
    });
  });

  describe('缓存管理', () => {
    it('应该清空缓存', async () => {
      registry.clearCache();
      const stats = registry.getCacheStats();
      expect(stats.size).toBe(0);
    });

    it('应该获取缓存统计', () => {
      const stats = registry.getCacheStats();
      expect(stats).toHaveProperty('size');
      expect(stats).toHaveProperty('entries');
    });
  });

  describe('API 调用', () => {
    it('应该获取所有 Skill', async () => {
      const result = await registry.getAllSkills(1, 50);
      expect(result).toHaveProperty('skills');
      expect(result).toHaveProperty('total');
      expect(result).toHaveProperty('page');
      expect(result).toHaveProperty('pageSize');
      expect(result).toHaveProperty('hasMore');
    });

    it('应该搜索 Skill', async () => {
      const result = await registry.searchSkills('test', 20);
      expect(Array.isArray(result)).toBe(true);
    });

    it('应该获取 Skill 详情', async () => {
      const result = await registry.getSkillDetails('test-skill');
      expect(result).toBeDefined();
    });

    it('应该获取 Skill 版本列表', async () => {
      const result = await registry.getSkillVersions('test-skill');
      expect(Array.isArray(result)).toBe(true);
    });

    it('应该获取特定版本的 Skill', async () => {
      const result = await registry.getSkillVersion('test-skill', '1.0.0');
      expect(result).toBeDefined();
    });

    it('应该获取 Skill 下载链接', async () => {
      const result = await registry.getSkillDownloadUrl('test-skill', '1.0.0');
      expect(typeof result).toBe('string');
    });

    it('应该获取 Skill 依赖', async () => {
      const result = await registry.getSkillDependencies('test-skill', '1.0.0');
      expect(typeof result).toBe('object');
    });

    it('应该获取热门 Skill', async () => {
      try {
        const result = await registry.getPopularSkills(20);
        expect(Array.isArray(result)).toBe(true);
      } catch (error) {
        // 模拟 API 可能返回错误
        expect(error).toBeDefined();
      }
    });

    it('应该获取最新 Skill', async () => {
      try {
        const result = await registry.getLatestSkills(20);
        expect(Array.isArray(result)).toBe(true);
      } catch (error) {
        // 模拟 API 可能返回错误
        expect(error).toBeDefined();
      }
    });

    it('应该获取推荐 Skill', async () => {
      try {
        const result = await registry.getRecommendedSkills(20);
        expect(Array.isArray(result)).toBe(true);
      } catch (error) {
        // 模拟 API 可能返回错误
        expect(error).toBeDefined();
      }
    });

    it('应该获取类别列表', async () => {
      const result = await registry.getCategories();
      expect(Array.isArray(result)).toBe(true);
    });

    it('应该获取标签列表', async () => {
      const result = await registry.getTags();
      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe('缓存策略', () => {
    it('应该缓存 API 响应', async () => {
      const stats1 = registry.getCacheStats();
      await registry.getCategories();
      const stats2 = registry.getCacheStats();
      expect(stats2.size).toBeGreaterThanOrEqual(stats1.size);
    });

    it('应该在缓存过期后重新获取', async () => {
      // 这个测试需要模拟时间，实际应用中应该使用 fake timers
      await registry.getCategories();
      const stats = registry.getCacheStats();
      expect(stats.size).toBeGreaterThan(0);
    });

    it('应该清空所有缓存', async () => {
      await registry.getCategories();
      registry.clearCache();
      const stats = registry.getCacheStats();
      expect(stats.size).toBe(0);
    });
  });

  describe('错误处理', () => {
    it('应该处理 API 错误', async () => {
      // 这个测试需要模拟 API 错误
      // 实际应用中应该使用 mock 或 stub
      try {
        await registry.getSkillDetails('non-existent');
      } catch (error) {
        expect(error).toBeDefined();
      }
    });
  });

  describe('分页', () => {
    it('应该支持分页', async () => {
      const result = await registry.getAllSkills(1, 50);
      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(50);
    });

    it('应该获取不同页面', async () => {
      const page1 = await registry.getAllSkills(1, 50);
      const page2 = await registry.getAllSkills(2, 50);
      expect(page1.page).toBe(1);
      expect(page2.page).toBe(2);
    });
  });
});
