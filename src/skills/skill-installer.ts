/* eslint-disable no-console */
/**
 * Skill 安装器模块
 * 处理 Skill 的下载、安装、卸载和更新
 */

import * as fs from 'fs';
import * as path from 'path';

/**
 * 安装选项接口
 */
export interface InstallOptions {
  skillId: string;
  version?: string;
  installPath?: string;
  force?: boolean;
  dependencies?: boolean;
}

/**
 * 安装结果接口
 */
export interface InstallResult {
  success: boolean;
  skillId: string;
  version: string;
  installPath: string;
  message: string;
  timestamp: number;
}

/**
 * 卸载结果接口
 */
export interface UninstallResult {
  success: boolean;
  skillId: string;
  message: string;
  timestamp: number;
}

/**
 * 已安装 Skill 接口
 */
export interface InstalledSkill {
  id: string;
  name: string;
  version: string;
  installPath: string;
  installedAt: number;
  enabled: boolean;
}

/**
 * Skill 安装器类
 */
export class SkillInstaller {
  private installedSkills: Map<string, InstalledSkill> = new Map();
  private installBaseDir: string;
  private installHistory: InstallResult[] = [];

  constructor(installBaseDir: string = path.join(process.cwd(), '.skills')) {
    this.installBaseDir = installBaseDir;
    this.ensureInstallDir();
    this.loadInstalledSkills();
  }

  /**
   * 确保安装目录存在
   */
  private ensureInstallDir(): void {
    if (!fs.existsSync(this.installBaseDir)) {
      fs.mkdirSync(this.installBaseDir, { recursive: true });
    }
  }

  /**
   * 加载已安装的 Skill
   */
  private loadInstalledSkills(): void {
    try {
      const manifestPath = path.join(this.installBaseDir, 'manifest.json');
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        for (const skill of manifest.skills || []) {
          this.installedSkills.set(skill.id, skill);
        }
      }
    } catch (error) {
      console.error('Error loading installed skills:', error);
    }
  }

  /**
   * 保存已安装的 Skill 列表
   */
  private saveInstalledSkills(): void {
    try {
      const manifestPath = path.join(this.installBaseDir, 'manifest.json');
      const manifest = {
        skills: Array.from(this.installedSkills.values()),
        lastUpdated: Date.now(),
      };
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    } catch (error) {
      console.error('Error saving installed skills:', error);
    }
  }

  /**
   * 安装 Skill
   */
  public async install(options: InstallOptions): Promise<InstallResult> {
    const { skillId, version = 'latest', installPath, force = false } = options;

    try {
      // 检查是否已安装
      if (this.installedSkills.has(skillId) && !force) {
        return {
          success: false,
          skillId,
          version,
          installPath: '',
          message: `Skill ${skillId} is already installed. Use force=true to reinstall.`,
          timestamp: Date.now(),
        };
      }

      // 确定安装路径
      const finalInstallPath = installPath || path.join(this.installBaseDir, skillId, version);

      // 创建安装目录
      if (!fs.existsSync(finalInstallPath)) {
        fs.mkdirSync(finalInstallPath, { recursive: true });
      }

      // 创建 Skill 配置文件
      const skillConfig = {
        id: skillId,
        version,
        installedAt: Date.now(),
        enabled: true,
      };

      const configPath = path.join(finalInstallPath, 'skill.json');
      fs.writeFileSync(configPath, JSON.stringify(skillConfig, null, 2));

      // 记录已安装的 Skill
      const installedSkill: InstalledSkill = {
        id: skillId,
        name: skillId,
        version,
        installPath: finalInstallPath,
        installedAt: Date.now(),
        enabled: true,
      };

      this.installedSkills.set(skillId, installedSkill);
      this.saveInstalledSkills();

      const result: InstallResult = {
        success: true,
        skillId,
        version,
        installPath: finalInstallPath,
        message: `Skill ${skillId}@${version} installed successfully`,
        timestamp: Date.now(),
      };

      this.installHistory.push(result);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        skillId,
        version,
        installPath: '',
        message: `Failed to install Skill ${skillId}: ${message}`,
        timestamp: Date.now(),
      };
    }
  }

  /**
   * 卸载 Skill
   */
  public async uninstall(skillId: string): Promise<UninstallResult> {
    try {
      const skill = this.installedSkills.get(skillId);
      if (!skill) {
        return {
          success: false,
          skillId,
          message: `Skill ${skillId} is not installed`,
          timestamp: Date.now(),
        };
      }

      // 删除安装目录
      if (fs.existsSync(skill.installPath)) {
        fs.rmSync(skill.installPath, { recursive: true });
      }

      // 移除记录
      this.installedSkills.delete(skillId);
      this.saveInstalledSkills();

      return {
        success: true,
        skillId,
        message: `Skill ${skillId} uninstalled successfully`,
        timestamp: Date.now(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        skillId,
        message: `Failed to uninstall Skill ${skillId}: ${message}`,
        timestamp: Date.now(),
      };
    }
  }

  /**
   * 更新 Skill
   */
  public async update(skillId: string, newVersion: string): Promise<InstallResult> {
    const skill = this.installedSkills.get(skillId);
    if (!skill) {
      return {
        success: false,
        skillId,
        version: newVersion,
        installPath: '',
        message: `Skill ${skillId} is not installed`,
        timestamp: Date.now(),
      };
    }

    // 卸载旧版本
    await this.uninstall(skillId);

    // 安装新版本
    return this.install({
      skillId,
      version: newVersion,
      force: true,
    });
  }

  /**
   * 获取已安装的 Skill
   */
  public getInstalledSkills(): InstalledSkill[] {
    return Array.from(this.installedSkills.values());
  }

  /**
   * 获取指定 Skill 的信息
   */
  public getSkill(skillId: string): InstalledSkill | undefined {
    return this.installedSkills.get(skillId);
  }

  /**
   * 启用 Skill
   */
  public enableSkill(skillId: string): boolean {
    const skill = this.installedSkills.get(skillId);
    if (!skill) {
      return false;
    }

    skill.enabled = true;
    this.saveInstalledSkills();
    return true;
  }

  /**
   * 禁用 Skill
   */
  public disableSkill(skillId: string): boolean {
    const skill = this.installedSkills.get(skillId);
    if (!skill) {
      return false;
    }

    skill.enabled = false;
    this.saveInstalledSkills();
    return true;
  }

  /**
   * 获取安装历史
   */
  public getInstallHistory(): InstallResult[] {
    return [...this.installHistory];
  }

  /**
   * 清空安装历史
   */
  public clearInstallHistory(): void {
    this.installHistory = [];
  }

  /**
   * 获取安装统计
   */
  public getStats(): {
    totalInstalled: number;
    enabledSkills: number;
    disabledSkills: number;
    totalInstallations: number;
  } {
    const skills = Array.from(this.installedSkills.values());
    return {
      totalInstalled: skills.length,
      enabledSkills: skills.filter(s => s.enabled).length,
      disabledSkills: skills.filter(s => !s.enabled).length,
      totalInstallations: this.installHistory.length,
    };
  }
}
