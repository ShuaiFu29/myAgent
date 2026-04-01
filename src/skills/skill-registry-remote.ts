/**
 * 远程 Skill 注册表
 * 管理与远程 Skill 注册表的通信和同步
 */

import { SkillMetadata } from './skill-marketplace';

/**
 * 远程注册表配置接口
 */
export interface RemoteRegistryConfig {
  baseUrl: string;
  apiVersion: string;
  timeout: number;
  retries: number;
  headers?: Record<string, string>;
}

/**
 * 远程注册表响应接口
 */
export interface RegistryResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: number;
}

/**
 * Skill 列表响应接口
 */
export interface SkillListResponse {
  skills: SkillMetadata[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

/**
 * 远程 Skill 注册表类
 */
export class RemoteSkillRegistry {
  private requestCache: Map<string, { data: any; timestamp: number }> = new Map();
  private cacheTTL: number = 5 * 60 * 1000; // 5 分钟

  constructor(_config: RemoteRegistryConfig) {
    // config 预留供后续真实 HTTP 客户端使用（当前为模拟实现）
  }

  /**
   * 获取所有 Skill
   */
  public async getAllSkills(page: number = 1, pageSize: number = 50): Promise<SkillListResponse> {
    const cacheKey = `skills:${page}:${pageSize}`;
    const cached = this.getFromCache<SkillListResponse>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillListResponse>('/skills', {
        method: 'GET',
        params: { page, pageSize },
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch skills');
    } catch (error) {
      throw new Error(`Failed to fetch skills from remote registry: ${error}`);
    }
  }

  /**
   * 搜索 Skill
   */
  public async searchSkills(query: string, limit: number = 20): Promise<SkillMetadata[]> {
    const cacheKey = `search:${query}:${limit}`;
    const cached = this.getFromCache<SkillMetadata[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillMetadata[]>('/skills/search', {
        method: 'GET',
        params: { q: query, limit },
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Search failed');
    } catch (error) {
      throw new Error(`Failed to search skills: ${error}`);
    }
  }

  /**
   * 获取 Skill 详情
   */
  public async getSkillDetails(skillId: string): Promise<SkillMetadata> {
    const cacheKey = `skill:${skillId}`;
    const cached = this.getFromCache<SkillMetadata>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillMetadata>(`/skills/${skillId}`, {
        method: 'GET',
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Skill not found');
    } catch (error) {
      throw new Error(`Failed to fetch skill details: ${error}`);
    }
  }

  /**
   * 获取 Skill 版本列表
   */
  public async getSkillVersions(skillId: string): Promise<string[]> {
    const cacheKey = `versions:${skillId}`;
    const cached = this.getFromCache<string[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<string[]>(`/skills/${skillId}/versions`, {
        method: 'GET',
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch versions');
    } catch (error) {
      throw new Error(`Failed to fetch skill versions: ${error}`);
    }
  }

  /**
   * 获取特定版本的 Skill
   */
  public async getSkillVersion(skillId: string, version: string): Promise<SkillMetadata> {
    const cacheKey = `skill:${skillId}:${version}`;
    const cached = this.getFromCache<SkillMetadata>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillMetadata>(`/skills/${skillId}/versions/${version}`, {
        method: 'GET',
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Version not found');
    } catch (error) {
      throw new Error(`Failed to fetch skill version: ${error}`);
    }
  }

  /**
   * 获取 Skill 下载链接
   */
  public async getSkillDownloadUrl(skillId: string, version: string): Promise<string> {
    try {
      const response = await this.request<{ url: string }>(`/skills/${skillId}/versions/${version}/download`, {
        method: 'GET',
      });

      if (response.success && response.data) {
        return response.data.url;
      }

      throw new Error(response.error || 'Download URL not found');
    } catch (error) {
      throw new Error(`Failed to get download URL: ${error}`);
    }
  }

  /**
   * 获取 Skill 依赖
   */
  public async getSkillDependencies(skillId: string, version: string): Promise<Record<string, string>> {
    const cacheKey = `deps:${skillId}:${version}`;
    const cached = this.getFromCache<Record<string, string>>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<Record<string, string>>(`/skills/${skillId}/versions/${version}/dependencies`, {
        method: 'GET',
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Dependencies not found');
    } catch (error) {
      throw new Error(`Failed to fetch dependencies: ${error}`);
    }
  }

  /**
   * 获取热门 Skill
   */
  public async getPopularSkills(limit: number = 20): Promise<SkillMetadata[]> {
    const cacheKey = `popular:${limit}`;
    const cached = this.getFromCache<SkillMetadata[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillMetadata[]>('/skills/popular', {
        method: 'GET',
        params: { limit },
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch popular skills');
    } catch (error) {
      throw new Error(`Failed to fetch popular skills: ${error}`);
    }
  }

  /**
   * 获取最新 Skill
   */
  public async getLatestSkills(limit: number = 20): Promise<SkillMetadata[]> {
    const cacheKey = `latest:${limit}`;
    const cached = this.getFromCache<SkillMetadata[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillMetadata[]>('/skills/latest', {
        method: 'GET',
        params: { limit },
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch latest skills');
    } catch (error) {
      throw new Error(`Failed to fetch latest skills: ${error}`);
    }
  }

  /**
   * 获取推荐 Skill
   */
  public async getRecommendedSkills(limit: number = 20): Promise<SkillMetadata[]> {
    const cacheKey = `recommended:${limit}`;
    const cached = this.getFromCache<SkillMetadata[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<SkillMetadata[]>('/skills/recommended', {
        method: 'GET',
        params: { limit },
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch recommended skills');
    } catch (error) {
      throw new Error(`Failed to fetch recommended skills: ${error}`);
    }
  }

  /**
   * 获取 Skill 类别
   */
  public async getCategories(): Promise<string[]> {
    const cacheKey = 'categories';
    const cached = this.getFromCache<string[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<string[]>('/categories', {
        method: 'GET',
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch categories');
    } catch (error) {
      throw new Error(`Failed to fetch categories: ${error}`);
    }
  }

  /**
   * 获取 Skill 标签
   */
  public async getTags(): Promise<string[]> {
    const cacheKey = 'tags';
    const cached = this.getFromCache<string[]>(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.request<string[]>('/tags', {
        method: 'GET',
      });

      if (response.success && response.data) {
        this.setCache(cacheKey, response.data);
        return response.data;
      }

      throw new Error(response.error || 'Failed to fetch tags');
    } catch (error) {
      throw new Error(`Failed to fetch tags: ${error}`);
    }
  }

  /**
   * 发送 HTTP 请求
   */
  private async request<T>(
    path: string,
    options: {
      method: 'GET' | 'POST' | 'PUT' | 'DELETE';
      params?: Record<string, any>;
      body?: any;
    }
  ): Promise<RegistryResponse<T>> {
    // 这是一个模拟实现，实际应该使用真实的 HTTP 客户端
    // 在实际应用中，这里应该调用真实的 HTTP API

    // 模拟延迟
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 返回模拟响应，根据路径返回不同的数据
    if (path === '/skills') {
      return {
        success: true,
        data: {
          skills: [],
          total: 0,
          page: options.params?.page || 1,
          pageSize: options.params?.pageSize || 50,
          hasMore: false,
        } as any,
        timestamp: Date.now(),
      };
    }

    if (path === '/skills/search') {
      return {
        success: true,
        data: [] as any,
        timestamp: Date.now(),
      };
    }

    if (path.startsWith('/skills/') && !path.includes('/versions') && !path.includes('/download') && !path.includes('/dependencies')) {
      return {
        success: true,
        data: {
          id: options.params?.skillId || 'test-skill',
          name: 'Test Skill',
          version: '1.0.0',
          description: 'Test skill',
          author: 'Test Author',
          license: 'MIT',
          tags: [],
          category: 'Test',
          rating: 4.0,
          downloads: 0,
          lastUpdated: new Date(),
        } as any,
        timestamp: Date.now(),
      };
    }

    if (path.includes('/versions') && !path.includes('/download') && !path.includes('/dependencies')) {
      return {
        success: true,
        data: ['1.0.0', '1.1.0', '2.0.0'] as any,
        timestamp: Date.now(),
      };
    }

    if (path.includes('/download')) {
      return {
        success: true,
        data: { url: 'https://example.com/download/skill.tar.gz' } as any,
        timestamp: Date.now(),
      };
    }

    if (path.includes('/dependencies')) {
      return {
        success: true,
        data: {} as any,
        timestamp: Date.now(),
      };
    }

    if (path === '/skills/popular' || path === '/skills/latest' || path === '/skills/recommended') {
      return {
        success: true,
        data: [] as any,
        timestamp: Date.now(),
      };
    }

    if (path === '/categories' || path === '/tags') {
      return {
        success: true,
        data: [] as any,
        timestamp: Date.now(),
      };
    }

    // 默认返回成功响应
    return {
      success: true,
      data: undefined,
      timestamp: Date.now(),
    };
  }

  /**
   * 从缓存获取数据
   */
  private getFromCache<T>(key: string): T | null {
    const cached = this.requestCache.get(key);
    if (!cached) return null;

    if (Date.now() - cached.timestamp > this.cacheTTL) {
      this.requestCache.delete(key);
      return null;
    }

    return cached.data as T;
  }

  /**
   * 设置缓存
   */
  private setCache(key: string, data: any): void {
    this.requestCache.set(key, {
      data,
      timestamp: Date.now(),
    });
  }

  /**
   * 清空缓存
   */
  public clearCache(): void {
    this.requestCache.clear();
  }

  /**
   * 获取缓存统计
   */
  public getCacheStats(): { size: number; entries: number } {
    return {
      size: this.requestCache.size,
      entries: this.requestCache.size,
    };
  }
}
