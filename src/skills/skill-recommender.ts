/**
 * Skill 推荐器模块
 * 提供基于标签、功能和使用历史的 Skill 推荐
 */

import { SkillMetadata, SkillSearchResult } from './skill-marketplace';

/**
 * 推荐选项接口
 */
export interface RecommendationOptions {
  userId?: string;
  limit?: number;
  minRating?: number;
  excludeInstalled?: boolean;
  installedSkills?: string[];
}

/**
 * 推荐结果接口
 */
export interface RecommendationResult {
  skillId: string;
  name: string;
  score: number;
  reason: string;
  metadata: SkillMetadata;
}

/**
 * 用户偏好接口
 */
export interface UserPreference {
  userId: string;
  preferredTags: string[];
  preferredCategories: string[];
  viewedSkills: string[];
  installedSkills: string[];
  lastUpdated: number;
}

/**
 * Skill 推荐器类
 */
export class SkillRecommender {
  private skills: Map<string, SkillMetadata> = new Map();
  private userPreferences: Map<string, UserPreference> = new Map();
  private tagWeights: Map<string, number> = new Map();

  constructor(skills: SkillMetadata[] = []) {
    for (const skill of skills) {
      this.skills.set(skill.id, skill);
      this.updateTagWeights(skill);
    }
  }

  /**
   * 更新标签权重
   */
  private updateTagWeights(skill: SkillMetadata): void {
    for (const tag of skill.tags) {
      const currentWeight = this.tagWeights.get(tag) || 0;
      this.tagWeights.set(tag, currentWeight + skill.rating);
    }
  }

  /**
   * 获取推荐 Skill
   */
  public getRecommendations(options: RecommendationOptions): RecommendationResult[] {
    const { userId, limit = 10, minRating = 0, excludeInstalled = false, installedSkills = [] } = options;

    let candidates = Array.from(this.skills.values());

    // 过滤最小评分
    candidates = candidates.filter(s => s.rating >= minRating);

    // 排除已安装的 Skill
    if (excludeInstalled) {
      candidates = candidates.filter(s => !installedSkills.includes(s.id));
    }

    // 计算推荐分数
    const recommendations = candidates.map(skill => {
      const score = this.calculateScore(skill, userId);
      const reason = this.getRecommendationReason(skill, userId);

      return {
        skillId: skill.id,
        name: skill.name,
        score,
        reason,
        metadata: skill,
      };
    });

    // 按分数排序
    recommendations.sort((a, b) => b.score - a.score);

    // 返回前 N 个
    return recommendations.slice(0, limit);
  }

  /**
   * 计算推荐分数
   */
  private calculateScore(skill: SkillMetadata, userId?: string): number {
    let score = 0;

    // 基础分数：评分和下载量
    score += skill.rating * 10;
    score += Math.log(skill.downloads + 1) * 5;

    // 用户偏好分数
    if (userId) {
      const preference = this.userPreferences.get(userId);
      if (preference) {
        // 标签匹配
        const matchedTags = skill.tags.filter(tag => preference.preferredTags.includes(tag));
        score += matchedTags.length * 20;

        // 分类匹配
        if (preference.preferredCategories.includes(skill.category)) {
          score += 30;
        }

        // 相似 Skill 匹配
        const similarSkills = this.findSimilarSkills(skill.id, preference.viewedSkills);
        score += similarSkills.length * 10;
      }
    }

    return score;
  }

  /**
   * 获取推荐原因
   */
  private getRecommendationReason(skill: SkillMetadata, userId?: string): string {
    const reasons: string[] = [];

    // 高评分
    if (skill.rating >= 4.5) {
      reasons.push('Highly rated');
    }

    // 热门
    if (skill.downloads > 1000) {
      reasons.push('Popular');
    }

    // 最近更新
    const daysSinceUpdate = (Date.now() - skill.lastUpdated) / (1000 * 60 * 60 * 24);
    if (daysSinceUpdate < 7) {
      reasons.push('Recently updated');
    }

    // 用户偏好
    if (userId) {
      const preference = this.userPreferences.get(userId);
      if (preference) {
        const matchedTags = skill.tags.filter(tag => preference.preferredTags.includes(tag));
        if (matchedTags.length > 0) {
          reasons.push(`Matches your interests: ${matchedTags.join(', ')}`);
        }
      }
    }

    return reasons.length > 0 ? reasons.join('; ') : 'Recommended for you';
  }

