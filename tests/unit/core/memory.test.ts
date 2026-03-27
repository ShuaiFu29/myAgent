import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MemoryManager } from '../../../src/core/memory.js';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

describe('MemoryManager', () => {
  let tempGlobalDir: string;
  let tempProjectDir: string;
  let manager: MemoryManager;

  beforeEach(async () => {
    tempGlobalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'memory-global-'));
    tempProjectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'memory-project-'));

    manager = new MemoryManager({
      globalDir: tempGlobalDir,
      workingDir: tempProjectDir,
    });
  });

  afterEach(async () => {
    try {
      await fs.rm(tempGlobalDir, { recursive: true, force: true });
      await fs.rm(tempProjectDir, { recursive: true, force: true });
    } catch {
      // 忽略清理错误
    }
  });

  describe('loadMemory', () => {
    it('加载项目记忆', async () => {
      await manager.ensureMemoryFiles();

      const projectMemoryPath = manager.getProjectMemoryPath();
      const content = '## 项目约定\n\n使用 TypeScript';
      await fs.writeFile(projectMemoryPath, content, 'utf-8');

      const memory = await manager.loadMemory();

      expect(memory).not.toBeNull();
      expect(memory).toContain('项目记忆');
      expect(memory).toContain('使用 TypeScript');
    });

    it('加载全局记忆', async () => {
      await manager.ensureMemoryFiles();

      const globalMemoryPath = manager.getGlobalMemoryPath();
      const content = '## 全局偏好\n\n喜欢函数式编程';
      await fs.writeFile(globalMemoryPath, content, 'utf-8');

      const memory = await manager.loadMemory();

      expect(memory).not.toBeNull();
      expect(memory).toContain('全局偏好');
      expect(memory).toContain('喜欢函数式编程');
    });

    it('合并双层记忆', async () => {
      await manager.ensureMemoryFiles();

      const globalMemoryPath = manager.getGlobalMemoryPath();
      const projectMemoryPath = manager.getProjectMemoryPath();

      await fs.writeFile(globalMemoryPath, '全局内容', 'utf-8');
      await fs.writeFile(projectMemoryPath, '项目内容', 'utf-8');

      const memory = await manager.loadMemory();

      expect(memory).not.toBeNull();
      expect(memory).toContain('项目内容');
      expect(memory).toContain('全局内容');
      expect(memory).toContain('项目记忆');
      expect(memory).toContain('全局偏好');
    });

    it('记忆文件不存在时返回 null', async () => {
      const memory = await manager.loadMemory();
      expect(memory).toBeNull();
    });

    it('空文件处理', async () => {
      await manager.ensureMemoryFiles();

      const projectMemoryPath = manager.getProjectMemoryPath();
      await fs.writeFile(projectMemoryPath, '', 'utf-8');

      const memory = await manager.loadMemory();

      // 全局记忆存在（模板），所以不为 null
      expect(memory).not.toBeNull();
    });
  });

  describe('getGlobalMemory', () => {
    it('应返回全局记忆内容', async () => {
      await manager.ensureMemoryFiles();

      const globalMemoryPath = manager.getGlobalMemoryPath();
      const content = '全局记忆内容';
      await fs.writeFile(globalMemoryPath, content, 'utf-8');

      const memory = await manager.getGlobalMemory();

      expect(memory).toBe(content);
    });

    it('文件不存在时返回 null', async () => {
      const memory = await manager.getGlobalMemory();
      expect(memory).toBeNull();
    });
  });

  describe('getProjectMemory', () => {
    it('应返回项目记忆内容', async () => {
      await manager.ensureMemoryFiles();

      const projectMemoryPath = manager.getProjectMemoryPath();
      const content = '项目记忆内容';
      await fs.writeFile(projectMemoryPath, content, 'utf-8');

      const memory = await manager.getProjectMemory();

      expect(memory).toBe(content);
    });

    it('文件不存在时返回 null', async () => {
      const memory = await manager.getProjectMemory();
      expect(memory).toBeNull();
    });
  });

  describe('ensureMemoryFiles', () => {
    it('应创建模板文件', async () => {
      await manager.ensureMemoryFiles();

      const globalPath = manager.getGlobalMemoryPath();
      const projectPath = manager.getProjectMemoryPath();

      const globalExists = await fs
        .access(globalPath)
        .then(() => true)
        .catch(() => false);
      const projectExists = await fs
        .access(projectPath)
        .then(() => true)
        .catch(() => false);

      expect(globalExists).toBe(true);
      expect(projectExists).toBe(true);
    });

    it('已存在的文件不应被覆盖', async () => {
      const projectPath = manager.getProjectMemoryPath();
      const projectDir = path.dirname(projectPath);
      await fs.mkdir(projectDir, { recursive: true });

      const originalContent = '原始内容';
      await fs.writeFile(projectPath, originalContent, 'utf-8');

      await manager.ensureMemoryFiles();

      const content = await fs.readFile(projectPath, 'utf-8');
      expect(content).toBe(originalContent);
    });
  });

  describe('appendToProjectMemory', () => {
    it('应追加内容到项目记忆', async () => {
      await manager.ensureMemoryFiles();

      await manager.appendToProjectMemory('新增内容');

      const memory = await manager.getProjectMemory();
      expect(memory).toContain('新增内容');
    });

    it('多次追加应保留所有内容', async () => {
      await manager.ensureMemoryFiles();

      await manager.appendToProjectMemory('内容 1');
      await manager.appendToProjectMemory('内容 2');
      await manager.appendToProjectMemory('内容 3');

      const memory = await manager.getProjectMemory();
      expect(memory).toContain('内容 1');
      expect(memory).toContain('内容 2');
      expect(memory).toContain('内容 3');
    });
  });

  describe('appendToGlobalMemory', () => {
    it('应追加内容到全局记忆', async () => {
      await manager.ensureMemoryFiles();

      await manager.appendToGlobalMemory('全局新增内容');

      const memory = await manager.getGlobalMemory();
      expect(memory).toContain('全局新增内容');
    });

    it('多次追加应保留所有内容', async () => {
      await manager.ensureMemoryFiles();

      await manager.appendToGlobalMemory('全局内容 1');
      await manager.appendToGlobalMemory('全局内容 2');

      const memory = await manager.getGlobalMemory();
      expect(memory).toContain('全局内容 1');
      expect(memory).toContain('全局内容 2');
    });
  });

  describe('getGlobalMemoryPath', () => {
    it('应返回正确的全局记忆路径', () => {
      const path_result = manager.getGlobalMemoryPath();
      expect(path_result).toContain('MEMORY.md');
      expect(path_result).toContain(tempGlobalDir);
    });
  });

  describe('getProjectMemoryPath', () => {
    it('应返回正确的项目记忆路径', () => {
      const path_result = manager.getProjectMemoryPath();
      expect(path_result).toContain('MEMORY.md');
      expect(path_result).toContain('.my-claude-code');
      expect(path_result).toContain(tempProjectDir);
    });
  });
});
