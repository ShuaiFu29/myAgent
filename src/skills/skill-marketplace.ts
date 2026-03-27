/**
 * Skill 市场模块
 * 提供 Skill 的搜索、发现和元数据获取功能
 */

/**
 * Skill 元数据接口
 */
export interface SkillMetadata {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  license: string;
  tags: string[];
  category: string;
  rating: number;
  downloads: number;
  lastUpdated: number;
  homepage?: string;
  repository?: string;
  documentation?: string;
  dependencies?: Record<string, string>;
  compatibility?: {
    minVersion?: string;
    maxVersion?: string;
    platforms?: string[];
  };
}

/**
 * Skill 搜索结果接口
 */
export interface SkillSearchResult {
  id: string;
  name: string;
  version: string;
  description: string;
  rating: number;
  downloads: number;
  author: string;
  tags: string[];
}

/**
 * Skill 搜索选项接口
 */
export interface SkillSearchOptions {
  query?: string;
  tags?: string[];
  category?: string;
  sortBy?: 'rating' | 'downloads' | 'recent' | 'relevance';
  limit?: number;
  offset?: number;
}

/**
 * Skill 市场接口
 */
export interface ISkillMarketplace {
  search(options: SkillSearchOptions): Promise<SkillSearchResult[]>;
  getMetadata(skillId: string): Promise<SkillMetadata | null>;
  getCategories(): Promise<string[]>;
  getTrendingSkills(limit?: number): Promise<SkillSearchResult[]>;
  getRecommendedSkills(limit?: number): Promise<SkillSearchResult[]>;
}

/**
 * Skill 市场实现类
 */
export class SkillMarketplace implements ISkillMarketplace {
  private skills: Map<string, SkillMetadata> = new Map();
  private categories: Set<string> = new Set();

  constructor() {
    this.initializeDefaultSkills();
  }

  /**
   * 初始化默认 Skill
   */
  private initializeDefaultSkills(): void {
    // 这里可以从远程服务器加载 Skill 列表
    // 或者从本地缓存加载
  }

  /**
   * 搜索 Skill
   */
  public async search(options: SkillSearchOptions): Promise<SkillSearchResult[]> {
    let results = Array.from(this.skills.values());

    // 按查询字符串过滤
    if (options.query) {
      const query = options.query.toLowerCase();
      results = results.filter(
        skill =>
          skill.name.toLowerCase().includes(query) ||
          skill.description.toLowerCase().includes(query) ||
          skill.tags.some(tag => tag.toLowerCase().includes(query))
      );
    }

    // 按标签过滤
    if (options.tags && options.tags.length > 0) {
      results = results.filter(skill =>
        options.tags!.some(tag => skill.tags.includes(tag))
      );
    }

    // 按分类过滤
    if (options.category) {
      results = results.filter(skill => skill.category === options.category);
    }

    // 排序
    const sortBy = options.sortBy || 'relevance';
    results = this.sortResults(results, sortBy, options.query);

    // 分页
    const offset = options.offset || 0;
    const limit = options.limit || 20;
    results = results.slice(offset, offset + limit);

    // 转换为搜索结果格式
    return results.map(skill => ({
      id: skill.id,
      name: skill.name,
      version: skill.version,
      description: skill.description,
      rating: skill.rating,
      downloads: skill.downloads,
      author: skill.author,
      tags: skill.tags,
    }));
  }

  /**
   * 获取 Skill 元数据
   */
  public async getMetadata(skillId: string): Promise<SkillMetadata | null> {
    return this.skills.get(skillId) || null;
  }

  /**
   * 获取所有分类
   */
  public async getCategories(): Promise<string[]> {
    return Array.from(this.categories);
  }

  /**
   * 获取热门 Skill
   */
  public async getTrendingSkills(limit: number = 10): Promise<SkillSearchResult[]> {
    const results = Array.from(this.skills.values())
      .sort((a, b) => b.downloads - a.downloads)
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
   * 获取推荐 Skill
   */
  public async getRecommendedSkills(limit: number = 10): Promise<SkillSearchResult[]> {
    const results = Array.from(this.skills.values())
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
   * 添加 Skill 到市场
   */
  public addSkill(metadata: SkillMetadata): void {
    this.skills.set(metadata.id, metadata);
    this.categories.add(metadata.category);
  }

  /**
   * 移除 Skill
   */
  public removeSkill(skillId: string): boolean {
    return this.skills.delete(skillId);
  }

  /**
   * 更新 Skill 元数据
   */
  public updateSkill(skillId: string, metadata: Partial<SkillMetadata>): boolean {
    const skill = this.skills.get(skillId);
    if (!skill) {
      return false;
    }

    Object.assign(skill, metadata);
    return true;
  }

  /**
   * 获取 Skill 统计
   */
  public getStats(): {
    totalSkills: number;
    totalCategories: number;
    averageRating: number;
    totalDownloads: number;
  } {
    const skills = Array.from(this.skills.values());
    const totalDownloads = skills.reduce((sum, s) => sum + s.downloads, 0);
    const averageRating = skills.length > 0
      ? skills.reduce((sum, s) => sum + s.rating, 0) / skills.length
      : 0;

    return {
      totalSkills: skills.length,
      totalCategories: this.categories.size,
      averageRating,
      totalDownloads,
    };
  }

  /**
   * 排序结果
   */
  private sortResults(
    results: SkillMetadata[],
    sortBy: string,
    query?: string
  ): SkillMetadata[] {
    switch (sortBy) {
      case 'rating':
        return results.sort((a, b) => b.rating - a.rating);
      case 'downloads':
        return results.sort((a, b) => b.downloads - a.downloads);
      case 'recent':
        return results.sort((a, b) => b.lastUpdated - a.lastUpdated);
      case 'relevance':
      default:
        // 简单的相关性排序：匹配名称的排在前面
        if (query) {
          const queryLower = query.toLowerCase();
          return results.sort((a, b) => {
            const aNameMatch = a.name.toLowerCase().includes(queryLower) ? 1 : 0;
            const bNameMatch = b.name.toLowerCase().includes(queryLower) ? 1 : 0;
            if (aNameMatch !== bNameMatch) {
              return bNameMatch - aNameMatch;
            }
            return b.rating - a.rating;
          });
        }
        return results;
    }
  }
}
