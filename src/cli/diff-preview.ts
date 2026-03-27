/**
 * Diff 预览模块
 *
 * 在 write_file / apply_diff 工具执行前，展示彩色 unified diff 预览。
 * 帮助用户直观看到即将发生的文件变更。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import chalk from 'chalk';
import { parseDiffBlocks, applyDiffBlock } from '../tools/apply-diff.js';

/**
 * 生成两段文本之间的 unified diff（简化版本，不依赖外部库）
 *
 * 输出格式类似 git diff，包含行号和 +/- 前缀。
 */
export function generateUnifiedDiff(
  oldContent: string,
  newContent: string,
  filePath: string,
): string[] {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');

  // 使用 Myers diff 算法的简化版（LCS-based）
  const diffLines = computeLineDiff(oldLines, newLines);

  if (diffLines.length === 0) {
    return [chalk.dim('  (无变更)')];
  }

  // 按 hunk 分组输出
  const hunks = groupIntoHunks(diffLines, 3);

  if (hunks.length === 0) {
    return [chalk.dim('  (无变更)')];
  }

  const result: string[] = [];
  result.push(chalk.dim(`  --- a/${filePath}`));
  result.push(chalk.dim(`  +++ b/${filePath}`));

  for (const hunk of hunks) {
    result.push(chalk.cyan(`  @@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`));
    for (const line of hunk.lines) {
      if (line.type === 'context') {
        result.push(chalk.dim(`   ${line.content}`));
      } else if (line.type === 'remove') {
        result.push(chalk.red(`  -${line.content}`));
      } else if (line.type === 'add') {
        result.push(chalk.green(`  +${line.content}`));
      }
    }
  }

  return result;
}

/** Diff 行类型 */
interface DiffLine {
  type: 'context' | 'add' | 'remove';
  content: string;
  oldLineNo?: number;
  newLineNo?: number;
}

/** Hunk（一组连续的变更） */
interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

/**
 * 基于 LCS 的简化行级 diff
 *
 * 返回带有 context/add/remove 标记的行列表
 */
function computeLineDiff(oldLines: string[], newLines: string[]): DiffLine[] {
  const m = oldLines.length;
  const n = newLines.length;

  // 对于过大的文件，使用简化的首尾匹配策略
  if (m + n > 10000) {
    return simpleDiff(oldLines, newLines);
  }

  // LCS 动态规划
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // 回溯生成 diff
  const result: DiffLine[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      result.unshift({
        type: 'context',
        content: oldLines[i - 1],
        oldLineNo: i,
        newLineNo: j,
      });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.unshift({
        type: 'add',
        content: newLines[j - 1],
        newLineNo: j,
      });
      j--;
    } else {
      result.unshift({
        type: 'remove',
        content: oldLines[i - 1],
        oldLineNo: i,
      });
      i--;
    }
  }

  return result;
}

/** 大文件简化 diff：只对比首尾匹配 */
function simpleDiff(oldLines: string[], newLines: string[]): DiffLine[] {
  const result: DiffLine[] = [];

  // 找前缀共同部分
  let prefixLen = 0;
  while (
    prefixLen < oldLines.length &&
    prefixLen < newLines.length &&
    oldLines[prefixLen] === newLines[prefixLen]
  ) {
    prefixLen++;
  }

  // 找后缀共同部分
  let suffixLen = 0;
  while (
    suffixLen < oldLines.length - prefixLen &&
    suffixLen < newLines.length - prefixLen &&
    oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  // 前缀 context
  const contextLimit = 3;
  const prefixStart = Math.max(0, prefixLen - contextLimit);
  for (let i = prefixStart; i < prefixLen; i++) {
    result.push({ type: 'context', content: oldLines[i], oldLineNo: i + 1, newLineNo: i + 1 });
  }

  // 中间变更部分
  const oldEnd = oldLines.length - suffixLen;
  const newEnd = newLines.length - suffixLen;

  for (let i = prefixLen; i < oldEnd; i++) {
    result.push({ type: 'remove', content: oldLines[i], oldLineNo: i + 1 });
  }
  for (let i = prefixLen; i < newEnd; i++) {
    result.push({ type: 'add', content: newLines[i], newLineNo: i + 1 });
  }

  // 后缀 context
  const suffixStart = oldLines.length - suffixLen;
  const suffixEnd = Math.min(oldLines.length, suffixStart + contextLimit);
  for (let i = suffixStart; i < suffixEnd; i++) {
    const newI = newLines.length - oldLines.length + i;
    result.push({ type: 'context', content: oldLines[i], oldLineNo: i + 1, newLineNo: newI + 1 });
  }

  return result;
}

/**
 * 将 DiffLine 列表按上下文行分组为 Hunk
 *
 * @param contextLines - 每个 hunk 前后保留的上下文行数
 */
function groupIntoHunks(lines: DiffLine[], contextLines: number): Hunk[] {
  if (lines.length === 0) return [];

  // 找到所有变更行的索引
  const changeIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== 'context') {
      changeIndices.push(i);
    }
  }

  if (changeIndices.length === 0) return [];

  // 将相邻变更合并为 hunk
  const hunkRanges: Array<{ start: number; end: number }> = [];
  let currentRange = {
    start: Math.max(0, changeIndices[0] - contextLines),
    end: Math.min(lines.length - 1, changeIndices[0] + contextLines),
  };

  for (let i = 1; i < changeIndices.length; i++) {
    const newStart = Math.max(0, changeIndices[i] - contextLines);
    const newEnd = Math.min(lines.length - 1, changeIndices[i] + contextLines);

    if (newStart <= currentRange.end + 1) {
      // 与前一个 hunk 重叠或相邻，合并
      currentRange.end = newEnd;
    } else {
      hunkRanges.push(currentRange);
      currentRange = { start: newStart, end: newEnd };
    }
  }
  hunkRanges.push(currentRange);

  // 生成 Hunk 对象
  const hunks: Hunk[] = [];
  for (const range of hunkRanges) {
    const hunkLines = lines.slice(range.start, range.end + 1);

    let oldStart = 1;
    let newStart = 1;
    let oldCount = 0;
    let newCount = 0;

    // 计算起始行号
    for (let i = 0; i < range.start; i++) {
      if (lines[i].type !== 'add') oldStart++;
      if (lines[i].type !== 'remove') newStart++;
    }

    for (const line of hunkLines) {
      if (line.type !== 'add') oldCount++;
      if (line.type !== 'remove') newCount++;
    }

    hunks.push({ oldStart, oldCount, newStart, newCount, lines: hunkLines });
  }

  return hunks;
}

