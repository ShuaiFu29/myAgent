import { promises as fs } from 'fs';
import path from 'path';

/**
 * 文件编辑记录
 */
export interface FileEdit {
  /** 编辑时间戳 */
  timestamp: number;
  /** 文件路径（绝对路径） */
  filePath: string;
  /** 编辑前的内容（null 表示文件之前不存在） */
  previousContent: string | null;
  /** 编辑后的内容 */
  newContent: string;
  /** 操作类型 */
  operation: 'write' | 'diff';
}

/**
 * 编辑追踪器
 *
 * 用于记录文件编辑操作，支持撤销最近的编辑。
 */
export class EditTracker {
  private edits: FileEdit[] = [];

  /**
   * 记录一次编辑操作
   */
  recordEdit(edit: FileEdit): void {
    this.edits.push(edit);
  }

  /**
   * 获取最近的 N 次编辑
   */
  getRecentEdits(count: number = 10): FileEdit[] {
    return this.edits.slice(-count);
  }

  /**
   * 获取最近一次编辑
   */
  getLastEdit(): FileEdit | null {
    return this.edits.length > 0 ? this.edits[this.edits.length - 1] : null;
  }

  /**
   * 撤销最近一次编辑
   *
   * - 如果 previousContent 为 null → 删除文件
   * - 否则 → 恢复为 previousContent
   *
   * @returns 撤销的编辑信息，如果无编辑可撤销则返回 null
   */
  async undoLast(): Promise<FileEdit | null> {
    const lastEdit = this.edits.pop();
    if (!lastEdit) {
      return null;
    }

    try {
      if (lastEdit.previousContent === null) {
        // 文件是新创建的，删除它
        await fs.unlink(lastEdit.filePath);
      } else {
        // 恢复为之前的内容
        await fs.writeFile(lastEdit.filePath, lastEdit.previousContent, 'utf-8');
      }
    } catch (error) {
      // 如果撤销失败，重新加入编辑列表
      this.edits.push(lastEdit);
      throw new Error(
        `撤销失败: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    return lastEdit;
  }

  /**
   * 撤销指定文件的最近一次编辑
   */
  async undoFile(filePath: string): Promise<FileEdit | null> {
    // 找到该文件最近的编辑
    let editIndex = -1;
    for (let i = this.edits.length - 1; i >= 0; i--) {
      if (this.edits[i].filePath === filePath) {
        editIndex = i;
        break;
      }
    }

    if (editIndex === -1) {
      return null;
    }

    const edit = this.edits[editIndex];

    try {
      if (edit.previousContent === null) {
        // 文件是新创建的，删除它
        await fs.unlink(filePath);
      } else {
        // 恢复为之前的内容
        await fs.writeFile(filePath, edit.previousContent, 'utf-8');
      }
    } catch (error) {
      throw new Error(
        `撤销失败: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    // 从编辑列表中移除
    this.edits.splice(editIndex, 1);
    return edit;
  }

  /**
   * 清空编辑记录
   */
  clear(): void {
    this.edits = [];
  }

  /**
   * 编辑记录数量
   */
  get count(): number {
    return this.edits.length;
  }

  /**
   * 获取所有编辑记录
   */
  getAllEdits(): FileEdit[] {
    return [...this.edits];
  }

  /**
   * 获取指定文件的所有编辑
   */
  getFileEdits(filePath: string): FileEdit[] {
    return this.edits.filter((edit) => edit.filePath === filePath);
  }

  /**
   * 格式化编辑信息用于显示
   */
  formatEdit(edit: FileEdit): string {
    const relativePath = path.relative(process.cwd(), edit.filePath);
    const operationLabel = edit.operation === 'write' ? 'write_file' : 'apply_diff';

    if (edit.previousContent === null) {
      return `${relativePath} (${operationLabel} → 已删除)`;
    } else {
      return `${relativePath} (${operationLabel} → 恢复原内容)`;
    }
  }
}
