/**
 * Skill 安装器单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { SkillInstaller } from '../../../src/skills/skill-installer';

describe('SkillInstaller', () => {
  let installer: SkillInstaller;
  let testInstallDir: string;

  beforeEach(() => {
    testInstallDir = path.join(__dirname, '.test-skills');
    installer = new SkillInstaller(testInstallDir);
  });

  afterEach(() => {
    // 清理测试目录
    if (fs.existsSync(testInstallDir)) {
      fs.rmSync(testInstallDir, { recursive: true });
    }
  });

  describe('install', () => {
    it('should install a skill successfully', async () => {
      const result = await installer.install({
        skillId: 'test-skill-1',
        version: '1.0.0',
      });

      expect(result.success).toBe(true);
      expect(result.skillId).toBe('test-skill-1');
      expect(result.version).toBe('1.0.0');
      expect(result.message).toContain('installed successfully');
    });

    it('should create skill directory', async () => {
      await installer.install({
        skillId: 'test-skill-2',
        version: '1.0.0',
      });

      const skillDir = path.join(testInstallDir, 'test-skill-2', '1.0.0');
      expect(fs.existsSync(skillDir)).toBe(true);
    });

    it('should create skill.json config file', async () => {
      await installer.install({
        skillId: 'test-skill-3',
        version: '1.0.0',
      });

      const configPath = path.join(testInstallDir, 'test-skill-3', '1.0.0', 'skill.json');
      expect(fs.existsSync(configPath)).toBe(true);

      const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      expect(config.id).toBe('test-skill-3');
      expect(config.version).toBe('1.0.0');
    });

    it('should prevent duplicate installation without force', async () => {
      await installer.install({
        skillId: 'test-skill-4',
        version: '1.0.0',
      });

      const result = await installer.install({
        skillId: 'test-skill-4',
        version: '1.0.0',
      });

      expect(result.success).toBe(false);
      expect(result.message).toContain('already installed');
    });

    it('should allow reinstall with force flag', async () => {
      await installer.install({
        skillId: 'test-skill-5',
        version: '1.0.0',
      });

      const result = await installer.install({
        skillId: 'test-skill-5',
        version: '1.0.0',
        force: true,
      });

      expect(result.success).toBe(true);
    });

    it('should use custom install path', async () => {
      const customPath = path.join(testInstallDir, 'custom', 'path');
      const result = await installer.install({
        skillId: 'test-skill-6',
        version: '1.0.0',
        installPath: customPath,
      });

      expect(result.installPath).toBe(customPath);
      expect(fs.existsSync(customPath)).toBe(true);
    });

    it('should record installation in history', async () => {
      await installer.install({
        skillId: 'test-skill-7',
        version: '1.0.0',
      });

      const history = installer.getInstallHistory();
      expect(history.length).toBeGreaterThan(0);
      expect(history[0].skillId).toBe('test-skill-7');
    });
  });

  describe('uninstall', () => {
    it('should uninstall a skill successfully', async () => {
      await installer.install({
        skillId: 'test-skill-8',
        version: '1.0.0',
      });

      const result = await installer.uninstall('test-skill-8');
      expect(result.success).toBe(true);
      expect(result.message).toContain('uninstalled successfully');
    });

    it('should remove skill directory', async () => {
      await installer.install({
        skillId: 'test-skill-9',
        version: '1.0.0',
      });

      await installer.uninstall('test-skill-9');

      const skillDir = path.join(testInstallDir, 'test-skill-9', '1.0.0');
      expect(fs.existsSync(skillDir)).toBe(false);
    });

    it('should fail for non-existent skill', async () => {
      const result = await installer.uninstall('nonexistent');
      expect(result.success).toBe(false);
      expect(result.message).toContain('not installed');
    });

    it('should remove from installed skills list', async () => {
      await installer.install({
        skillId: 'test-skill-10',
        version: '1.0.0',
      });

      await installer.uninstall('test-skill-10');

      const skills = installer.getInstalledSkills();
      expect(skills.find(s => s.id === 'test-skill-10')).toBeUndefined();
    });
  });

  describe('update', () => {
    it('should update skill to new version', async () => {
      await installer.install({
        skillId: 'test-skill-11',
        version: '1.0.0',
      });

      const result = await installer.update('test-skill-11', '2.0.0');
      expect(result.success).toBe(true);
      expect(result.version).toBe('2.0.0');
    });

    it('should fail for non-existent skill', async () => {
      const result = await installer.update('nonexistent', '2.0.0');
      expect(result.success).toBe(false);
    });

    it('should remove old version directory', async () => {
      await installer.install({
        skillId: 'test-skill-12',
        version: '1.0.0',
      });

      await installer.update('test-skill-12', '2.0.0');

      const oldDir = path.join(testInstallDir, 'test-skill-12', '1.0.0');
      expect(fs.existsSync(oldDir)).toBe(false);
    });

    it('should create new version directory', async () => {
      await installer.install({
        skillId: 'test-skill-13',
        version: '1.0.0',
      });

      await installer.update('test-skill-13', '2.0.0');

      const newDir = path.join(testInstallDir, 'test-skill-13', '2.0.0');
      expect(fs.existsSync(newDir)).toBe(true);
    });
  });

  describe('getInstalledSkills', () => {
    it('should return empty array initially', () => {
      const skills = installer.getInstalledSkills();
      expect(skills).toEqual([]);
    });

    it('should return installed skills', async () => {
      await installer.install({
        skillId: 'test-skill-14',
        version: '1.0.0',
      });

      await installer.install({
        skillId: 'test-skill-15',
        version: '1.0.0',
      });

      const skills = installer.getInstalledSkills();
      expect(skills.length).toBe(2);
      expect(skills.map(s => s.id)).toContain('test-skill-14');
      expect(skills.map(s => s.id)).toContain('test-skill-15');
    });

    it('should return skill with correct properties', async () => {
      await installer.install({
        skillId: 'test-skill-16',
        version: '1.0.0',
      });

      const skills = installer.getInstalledSkills();
      const skill = skills[0];

      expect(skill).toHaveProperty('id');
      expect(skill).toHaveProperty('name');
      expect(skill).toHaveProperty('version');
      expect(skill).toHaveProperty('installPath');
      expect(skill).toHaveProperty('installedAt');
      expect(skill).toHaveProperty('enabled');
    });
  });

  describe('getSkill', () => {
    it('should return skill by id', async () => {
      await installer.install({
        skillId: 'test-skill-17',
        version: '1.0.0',
      });

      const skill = installer.getSkill('test-skill-17');
      expect(skill).toBeDefined();
      expect(skill?.id).toBe('test-skill-17');
    });

    it('should return undefined for non-existent skill', () => {
      const skill = installer.getSkill('nonexistent');
      expect(skill).toBeUndefined();
    });
  });

  describe('enableSkill', () => {
    it('should enable a skill', async () => {
      await installer.install({
        skillId: 'test-skill-18',
        version: '1.0.0',
      });

      installer.disableSkill('test-skill-18');
      const result = installer.enableSkill('test-skill-18');

      expect(result).toBe(true);
      const skill = installer.getSkill('test-skill-18');
      expect(skill?.enabled).toBe(true);
    });

    it('should return false for non-existent skill', () => {
      const result = installer.enableSkill('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('disableSkill', () => {
    it('should disable a skill', async () => {
      await installer.install({
        skillId: 'test-skill-19',
        version: '1.0.0',
      });

      const result = installer.disableSkill('test-skill-19');

      expect(result).toBe(true);
      const skill = installer.getSkill('test-skill-19');
      expect(skill?.enabled).toBe(false);
    });

    it('should return false for non-existent skill', () => {
      const result = installer.disableSkill('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('getInstallHistory', () => {
    it('should return empty array initially', () => {
      const history = installer.getInstallHistory();
      expect(history).toEqual([]);
    });

    it('should record installation history', async () => {
      await installer.install({
        skillId: 'test-skill-20',
        version: '1.0.0',
      });

      await installer.install({
        skillId: 'test-skill-21',
        version: '1.0.0',
      });

      const history = installer.getInstallHistory();
      expect(history.length).toBe(2);
    });

    it('should not include failed installations', async () => {
      await installer.install({
        skillId: 'test-skill-22',
        version: '1.0.0',
      });

      // 尝试重复安装（会失败）
      await installer.install({
        skillId: 'test-skill-22',
        version: '1.0.0',
      });

      const history = installer.getInstallHistory();
      expect(history.length).toBe(1);
    });
  });

  describe('clearInstallHistory', () => {
    it('should clear installation history', async () => {
      await installer.install({
        skillId: 'test-skill-23',
        version: '1.0.0',
      });

      installer.clearInstallHistory();
      const history = installer.getInstallHistory();
      expect(history).toEqual([]);
    });
  });

  describe('getStats', () => {
    it('should return statistics', async () => {
      await installer.install({
        skillId: 'test-skill-24',
        version: '1.0.0',
      });

      await installer.install({
        skillId: 'test-skill-25',
        version: '1.0.0',
      });

      const stats = installer.getStats();
      expect(stats).toHaveProperty('totalInstalled');
      expect(stats).toHaveProperty('enabledSkills');
      expect(stats).toHaveProperty('disabledSkills');
      expect(stats).toHaveProperty('totalInstallations');
    });

    it('should calculate correct statistics', async () => {
      await installer.install({
        skillId: 'test-skill-26',
        version: '1.0.0',
      });

      await installer.install({
        skillId: 'test-skill-27',
        version: '1.0.0',
      });

      installer.disableSkill('test-skill-27');

      const stats = installer.getStats();
      expect(stats.totalInstalled).toBe(2);
      expect(stats.enabledSkills).toBe(1);
      expect(stats.disabledSkills).toBe(1);
      expect(stats.totalInstallations).toBe(2);
    });
  });

  describe('persistence', () => {
    it('should persist installed skills to manifest', async () => {
      await installer.install({
        skillId: 'test-skill-28',
        version: '1.0.0',
      });

      const manifestPath = path.join(testInstallDir, 'manifest.json');
      expect(fs.existsSync(manifestPath)).toBe(true);

      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      expect(manifest.skills.length).toBeGreaterThan(0);
      expect(manifest.skills[0].id).toBe('test-skill-28');
    });

    it('should load installed skills from manifest', async () => {
      const installer1 = new SkillInstaller(testInstallDir);
      await installer1.install({
        skillId: 'test-skill-29',
        version: '1.0.0',
      });

      // 创建新的安装器实例，应该加载之前的安装
      const installer2 = new SkillInstaller(testInstallDir);
      const skills = installer2.getInstalledSkills();
      expect(skills.find(s => s.id === 'test-skill-29')).toBeDefined();
    });
  });
});
