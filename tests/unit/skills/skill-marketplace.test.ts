/**
 * Skill 市场单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { SkillMarketplace, SkillMetadata } from '../../../src/skills/skill-marketplace';

describe('SkillMarketplace', () => {
  let marketplace: SkillMarketplace;
  let mockSkills: SkillMetadata[];

  beforeEach(() => {
    marketplace = new SkillMarketplace();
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
    ];

    // 添加 mock skills 到市场
    for (const skill of mockSkills) {
      marketplace.addSkill(skill);
    }
  });

  describe('search', () => {
    it('should search skills by query', async () => {
      const results = await marketplace.search({ query: 'data' });
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].name).toContain('Data');
    });

    it('should return empty array for non-matching query', async () => {
      const results = await marketplace.search({ query: 'nonexistent' });
      expect(results).toEqual([]);
    });

    it('should search case-insensitively', async () => {
      const results = await marketplace.search({ query: 'API' });
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].id).toBe('skill-2');
    });

    it('should respect limit parameter', async () => {
      const results = await marketplace.search({ limit: 2 });
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should search by description', async () => {
      const results = await marketplace.search({ query: 'transform' });
      expect(results.length).toBeGreaterThan(0);
    });
  });

  describe('searchByTags', () => {
    it('should search skills by single tag', async () => {
      const results = await marketplace.search({ tags: ['data'] });
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].tags).toContain('data');
    });

    it('should search skills by multiple tags', async () => {
      const results = await marketplace.search({ tags: ['api', 'integration'] });
      expect(results.length).toBeGreaterThan(0);
    });

    it('should return empty array for non-matching tags', async () => {
      const results = await marketplace.search({ tags: ['nonexistent'] });
      expect(results).toEqual([]);
    });

    it('should respect limit parameter', async () => {
      const results = await marketplace.search({ tags: ['data', 'api', 'file'], limit: 1 });
      expect(results.length).toBeLessThanOrEqual(1);
    });
  });

  describe('searchByCategory', () => {
    it('should search skills by category', async () => {
      const results = await marketplace.search({ category: 'data' });
      expect(results.length).toBeGreaterThan(0);
      // 验证返回的是数据分类的 Skill
      expect(results[0].id).toMatch(/skill-(1|4)/);
    });

    it('should return empty array for non-matching category', async () => {
      const results = await marketplace.search({ category: 'nonexistent' });
      expect(results).toEqual([]);
    });

    it('should respect limit parameter', async () => {
      const results = await marketplace.search({ category: 'data', limit: 1 });
      expect(results.length).toBeLessThanOrEqual(1);
    });
  });

  describe('getMetadata', () => {
    it('should return skill metadata by id', async () => {
      const metadata = await marketplace.getMetadata('skill-1');
      expect(metadata).toBeDefined();
      expect(metadata?.id).toBe('skill-1');
      expect(metadata?.name).toBe('Data Processing');
    });

    it('should return null for non-existent skill', async () => {
      const metadata = await marketplace.getMetadata('nonexistent');
      expect(metadata).toBeNull();
    });

    it('should return complete metadata', async () => {
      const metadata = await marketplace.getMetadata('skill-2');
      expect(metadata).toHaveProperty('id');
      expect(metadata).toHaveProperty('name');
      expect(metadata).toHaveProperty('version');
      expect(metadata).toHaveProperty('description');
      expect(metadata).toHaveProperty('category');
      expect(metadata).toHaveProperty('tags');
      expect(metadata).toHaveProperty('author');
      expect(metadata).toHaveProperty('rating');
      expect(metadata).toHaveProperty('downloads');
    });
  });

  describe('getTrendingSkills', () => {
    it('should return trending skills sorted by downloads', async () => {
      const results = await marketplace.getTrendingSkills();
      expect(results.length).toBeGreaterThan(0);
      if (results.length > 1) {
        expect(results[0].downloads).toBeGreaterThanOrEqual(results[1].downloads);
      }
    });

    it('should respect limit parameter', async () => {
      const results = await marketplace.getTrendingSkills(2);
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should return skills with highest downloads first', async () => {
      const results = await marketplace.getTrendingSkills();
      expect(results[0].id).toBe('skill-2');
    });
  });

  describe('getRecommendedSkills', () => {
    it('should return recommended skills sorted by rating', async () => {
      const results = await marketplace.getRecommendedSkills();
      expect(results.length).toBeGreaterThan(0);
      if (results.length > 1) {
        expect(results[0].rating).toBeGreaterThanOrEqual(results[1].rating);
      }
    });

    it('should respect limit parameter', async () => {
      const results = await marketplace.getRecommendedSkills(2);
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should return skills with highest rating first', async () => {
      const results = await marketplace.getRecommendedSkills();
      expect(results[0].id).toBe('skill-2');
    });
  });

  describe('addSkill', () => {
    it('should add a new skill', async () => {
      const newSkill: SkillMetadata = {
        id: 'skill-4',
        name: 'New Skill',
        version: '1.0.0',
        description: 'A new skill',
        category: 'new',
        tags: ['new'],
        author: 'author4',
        license: 'MIT',
        rating: 4.0,
        downloads: 0,
        lastUpdated: Date.now(),
      };

      marketplace.addSkill(newSkill);
      const metadata = await marketplace.getMetadata('skill-4');
      expect(metadata).toBeDefined();
      expect(metadata?.name).toBe('New Skill');
    });

    it('should update existing skill', async () => {
      const updatedSkill: SkillMetadata = {
        ...mockSkills[0],
        version: '2.0.0',
        rating: 4.9,
      };

      marketplace.addSkill(updatedSkill);
      const metadata = await marketplace.getMetadata('skill-1');
      expect(metadata?.version).toBe('2.0.0');
      expect(metadata?.rating).toBe(4.9);
    });
  });

  describe('removeSkill', () => {
    it('should remove a skill', () => {
      const result = marketplace.removeSkill('skill-1');
      expect(result).toBe(true);
    });

    it('should return false for non-existent skill', () => {
      const result = marketplace.removeSkill('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('updateSkill', () => {
    it('should update skill metadata', () => {
      const result = marketplace.updateSkill('skill-1', { rating: 4.9 });
      expect(result).toBe(true);
    });

    it('should return false for non-existent skill', () => {
      const result = marketplace.updateSkill('nonexistent', { rating: 4.9 });
      expect(result).toBe(false);
    });
  });

  describe('getStats', () => {
    it('should return marketplace statistics', () => {
      const stats = marketplace.getStats();
      expect(stats).toHaveProperty('totalSkills');
      expect(stats).toHaveProperty('totalCategories');
      expect(stats).toHaveProperty('averageRating');
      expect(stats).toHaveProperty('totalDownloads');
    });

    it('should calculate correct total skills', () => {
      const stats = marketplace.getStats();
      expect(stats.totalSkills).toBe(3);
    });

    it('should calculate correct average rating', () => {
      const stats = marketplace.getStats();
      const expectedAverage = (4.5 + 4.8 + 4.2) / 3;
      expect(stats.averageRating).toBeCloseTo(expectedAverage, 2);
    });

    it('should calculate correct total downloads', () => {
      const stats = marketplace.getStats();
      expect(stats.totalDownloads).toBe(3500);
    });

    it('should count total categories', () => {
      const stats = marketplace.getStats();
      expect(stats.totalCategories).toBe(3);
    });
  });

  describe('getCategories', () => {
    it('should return all categories', async () => {
      const categories = await marketplace.getCategories();
      expect(categories.length).toBe(3);
      expect(categories).toContain('data');
      expect(categories).toContain('integration');
      expect(categories).toContain('file');
    });
  });

  describe('sorting', () => {
    it('should sort by rating', async () => {
      const results = await marketplace.search({ sortBy: 'rating' });
      if (results.length > 1) {
        expect(results[0].rating).toBeGreaterThanOrEqual(results[1].rating);
      }
    });

    it('should sort by downloads', async () => {
      const results = await marketplace.search({ sortBy: 'downloads' });
      if (results.length > 1) {
        expect(results[0].downloads).toBeGreaterThanOrEqual(results[1].downloads);
      }
    });

    it('should sort by recent', async () => {
      const results = await marketplace.search({ sortBy: 'recent' });
      // 验证搜索返回结果
      expect(results.length).toBeGreaterThan(0);
    });
  });
});
