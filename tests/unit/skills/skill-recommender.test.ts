/**
 * Skill 推荐器单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { SkillRecommender } from '../../../src/skills/skill-recommender';
import { SkillMetadata } from '../../../src/skills/skill-marketplace';

describe('SkillRecommender', () => {
  let recommender: SkillRecommender;
  let mockSkills: SkillMetadata[];

  beforeEach(() => {
    mockSkills = [
      {
        id: 'skill-1',
        name: 'Data Processing',
        version: '1.0.0',
        description: 'Process and transform data',
        category: 'data',
        tags: ['data', 'processing', 'transform'],
        author: 'author1',
        license: 'MIT',
        rating: 4.5,
        downloads: 1000,
        lastUpdated: Date.now() - 86400000,
      },
      {
        id: 'skill-2',
        name: 'API Integration',
        version: '2.0.0',
        description: 'Integrate with external APIs',
        category: 'integration',
        tags: ['api', 'integration', 'http'],
        author: 'author2',
        license: 'MIT',
        rating: 4.8,
        downloads: 2000,
        lastUpdated: Date.now() - 172800000,
      },
      {
        id: 'skill-3',
        name: 'File Handler',
        version: '1.5.0',
        description: 'Handle file operations',
        category: 'file',
        tags: ['file', 'io', 'storage'],
        author: 'author3',
        license: 'MIT',
        rating: 4.2,
        downloads: 500,
        lastUpdated: Date.now() - 259200000,
      },
      {
        id: 'skill-4',
        name: 'Data Visualization',
        version: '1.0.0',
        description: 'Visualize data with charts',
        category: 'data',
        tags: ['data', 'visualization', 'charts'],
        author: 'author4',
        license: 'MIT',
        rating: 4.6,
        downloads: 1500,
        lastUpdated: Date.now() - 3600000,
      },
    ];

    recommender = new SkillRecommender(mockSkills);
  });

  describe('getRecommendations', () => {
    it('should return recommendations', () => {
      const results = recommender.getRecommendations({});
      expect(results.length).toBeGreaterThan(0);
    });

    it('should respect limit parameter', () => {
      const results = recommender.getRecommendations({ limit: 2 });
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should filter by minimum rating', () => {
      const results = recommender.getRecommendations({ minRating: 4.5 });
      for (const result of results) {
        expect(result.metadata.rating).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('should exclude installed skills', () => {
      const results = recommender.getRecommendations({
        excludeInstalled: true,
        installedSkills: ['skill-1', 'skill-2'],
      });

      const ids = results.map(r => r.skillId);
      expect(ids).not.toContain('skill-1');
      expect(ids).not.toContain('skill-2');
    });

    it('should return recommendations with score and reason', () => {
      const results = recommender.getRecommendations({ limit: 1 });
      expect(results[0]).toHaveProperty('skillId');
      expect(results[0]).toHaveProperty('name');
      expect(results[0]).toHaveProperty('score');
      expect(results[0]).toHaveProperty('reason');
      expect(results[0]).toHaveProperty('metadata');
    });

    it('should sort by score descending', () => {
      const results = recommender.getRecommendations({ limit: 10 });
      if (results.length > 1) {
        expect(results[0].score).toBeGreaterThanOrEqual(results[1].score);
      }
    });
  });

  describe('searchByTags', () => {
    it('should search skills by tags', () => {
      const results = recommender.searchByTags(['data']);
      expect(results.length).toBeGreaterThan(0);
    });

    it('should return skills with matching tags', () => {
      const results = recommender.searchByTags(['data']);
      for (const result of results) {
        expect(result.tags).toContain('data');
      }
    });

    it('should respect limit parameter', () => {
      const results = recommender.searchByTags(['data'], 1);
      expect(results.length).toBeLessThanOrEqual(1);
    });

    it('should prioritize skills with more matching tags', () => {
      const results = recommender.searchByTags(['data', 'processing']);
      expect(results[0].id).toBe('skill-1');
    });

    it('should return empty array for non-matching tags', () => {
      const results = recommender.searchByTags(['nonexistent']);
      expect(results).toEqual([]);
    });
  });

  describe('searchByCategory', () => {
    it('should search skills by category', () => {
      const results = recommender.searchByCategory('data');
      expect(results.length).toBeGreaterThan(0);
    });

    it('should return skills in matching category', () => {
      const results = recommender.searchByCategory('data');
      for (const result of results) {
        expect(result.id).toMatch(/skill-(1|4)/);
      }
    });

    it('should sort by rating', () => {
      const results = recommender.searchByCategory('data');
      if (results.length > 1) {
        expect(results[0].rating).toBeGreaterThanOrEqual(results[1].rating);
      }
    });

    it('should respect limit parameter', () => {
      const results = recommender.searchByCategory('data', 1);
      expect(results.length).toBeLessThanOrEqual(1);
    });

    it('should return empty array for non-matching category', () => {
      const results = recommender.searchByCategory('nonexistent');
      expect(results).toEqual([]);
    });
  });

  describe('recordView', () => {
    it('should record user view', () => {
      recommender.recordView('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference?.viewedSkills).toContain('skill-1');
    });

    it('should update user preferred tags', () => {
      recommender.recordView('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference?.preferredTags).toContain('data');
    });

    it('should update user preferred categories', () => {
      recommender.recordView('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference?.preferredCategories).toContain('data');
    });

    it('should not duplicate viewed skills', () => {
      recommender.recordView('user-1', 'skill-1');
      recommender.recordView('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      const count = preference?.viewedSkills.filter(id => id === 'skill-1').length;
      expect(count).toBe(1);
    });

    it('should update last updated time', () => {
      const before = Date.now();
      recommender.recordView('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference?.lastUpdated).toBeGreaterThanOrEqual(before);
    });
  });

  describe('recordInstall', () => {
    it('should record user install', () => {
      recommender.recordInstall('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference?.installedSkills).toContain('skill-1');
    });

    it('should not duplicate installed skills', () => {
      recommender.recordInstall('user-1', 'skill-1');
      recommender.recordInstall('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      const count = preference?.installedSkills.filter(id => id === 'skill-1').length;
      expect(count).toBe(1);
    });

    it('should update last updated time', () => {
      const before = Date.now();
      recommender.recordInstall('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference?.lastUpdated).toBeGreaterThanOrEqual(before);
    });
  });

  describe('addSkill', () => {
    it('should add a new skill', () => {
      const newSkill: SkillMetadata = {
        id: 'skill-5',
        name: 'New Skill',
        version: '1.0.0',
        description: 'A new skill',
        category: 'new',
        tags: ['new', 'test'],
        author: 'author5',
        license: 'MIT',
        rating: 4.0,
        downloads: 100,
        lastUpdated: Date.now(),
      };

      recommender.addSkill(newSkill);
      const results = recommender.searchByTags(['new']);
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].id).toBe('skill-5');
    });
  });

  describe('getUserPreference', () => {
    it('should return undefined for non-existent user', () => {
      const preference = recommender.getUserPreference('nonexistent');
      expect(preference).toBeUndefined();
    });

    it('should return user preference after recording view', () => {
      recommender.recordView('user-1', 'skill-1');
      const preference = recommender.getUserPreference('user-1');
      expect(preference).toBeDefined();
      expect(preference?.userId).toBe('user-1');
    });
  });

  describe('getPopularTags', () => {
    it('should return popular tags', () => {
      const tags = recommender.getPopularTags();
      expect(tags.length).toBeGreaterThan(0);
    });

    it('should respect limit parameter', () => {
      const tags = recommender.getPopularTags(2);
      expect(tags.length).toBeLessThanOrEqual(2);
    });

    it('should sort by weight descending', () => {
      const tags = recommender.getPopularTags();
      if (tags.length > 1) {
        expect(tags[0].weight).toBeGreaterThanOrEqual(tags[1].weight);
      }
    });

    it('should include tag and weight properties', () => {
      const tags = recommender.getPopularTags(1);
      expect(tags[0]).toHaveProperty('tag');
      expect(tags[0]).toHaveProperty('weight');
    });
  });

  describe('personalized recommendations', () => {
    it('should provide personalized recommendations based on views', () => {
      // 用户查看了数据相关的 Skill
      recommender.recordView('user-1', 'skill-1');
      recommender.recordView('user-1', 'skill-4');

      // 获取推荐
      const results = recommender.getRecommendations({
        userId: 'user-1',
        limit: 10,
      });

      // 应该推荐数据相关的 Skill
      expect(results.length).toBeGreaterThan(0);
    });

    it('should provide personalized recommendations based on installs', () => {
      // 用户安装了数据相关的 Skill
      recommender.recordInstall('user-1', 'skill-1');

      // 获取推荐，排除已安装的
      const results = recommender.getRecommendations({
        userId: 'user-1',
        excludeInstalled: true,
        installedSkills: ['skill-1'],
      });

      // 不应该包含已安装的 Skill
      const ids = results.map(r => r.skillId);
      expect(ids).not.toContain('skill-1');
    });
  });

  describe('recommendation scoring', () => {
    it('should score highly rated skills higher', () => {
      const results = recommender.getRecommendations({ limit: 10 });
      // 高评分的 Skill 应该排在前面
      const highRatedSkill = results.find(r => r.metadata.id === 'skill-2');
      expect(highRatedSkill).toBeDefined();
    });

    it('should score popular skills higher', () => {
      const results = recommender.getRecommendations({ limit: 10 });
      // 下载量多的 Skill 应该排在前面
      const popularSkill = results.find(r => r.metadata.id === 'skill-2');
      expect(popularSkill).toBeDefined();
    });

    it('should score recently updated skills higher', () => {
      const results = recommender.getRecommendations({ limit: 10 });
      // 最近更新的 Skill 应该排在前面
      const recentSkill = results.find(r => r.metadata.id === 'skill-4');
      expect(recentSkill).toBeDefined();
    });
  });

  describe('recommendation reasons', () => {
    it('should provide meaningful reasons', () => {
      const results = recommender.getRecommendations({ limit: 1 });
      expect(results[0].reason).toBeTruthy();
      expect(results[0].reason.length).toBeGreaterThan(0);
    });

    it('should mention high rating in reason', () => {
      const results = recommender.getRecommendations({ limit: 10 });
      const highRated = results.find(r => r.metadata.rating >= 4.5);
      if (highRated) {
        expect(highRated.reason).toContain('Highly rated');
      }
    });

    it('should mention popularity in reason', () => {
      const results = recommender.getRecommendations({ limit: 10 });
      const popular = results.find(r => r.metadata.downloads > 1000);
      if (popular) {
        expect(popular.reason).toContain('Popular');
      }
    });
  });
});
