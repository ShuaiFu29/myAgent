/**
 * 文件分析 Skill
 *
 * 分析项目文件结构、依赖关系和代码质量
 */

import { Skill, type SkillMetadata, type SkillExecutionContext, type SkillResult } from '../core/skill.js';
import fs from 'fs';
import path from 'path';

export class FileAnalysisSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'file-analysis',
    name: '文件分析',
    description: '分析项目文件结构、统计代码行数和文件类型分布',
    version: '1.0.0',
    author: 'my-claude-code',
    category: 'project-analysis',
    tags: ['files', 'analysis', 'project', 'statistics'],
    parameters: [
      {
        name: 'projectPath',
        type: 'string',
        description: '项目路径',
        required: true
      },
      {
        name: 'depth',
        type: 'number',
        description: '分析深度（目录层级）',
        required: false,
        default: 3
      },
      {
        name: 'includeNodeModules',
        type: 'boolean',
        description: '是否包含 node_modules',
        required: false,
        default: false
      }
    ]
  };

  async execute(context: SkillExecutionContext): Promise<SkillResult> {
    const startTime = Date.now();
    const { projectPath, depth = 3, includeNodeModules = false } = context.parameters;

    try {
      if (typeof projectPath !== 'string') {
        return {
          success: false,
          output: '项目路径必须是字符串类型'
        };
      }

      if (!fs.existsSync(projectPath)) {
        return {
          success: false,
          output: `项目路径不存在: ${projectPath}`
        };
      }

      // 分析文件结构
      const analysis = this.analyzeDirectory(projectPath, 0, depth as number, includeNodeModules as boolean);

      return {
        success: true,
        output: {
          projectPath,
          projectName: path.basename(projectPath),
          ...analysis,
          summary: `项目包含 ${analysis.totalFiles} 个文件，${analysis.totalDirectories} 个目录，总代码行数约 ${analysis.totalLines}`
        },
        metadata: {
          executionTime: Date.now() - startTime,
          toolsCalled: [],
          skillsCalled: []
        }
      };
    } catch (error) {
      return {
        success: false,
        output: `文件分析失败: ${(error as Error).message}`
      };
    }
  }

  private analyzeDirectory(
    dirPath: string,
    currentDepth: number,
    maxDepth: number,
    includeNodeModules: boolean
  ): Record<string, unknown> {
    const result = {
      totalFiles: 0,
      totalDirectories: 0,
      totalLines: 0,
      filesByExtension: {} as Record<string, number>,
      largestFiles: [] as Array<{ name: string; size: number; lines: number }>,
      directories: [] as string[]
    };

    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        // 跳过 node_modules 和隐藏文件
        if (!includeNodeModules && entry.name === 'node_modules') continue;
        if (entry.name.startsWith('.')) continue;

        const fullPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          result.totalDirectories++;
          result.directories.push(entry.name);

          // 递归分析子目录
          if (currentDepth < maxDepth) {
            const subAnalysis = this.analyzeDirectory(fullPath, currentDepth + 1, maxDepth, includeNodeModules);
            result.totalFiles += subAnalysis.totalFiles as number;
            result.totalDirectories += subAnalysis.totalDirectories as number;
            result.totalLines += subAnalysis.totalLines as number;

            // 合并文件类型统计
            const subExtensions = subAnalysis.filesByExtension as Record<string, number>;
            for (const [ext, count] of Object.entries(subExtensions)) {
              result.filesByExtension[ext] = (result.filesByExtension[ext] || 0) + count;
            }
          }
        } else {
          result.totalFiles++;

          // 统计文件扩展名
          const ext = path.extname(entry.name) || 'no-extension';
          result.filesByExtension[ext] = (result.filesByExtension[ext] || 0) + 1;

          // 统计代码行数（仅文本文件）
          if (this.isTextFile(entry.name)) {
            try {
              const content = fs.readFileSync(fullPath, 'utf-8');
              const lines = content.split('\n').length;
              result.totalLines += lines;

              // 记录大文件
              if (lines > 100) {
                result.largestFiles.push({
                  name: entry.name,
                  size: content.length,
                  lines
                });
              }
            } catch {
              // 忽略读取失败的文件
            }
          }
        }
      }

      // 排序大文件列表
      (result.largestFiles as Array<{ name: string; size: number; lines: number }>).sort((a, b) => b.lines - a.lines);
      result.largestFiles = (result.largestFiles as Array<{ name: string; size: number; lines: number }>).slice(0, 5);
    } catch (error) {
      // 忽略目录读取错误
    }

    return result;
  }

  private isTextFile(filename: string): boolean {
    const textExtensions = [
      '.ts', '.js', '.tsx', '.jsx', '.py', '.java', '.go', '.rs', '.cpp', '.c', '.h',
      '.md', '.txt', '.json', '.yaml', '.yml', '.xml', '.html', '.css', '.scss', '.less',
      '.sql', '.sh', '.bash', '.env', '.gitignore', '.eslintrc', '.prettierrc'
    ];
    const ext = path.extname(filename).toLowerCase();
    return textExtensions.includes(ext) || !ext;
  }
}
