/**
 * 项目扫描器
 *
 * 启动时自动扫描项目目录树，生成项目结构摘要。
 * 支持 .gitignore 忽略规则，识别项目类型和关键文件。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** 项目信息 */
export interface ProjectInfo {
  /** 项目根目录 */
  rootDir: string;
  /** 项目名称（来自 package.json 等） */
  name: string;
  /** 项目类型推断 */
  type: string;
  /** 主要语言 */
  languages: string[];
  /** 关键文件列表 */
  keyFiles: string[];
  /** 目录树摘要（文本） */
  treeSummary: string;
  /** 文件总数 */
  fileCount: number;
  /** 目录总数 */
  dirCount: number;
}

/** 默认忽略模式（始终忽略） */
const DEFAULT_IGNORES = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.output',
  'coverage',
  '.cache',
  '.turbo',
  '__pycache__',
  '.venv',
  'venv',
  'env',
  '.env.local',
  '.DS_Store',
  'Thumbs.db',
  '.idea',
  '.vscode',
]);

/** 关键文件标识 — 用于识别项目类型 */
const KEY_FILE_PATTERNS: Record<string, string[]> = {
  'Node.js': ['package.json'],
  TypeScript: ['tsconfig.json'],
  Python: ['pyproject.toml', 'setup.py', 'requirements.txt', 'Pipfile'],
  Rust: ['Cargo.toml'],
  Go: ['go.mod'],
  Java: ['pom.xml', 'build.gradle'],
  Ruby: ['Gemfile'],
  PHP: ['composer.json'],
  '.NET': ['*.csproj', '*.sln'],
  Docker: ['Dockerfile', 'docker-compose.yml', 'docker-compose.yaml'],
};

/** 语言后缀映射 */
const EXTENSION_LANG_MAP: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.py': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.c': 'C',
  '.swift': 'Swift',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
};

/**
 * 解析 .gitignore 文件，返回忽略模式列表
 */
export async function parseGitignore(rootDir: string): Promise<string[]> {
  const gitignorePath = path.join(rootDir, '.gitignore');
  try {
    const content = await fs.readFile(gitignorePath, 'utf-8');
    return content
      .split('\n')
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#'));
  } catch {
    return [];
  }
}

/**
 * 检查文件名是否匹配 gitignore 模式
 * 简化实现：支持基本的目录名匹配和通配符
 */