/**
 * 限制 diff 输出行数（太长时截断）
 */
export function truncateDiffLines(lines: string[], maxLines: number = 30): string[] {
  if (lines.length <= maxLines) return lines;

  const result = lines.slice(0, maxLines);
  result.push(chalk.dim(`  ... (还有 ${lines.length - maxLines} 行差异)`));
  return result;
}

/**
 * 为 write_file 工具生成 diff 预览
 *
 * 读取当前文件内容，与新内容对比，生成彩色 diff
 */
export async function generateWriteFileDiffPreview(
  workingDir: string,
  filePath: string,
  newContent: string,
): Promise<string | null> {
  const fullPath = path.resolve(workingDir, filePath);

  try {
    const oldContent = await fs.readFile(fullPath, 'utf-8');
    if (oldContent === newContent) return null; // 无变更

    const diffLines = generateUnifiedDiff(oldContent, newContent, filePath);
    const truncated = truncateDiffLines(diffLines);
    return truncated.join('\n');
  } catch {
    // 文件不存在 → 新建文件预览
    const lineCount = newContent.split('\n').length;
    const previewLines = newContent.split('\n').slice(0, 10);
    const result: string[] = [
      chalk.dim(`  --- /dev/null`),
      chalk.dim(`  +++ b/${filePath}`),
      chalk.cyan(`  @@ -0,0 +1,${lineCount} @@`),
    ];
    for (const line of previewLines) {
      result.push(chalk.green(`  +${line}`));
    }
    if (lineCount > 10) {
      result.push(chalk.dim(`  ... (新文件共 ${lineCount} 行)`));
    }
    return result.join('\n');
  }
}

/**
 * 为 apply_diff 工具生成 diff 预览
 *
 * 解析 diff 块，模拟应用到当前文件内容，展示实际变更
 */
export async function generateApplyDiffPreview(
  workingDir: string,
  filePath: string,
  diffStr: string,
): Promise<string | null> {
  const fullPath = path.resolve(workingDir, filePath);

  try {
    const oldContent = await fs.readFile(fullPath, 'utf-8');
    const blocks = parseDiffBlocks(diffStr);

    if (blocks.length === 0) return null;

    // 模拟应用所有 diff 块
    let currentContent = oldContent;
    for (const block of blocks) {
      const { result, matched } = applyDiffBlock(currentContent, block);
      if (matched) {
        currentContent = result;
      }
    }

    if (currentContent === oldContent) return null; // 无变更

    const diffLines = generateUnifiedDiff(oldContent, currentContent, filePath);
    const truncated = truncateDiffLines(diffLines);
    return truncated.join('\n');
  } catch {
    return null; // 文件不存在或其他错误
  }
}

/**
 * 尝试为文件修改工具生成 diff 预览
 *
 * 自动检测工具类型（write_file / apply_diff），生成对应的 diff 预览。
 * 返回 null 表示无法生成预览（新文件或无变更）。
 */
export async function generateDiffPreview(
  toolName: string,
  params: Record<string, unknown>,
  workingDir: string,
): Promise<string | null> {
  if (toolName === 'write_file') {
    const filePath = params.path as string | undefined;
    const content = params.content as string | undefined;
    if (!filePath || content === undefined) return null;
    return generateWriteFileDiffPreview(workingDir, filePath, content);
  }

  if (toolName === 'apply_diff') {
    const filePath = params.path as string | undefined;
    const diff = params.diff as string | undefined;
    if (!filePath || !diff) return null;
    return generateApplyDiffPreview(workingDir, filePath, diff);
  }

  return null;
}
