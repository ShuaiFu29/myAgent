import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EditTracker } from '../../../src/core/edit-tracker.js';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

describe('EditTracker', () => {
  let tracker: EditTracker;
  let tempDir: string;

  beforeEach(async () => {
    tracker = new EditTracker();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edit-tracker-'));
  });

  afterEach(async () => {
    // 清理临时目录
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // 忽略清理错误
    }
  });

  describe('recordEdit', () => {
    it('应记录编辑操作', () => {
      const edit = {
        timestamp: Date.now(),
        filePath: '/path/to/file.ts',
        previousContent: 'old content',
        newContent: 'new content',
        operation: 'write' as const,
      };

      tracker.recordEdit(edit);

      expect(tracker.count).toBe(1);
      expect(tracker.getLastEdit()).toEqual(edit);
    });

    it('应支持多次编辑记录', () => {
      const edit1 = {
        timestamp: Date.now(),
        filePath: '/path/to/file1.ts',
        previousContent: 'old1',
        newContent: 'new1',
        operation: 'write' as const,
      };

      const edit2 = {
        timestamp: Date.now() + 1000,
        filePath: '/path/to/file2.ts',
        previousContent: 'old2',
        newContent: 'new2',
        operation: 'diff' as const,
      };

      tracker.recordEdit(edit1);
      tracker.recordEdit(edit2);

      expect(tracker.count).toBe(2);
      expect(tracker.getLastEdit()).toEqual(edit2);
    });
  });

  describe('getRecentEdits', () => {
    it('应返回最近的 N 次编辑', () => {
      for (let i = 0; i < 5; i++) {
        tracker.recordEdit({
          timestamp: Date.now() + i * 1000,
          filePath: `/path/to/file${i}.ts`,
          previousContent: `old${i}`,
          newContent: `new${i}`,
          operation: 'write',
        });
      }

      const recent = tracker.getRecentEdits(3);
      expect(recent.length).toBe(3);
      expect(recent[0].filePath).toBe('/path/to/file2.ts');
      expect(recent[2].filePath).toBe('/path/to/file4.ts');
    });

    it('请求数量超过总数时应返回全部', () => {
      for (let i = 0; i < 3; i++) {
        tracker.recordEdit({
          timestamp: Date.now() + i * 1000,
          filePath: `/path/to/file${i}.ts`,
          previousContent: `old${i}`,
          newContent: `new${i}`,
          operation: 'write',
        });
      }

      const recent = tracker.getRecentEdits(10);
      expect(recent.length).toBe(3);
    });
  });

  describe('undoLast', () => {
    it('应撤销覆写操作', async () => {
      const filePath = path.join(tempDir, 'test.txt');
      const originalContent = 'original content';
      const newContent = 'new content';

      // 创建原始文件
      await fs.writeFile(filePath, originalContent, 'utf-8');

      // 记录编辑
      tracker.recordEdit({
        timestamp: Date.now(),
        filePath,
        previousContent: originalContent,
        newContent,
        operation: 'write',
      });

      // 模拟编辑后的文件
      await fs.writeFile(filePath, newContent, 'utf-8');

      // 撤销
      const undone = await tracker.undoLast();

      expect(undone).not.toBeNull();
      expect(undone!.filePath).toBe(filePath);

      // 验证文件已恢复
      const content = await fs.readFile(filePath, 'utf-8');
      expect(content).toBe(originalContent);
    });

    it('应撤销新建文件', async () => {
      const filePath = path.join(tempDir, 'new-file.txt');
      const newContent = 'new file content';

      // 创建文件
      await fs.writeFile(filePath, newContent, 'utf-8');

      // 记录编辑（previousContent 为 null 表示新建）
      tracker.recordEdit({
        timestamp: Date.now(),
        filePath,
        previousContent: null,
        newContent,
        operation: 'write',
      });

      // 撤销
      const undone = await tracker.undoLast();

      expect(undone).not.toBeNull();
      expect(undone!.previousContent).toBeNull();

      // 验证文件已删除
      try {
        await fs.access(filePath);
        expect.fail('文件应该被删除');
      } catch {
        // 预期文件不存在
      }
    });

    it('无编辑时应返回 null', async () => {
      const undone = await tracker.undoLast();
      expect(undone).toBeNull();
    });

    it('应支持多次撤销', async () => {
      const file1 = path.join(tempDir, 'file1.txt');
      const file2 = path.join(tempDir, 'file2.txt');

      // 创建两个文件
      await fs.writeFile(file1, 'content1', 'utf-8');
      await fs.writeFile(file2, 'content2', 'utf-8');

      // 记录两次编辑
      tracker.recordEdit({
        timestamp: Date.now(),
        filePath: file1,
        previousContent: 'old1',
        newContent: 'new1',
        operation: 'write',
      });

      tracker.recordEdit({
        timestamp: Date.now() + 1000,
        filePath: file2,
        previousContent: 'old2',
        newContent: 'new2',
        operation: 'write',
      });

      // 第一次撤销
      const undo1 = await tracker.undoLast();
      expect(undo1!.filePath).toBe(file2);
      expect(tracker.count).toBe(1);

      // 第二次撤销
      const undo2 = await tracker.undoLast();
      expect(undo2!.filePath).toBe(file1);
      expect(tracker.count).toBe(0);
    });
  });

  describe('undoFile', () => {
    it('应撤销指定文件的最近编辑', async () => {
      const filePath = path.join(tempDir, 'test.txt');
      const originalContent = 'original';

      await fs.writeFile(filePath, originalContent, 'utf-8');

      // 记录多次编辑
      tracker.recordEdit({
        timestamp: Date.now(),
        filePath,
        previousContent: originalContent,
        newContent: 'edit1',
        operation: 'write',
      });

      tracker.recordEdit({
        timestamp: Date.now() + 1000,
        filePath: '/other/file.ts',
        previousContent: 'old',
        newContent: 'new',
        operation: 'write',
      });

      tracker.recordEdit({
        timestamp: Date.now() + 2000,
        filePath,
        previousContent: 'edit1',
        newContent: 'edit2',
        operation: 'diff',
      });

      // 撤销指定文件的最近编辑
      const undone = await tracker.undoFile(filePath);

      expect(undone).not.toBeNull();
      expect(undone!.newContent).toBe('edit2');
      expect(tracker.count).toBe(2);
    });

    it('文件无编辑时应返回 null', async () => {
      const undone = await tracker.undoFile('/nonexistent/file.ts');
      expect(undone).toBeNull();
    });
  });

  describe('clear', () => {
    it('应清空所有编辑记录', () => {
      for (let i = 0; i < 3; i++) {
        tracker.recordEdit({
          timestamp: Date.now() + i * 1000,
          filePath: `/path/to/file${i}.ts`,
          previousContent: `old${i}`,
          newContent: `new${i}`,
          operation: 'write',
        });
      }

      expect(tracker.count).toBe(3);

      tracker.clear();

      expect(tracker.count).toBe(0);
      expect(tracker.getLastEdit()).toBeNull();
    });
  });

  describe('count', () => {
    it('应正确返回编辑数量', () => {
      expect(tracker.count).toBe(0);

      tracker.recordEdit({
        timestamp: Date.now(),
        filePath: '/path/to/file.ts',
        previousContent: 'old',
        newContent: 'new',
        operation: 'write',
      });

      expect(tracker.count).toBe(1);

      tracker.recordEdit({
        timestamp: Date.now() + 1000,
        filePath: '/path/to/file2.ts',
        previousContent: 'old2',
        newContent: 'new2',
        operation: 'write',
      });

      expect(tracker.count).toBe(2);
    });
  });

  describe('getFileEdits', () => {
    it('应返回指定文件的所有编辑', () => {
      const file1 = '/path/to/file1.ts';
      const file2 = '/path/to/file2.ts';

      tracker.recordEdit({
        timestamp: Date.now(),
        filePath: file1,
        previousContent: 'old1',
        newContent: 'new1',
        operation: 'write',
      });

      tracker.recordEdit({
        timestamp: Date.now() + 1000,
        filePath: file2,
        previousContent: 'old2',
        newContent: 'new2',
        operation: 'write',
      });

      tracker.recordEdit({
        timestamp: Date.now() + 2000,
        filePath: file1,
        previousContent: 'new1',
        newContent: 'new1-v2',
        operation: 'diff',
      });

      const file1Edits = tracker.getFileEdits(file1);
      expect(file1Edits.length).toBe(2);
      expect(file1Edits[0].newContent).toBe('new1');
      expect(file1Edits[1].newContent).toBe('new1-v2');
    });
  });

  describe('formatEdit', () => {
    it('应格式化覆写操作', () => {
      const edit = {
        timestamp: Date.now(),
        filePath: path.join(process.cwd(), 'src/utils/helper.ts'),
        previousContent: 'old content',
        newContent: 'new content',
        operation: 'write' as const,
      };

      const formatted = tracker.formatEdit(edit);
      expect(formatted).toContain('src/utils/helper.ts');
      expect(formatted).toContain('write_file');
      expect(formatted).toContain('恢复原内容');
    });

    it('应格式化新建文件操作', () => {
      const edit = {
        timestamp: Date.now(),
        filePath: path.join(process.cwd(), 'src/new-file.ts'),
        previousContent: null,
        newContent: 'new file content',
        operation: 'write' as const,
      };

      const formatted = tracker.formatEdit(edit);
      expect(formatted).toContain('src/new-file.ts');
      expect(formatted).toContain('write_file');
      expect(formatted).toContain('已删除');
    });

    it('应格式化 diff 操作', () => {
      const edit = {
        timestamp: Date.now(),
        filePath: path.join(process.cwd(), 'src/utils/helper.ts'),
        previousContent: 'old content',
        newContent: 'new content',
        operation: 'diff' as const,
      };

      const formatted = tracker.formatEdit(edit);
      expect(formatted).toContain('apply_diff');
    });
  });
});