export function matchesIgnorePattern(relativePath: string, patterns: string[]): boolean {
  const parts = relativePath.split(path.sep);

  for (const pattern of patterns) {
    const cleanPattern = pattern.replace(/\/$/, ''); // 去掉尾部斜杠

    // 精确匹配目录名或文件名
    if (parts.includes(cleanPattern)) {
      return true;
    }

    // 简单通配符匹配
    if (cleanPattern.includes('*')) {
      const regex = new RegExp(
        '^' + cleanPattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$',
      );
      const fileName = parts[parts.length - 1];
      if (regex.test(fileName)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * 扫描项目目录
 */
export async function scanProject(
  rootDir: string,
  options: { maxDepth?: number; maxFiles?: number } = {},
): Promise<ProjectInfo> {
  const maxDepth = options.maxDepth ?? 4;
  const maxFiles = options.maxFiles ?? 500;

  // 解析 .gitignore
  const gitignorePatterns = await parseGitignore(rootDir);
  // gitignorePatterns 用于 matchesIgnorePattern, DEFAULT_IGNORES 用于 has() 检查

  const keyFiles: string[] = [];
  const langCounts = new Map<string, number>();
  let fileCount = 0;
  let dirCount = 0;
  const treeLines: string[] = [];

  /**
   * 递归扫描
   */
  async function walk(dir: string, depth: number, prefix: string): Promise<void> {
    if (depth > maxDepth || fileCount > maxFiles) return;

    let entries: { name: string; isDir: boolean }[];
    try {
      const dirEntries = await fs.readdir(dir, { withFileTypes: true });
      entries = dirEntries
        .map(e => ({ name: e.name, isDir: e.isDirectory() }))
        .filter(e => !DEFAULT_IGNORES.has(e.name))
        .filter(e => !matchesIgnorePattern(e.name, gitignorePatterns))
        .sort((a, b) => {
          // 目录在前
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
    } catch {
      return;
    }

    for (let i = 0; i < entries.length; i++) {
      if (fileCount > maxFiles) break;

      const entry = entries[i];
      const isLast = i === entries.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const childPrefix = prefix + (isLast ? '    ' : '│   ');
      const relativePath = path.relative(rootDir, path.join(dir, entry.name));

      if (entry.isDir) {
        dirCount++;
        treeLines.push(`${prefix}${connector}${entry.name}/`);
        await walk(path.join(dir, entry.name), depth + 1, childPrefix);
      } else {
        fileCount++;
        treeLines.push(`${prefix}${connector}${entry.name}`);

        // 检测语言
        const ext = path.extname(entry.name).toLowerCase();
        const lang = EXTENSION_LANG_MAP[ext];
        if (lang) {
          langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);
        }

        // 检测关键文件
        for (const [, files] of Object.entries(KEY_FILE_PATTERNS)) {
          for (const filePattern of files) {
            if (filePattern.includes('*')) {
              const regex = new RegExp(
                '^' + filePattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$',
              );
              if (regex.test(entry.name)) {
                keyFiles.push(relativePath);
              }
            } else if (entry.name === filePattern) {
              keyFiles.push(relativePath);
            }
          }
        }
      }
    }
  }

  await walk(rootDir, 0, '');

  // 推断项目名称
  let projectName = path.basename(rootDir);
  try {
    const pkgPath = path.join(rootDir, 'package.json');
    const pkgContent = await fs.readFile(pkgPath, 'utf-8');
    const pkg = JSON.parse(pkgContent);
    if (pkg.name) projectName = pkg.name;
  } catch {
    // 忽略
  }

  // 推断项目类型
  const projectTypes: string[] = [];
  for (const [type, files] of Object.entries(KEY_FILE_PATTERNS)) {
    for (const filePattern of files) {
      const cleanPattern = filePattern.replace(/\*/g, '');
      if (keyFiles.some(f => f.endsWith(cleanPattern) || f === filePattern)) {
        projectTypes.push(type);
        break;
      }
    }
  }

  // 语言按文件数排序
  const languages = [...langCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([lang]) => lang);

  return {
    rootDir,
    name: projectName,
    type: projectTypes.join(' + ') || 'Unknown',
    languages,
    keyFiles,
    treeSummary: treeLines.join('\n'),
    fileCount,
    dirCount,
  };
}

/**
 * 将项目信息格式化为 System Prompt 的补充段
 */
export function formatProjectContext(info: ProjectInfo): string {
  const lines: string[] = [
    '## 当前项目信息',
    '',
    `- **项目名**: ${info.name}`,
    `- **项目类型**: ${info.type}`,
    `- **主要语言**: ${info.languages.slice(0, 5).join(', ') || '未检测到'}`,
    `- **文件数**: ${info.fileCount} 个文件, ${info.dirCount} 个目录`,
  ];

  if (info.keyFiles.length > 0) {
    lines.push(`- **关键文件**: ${info.keyFiles.slice(0, 10).join(', ')}`);
  }

  // 仅在文件树不超过一定行数时包含
  if (info.treeSummary) {
    const treeLines = info.treeSummary.split('\n');
    if (treeLines.length <= 80) {
      lines.push('');
      lines.push('### 项目结构');
      lines.push('```');
      lines.push(info.treeSummary);
      lines.push('```');
    } else {
      // 太大了，只显示前 40 行
      lines.push('');
      lines.push('### 项目结构 (部分)');
      lines.push('```');
      lines.push(treeLines.slice(0, 40).join('\n'));
      lines.push(`... (共 ${treeLines.length} 项)`)
      lines.push('```');
    }
  }

  return lines.join('\n');
}