  /**
   * 查找相似 Skill
   */
  private findSimilarSkills(skillId: string, viewedSkills: string[]): string[] {
    const skill = this.skills.get(skillId);
    if (!skill) {
      return [];
    }

    const similar: string[] = [];
    for (const viewedId of viewedSkills) {
      const viewedSkill = this.skills.get(viewedId);
      if (!viewedSkill) continue;

      // 计算相似度（共同标签数）
      const commonTags = skill.tags.filter(tag => viewedSkill.tags.includes(tag));
      if (commonTags.length > 0) {
        similar.push(viewedId);
      }
    }

    return similar;
  }

  /**
   * 基于标签搜索
   */
  public searchByTags(tags: string[], limit: number = 20): SkillSearchResult[] {
    const results = Array.from(this.skills.values())
      .filter(skill => tags.some(tag => skill.tags.includes(tag)))
      .sort((a, b) => {
        // 计算标签匹配数
        const aMatches = tags.filter(tag => a.tags.includes(tag)).length;
        const bMatches = tags.filter(tag => b.tags.includes(tag)).length;
        if (aMatches !== bMatches) {
          return bMatches - aMatches;
        }
        return b.rating - a.rating;
      })
      .slice(0, limit)
      .map(skill => ({
        id: skill.id,
        name: skill.name,
        version: skill.version,
        description: skill.description,
        rating: skill.rating,
        downloads: skill.downloads,
        author: skill.author,
        tags: skill.tags,
      }));

    return results;
  }

  /**
   * 基于功能搜索
   */
  public searchByCategory(category: string, limit: number = 20): SkillSearchResult[] {
    const results = Array.from(this.skills.values())
      .filter(skill => skill.category === category)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, limit)
      .map(skill => ({
        id: skill.id,
        name: skill.name,
        version: skill.version,
        description: skill.description,
        rating: skill.rating,
        downloads: skill.downloads,
        author: skill.author,
        tags: skill.tags,
      }));

    return results;
  }

  /**
   * 记录用户查看
   */
  public recordView(userId: string, skillId: string): void {
    let preference = this.userPreferences.get(userId);
    if (!preference) {
      preference = {
        userId,
        preferredTags: [],
        preferredCategories: [],
        viewedSkills: [],
        installedSkills: [],
        lastUpdated: Date.now(),
      };
      this.userPreferences.set(userId, preference);
    }

    if (!preference.viewedSkills.includes(skillId)) {
      preference.viewedSkills.push(skillId);
    }

    // 更新用户偏好
    const skill = this.skills.get(skillId);
    if (skill) {
      for (const tag of skill.tags) {
        if (!preference.preferredTags.includes(tag)) {
          preference.preferredTags.push(tag);
        }
      }

      if (!preference.preferredCategories.includes(skill.category)) {
        preference.preferredCategories.push(skill.category);
      }
    }

    preference.lastUpdated = Date.now();
  }

  /**
   * 记录用户安装
   */
  public recordInstall(userId: string, skillId: string): void {
    let preference = this.userPreferences.get(userId);
    if (!preference) {
      preference = {
        userId,
        preferredTags: [],
        preferredCategories: [],
        viewedSkills: [],
        installedSkills: [],
        lastUpdated: Date.now(),
      };
      this.userPreferences.set(userId, preference);
    }

    if (!preference.installedSkills.includes(skillId)) {
      preference.installedSkills.push(skillId);
    }

    preference.lastUpdated = Date.now();
  }

  /**
   * 添加 Skill
   */
  public addSkill(skill: SkillMetadata): void {
    this.skills.set(skill.id, skill);
    this.updateTagWeights(skill);
  }

  /**
   * 获取用户偏好
   */
  public getUserPreference(userId: string): UserPreference | undefined {
    return this.userPreferences.get(userId);
  }

  /**
   * 获取热门标签
   */
  public getPopularTags(limit: number = 10): Array<{ tag: string; weight: number }> {
    return Array.from(this.tagWeights.entries())
      .map(([tag, weight]) => ({ tag, weight }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, limit);
  }
}
