/**
 * apply_diff 工具
 *
 * 对已有文件进行精确的 search/replace 编辑。支持多个 SEARCH/REPLACE 块，
 * 每个块在文件中查找精确匹配的内容并替换。
 *
 * Diff 格式：
 * ```
 * <<<<<<< SEARCH
 * 要查找的精确内容
 * =======
 * 替换后的新内容
 * >>>>>>> REPLACE
 * ```
 *
 * 支持多个连续的 SEARCH/REPLACE 块。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool, ToolExecuteResult, JsonSchema } from '../core/types.js';
import { PermissionLevel } from '../core/types.js';
import type { EditTracker } from '../core/edit-tracker.js';

const parameters: JsonSchema = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: '要编辑的文件路径（相对于工作目录）',
    },
    diff: {
      type: 'string',
      description:
        '包含一个或多个 SEARCH/REPLACE 块的 diff 字符串。格式为：<<<<<<< SEARCH\\n要查找的内容\\n=======\\n替换后的内容\\n>>>>>>> REPLACE',
    },
  },
  required: ['path', 'diff'],
};

/** 解析后的单个 diff 块 */
export interface DiffBlock {
  /** 要搜索的内容 */
  search: string;
  /** 要替换成的内容 */
  replace: string;
}

/**
 * 解析 diff 字符串为 DiffBlock 数组
 *
 * 支持格式：
 * <<<<<<< SEARCH
 * search content
 * =======
 * replace content
 * >>>>>>> REPLACE
 */
export function parseDiffBlocks(diff: string): DiffBlock[] {
  const blocks: DiffBlock[] = [];
  const lines = diff.split('\n');

  let i = 0;
  while (i < lines.length) {
    // 查找 <<<<<<< SEARCH 标记
    if (lines[i].trim() === '<<<<<<< SEARCH') {
      i++;
      // 收集 search 内容直到 =======
      const searchLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== '=======') {
        searchLines.push(lines[i]);
        i++;
      }

      if (i >= lines.length) {
        throw new Error('diff 格式错误: 缺少 ======= 分隔符');
      }

      i++; // 跳过 =======

      // 收集 replace 内容直到 >>>>>>> REPLACE
      const replaceLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== '>>>>>>> REPLACE') {
        replaceLines.push(lines[i]);
        i++;
      }

      if (i >= lines.length) {
        throw new Error('diff 格式错误: 缺少 >>>>>>> REPLACE 结束标记');
      }

      blocks.push({
        search: searchLines.join('\n'),
        replace: replaceLines.join('\n'),
      });

      i++; // 跳过 >>>>>>> REPLACE
    } else {
      i++;
    }
  }

  return blocks;
}

/**
 * 在文件内容中应用一个 diff 块
 *
 * 返回应用后的内容，如果无法匹配则返回 null
 */
export function applyDiffBlock(
  content: string,
  block: DiffBlock,
): { result: string; matched: boolean } {
  // 精确匹配
  const index = content.indexOf(block.search);
  if (index !== -1) {
    const result =
      content.substring(0, index) +
      block.replace +
      content.substring(index + block.search.length);
    return { result, matched: true };
  }

  // 尝试忽略行尾空白匹配
  const normalizedContent = content
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n');
  const normalizedSearch = block.search
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n');

  const normalizedIndex = normalizedContent.indexOf(normalizedSearch);
  if (normalizedIndex !== -1) {
    // 需要找到原始内容中对应的位置
    // 通过计算 normalized 内容中到匹配位置的行数来定位
    const beforeMatch = normalizedContent.substring(0, normalizedIndex);
    const linesBefore = beforeMatch.split('\n').length - 1;

    const originalLines = content.split('\n');
    const searchLineCount = block.search.split('\n').length;

    // 用原始行拼接方式替换
    const beforeLines = originalLines.slice(0, linesBefore);
    const afterLines = originalLines.slice(linesBefore + searchLineCount);

    const resultLines = [...beforeLines, ...block.replace.split('\n'), ...afterLines];
    return { result: resultLines.join('\n'), matched: true };
  }

  return { result: content, matched: false };
}

/**
 * 创建 apply_diff 工具实例
 *
 * @param workingDir - 当前工作目录
 */
export function createApplyDiffTool(workingDir: string, editTracker?: EditTracker): Tool {
  return {
    name: 'apply_diff',
    description:
      '对已有文件进行精确的 search/replace 编辑。使用 <<<<<<< SEARCH / ======= / >>>>>>> REPLACE 格式指定修改。支持一次性应用多个修改块。',
    parameters,
    permissionLevel: PermissionLevel.MODERATE,

    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      const filePath = params.path as string;
      const diff = params.diff as string;

      // 解析完整路径
      const fullPath = path.resolve(workingDir, filePath);

      // 安全检查
      const resolvedWorkingDir = path.resolve(workingDir);
      if (!fullPath.startsWith(resolvedWorkingDir)) {
        return {
          success: false,
          content: `错误: 路径 "${filePath}" 超出了工作目录范围`,
        };
      }

      // 解析 diff 块
      let blocks: DiffBlock[];
      try {
        blocks = parseDiffBlocks(diff);
      } catch (err) {
        return {
          success: false,
          content: `错误: ${(err as Error).message}`,
        };
      }

      if (blocks.length === 0) {
        return {
          success: false,
          content: '错误: 没有找到有效的 SEARCH/REPLACE 块',
        };
      }

      // 读取文件
      let content: string;
      try {
        content = await fs.readFile(fullPath, 'utf-8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return {
            success: false,
            content: `错误: 文件不存在 "${filePath}"`,
          };
        }
        return {
          success: false,
          content: `错误: 读取文件失败 - ${(error as Error).message}`,
        };
      }

      // 逐个应用 diff 块
      const results: { blockIndex: number; matched: boolean; searchPreview: string }[] =
        [];
      let currentContent = content;

      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        const { result, matched } = applyDiffBlock(currentContent, block);
        currentContent = result;

        // 取 search 内容的前 50 个字符作为预览
        const searchPreview =
          block.search.length > 50
            ? block.search.substring(0, 50) + '...'
            : block.search;

        results.push({ blockIndex: i + 1, matched, searchPreview });
      }

      const failedBlocks = results.filter((r) => !r.matched);
      if (failedBlocks.length > 0) {
        const failDetails = failedBlocks
          .map((b) => `  块 #${b.blockIndex}: "${b.searchPreview}"`)
          .join('\n');
        return {
          success: false,
          content: `错误: ${failedBlocks.length}/${blocks.length} 个 SEARCH 块未能匹配:\n${failDetails}\n\n提示: 请确保 SEARCH 内容与文件中的实际内容完全一致（包括空格和缩进）。`,
          metadata: {
            totalBlocks: blocks.length,
            matchedBlocks: blocks.length - failedBlocks.length,
            failedBlocks: failedBlocks.length,
          },
        };
      }

      // 所有块匹配成功，记录编辑并写入文件
      if (editTracker) {
        editTracker.recordEdit({
          timestamp: Date.now(),
          filePath: fullPath,
          previousContent: content,
          newContent: currentContent,
          operation: 'diff',
        });
      }
      await fs.writeFile(fullPath, currentContent, 'utf-8');

      const blockSummary = results
        .map((r) => `  ✅ 块 #${r.blockIndex}: "${r.searchPreview}"`)
        .join('\n');

      return {
        success: true,
        content: `成功应用 ${blocks.length} 个修改块到 "${filePath}":\n${blockSummary}`,
        metadata: {
          path: filePath,
          blocksApplied: blocks.length,
        },
      };
    },
  };
}
