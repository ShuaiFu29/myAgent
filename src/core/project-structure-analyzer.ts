/**
 * 项目结构分析器 - 自动扫描和分析项目结构
 */

import fs from 'fs';
import path from 'path';
import { globbySync } from 'globby';

export interface ProjectStructure {
  name: string;
  type: 'unknown' | 'nodejs' | 'python' | 'java' | 'rust' | 'go' | 'csharp' | 'ruby' | 'php';
  root: string;
  mainLanguage: string;
  frameworks: string[];
  dependencies: string[];
  scripts: Record<string, string>;
  directories: DirectoryInfo[];
  fileStats: {
    total: number;
    byExtension: Record<string, number>;
  };
  gitInfo: {
    isGitRepo: boolean;
    remoteUrl?: string;
    currentBranch?: string;
  };
}

export interface DirectoryInfo {
  name: string;
  path: string;
  fileCount: number;
  subdirectories: string[];
  importance: 'high' | 'medium' | 'low';
}

export class ProjectStructureAnalyzer {
  private projectRoot: string;
  private ignorePatterns: string[] = [
    'node_modules',
    '.git',
    'dist',
    'build',
    'target',
    '__pycache__',
    '.venv',
    'venv',
    '.env',
    '.env.*',
    'coverage',
    '.next',
    'out',
    '.nuxt',
    'vendor',
    '.bundle'
  ];

  constructor(projectRoot: string) {
    this.projectRoot = projectRoot;
  }

  /**
   * 分析项目结构
   */
  analyze(): ProjectStructure {
    const name = path.basename(this.projectRoot);
    const type = this.detectProjectType();
    const mainLanguage = this.detectMainLanguage();
    const frameworks = this.detectFrameworks();
    const dependencies = this.extractDependencies();
    const scripts = this.extractScripts();
    const directories = this.analyzeDirectories();
    const fileStats = this.analyzeFileStats();
    const gitInfo = this.analyzeGitInfo();

    return {
      name,
      type,
      root: this.projectRoot,
      mainLanguage,
      frameworks,
      dependencies,
      scripts,
      directories,
      fileStats,
      gitInfo
    };
  }

  /**
   * 检测项目类型
   */
  private detectProjectType(): ProjectStructure['type'] {
    const files = fs.readdirSync(this.projectRoot);

    // Node.js
    if (files.includes('package.json')) {
      return 'nodejs';
    }

    // Python
    if (files.includes('setup.py') || files.includes('pyproject.toml') || files.includes('requirements.txt')) {
      return 'python';
    }

    // Java
    if (files.includes('pom.xml') || files.includes('build.gradle') || files.includes('build.gradle.kts')) {
      return 'java';
    }

    // Rust
    if (files.includes('Cargo.toml')) {
      return 'rust';
    }

    // Go
    if (files.includes('go.mod')) {
      return 'go';
    }

    // C#
    if (files.some(f => f.endsWith('.csproj') || f.endsWith('.sln'))) {
      return 'csharp';
    }

    // Ruby
    if (files.includes('Gemfile') || files.includes('Rakefile')) {
      return 'ruby';
    }

    // PHP
    if (files.includes('composer.json')) {
      return 'php';
    }

    return 'unknown';
  }

  /**
   * 检测主要编程语言
   */
  private detectMainLanguage(): string {
    const extensionCount: Record<string, number> = {};
    const sourceExtensions = ['.ts', '.js', '.py', '.java', '.rs', '.go', '.cs', '.rb', '.php', '.cpp', '.c', '.h'];

    try {
      const files = globbySync(['**/*'], {
        cwd: this.projectRoot,
        ignore: this.ignorePatterns,
        onlyFiles: true
      });

      for (const file of files) {
        const ext = path.extname(file);
        if (sourceExtensions.includes(ext)) {
          extensionCount[ext] = (extensionCount[ext] || 0) + 1;
        }
      }

      const sorted = Object.entries(extensionCount).sort((a, b) => b[1] - a[1]);
      if (sorted.length > 0) {
        return sorted[0][0];
      }
    } catch (error) {
      // Ignore errors
    }

    return 'unknown';
  }

  /**
   * 检测框架
   */
  private detectFrameworks(): string[] {
    const frameworks: string[] = [];
    const packageJsonPath = path.join(this.projectRoot, 'package.json');

    if (fs.existsSync(packageJsonPath)) {
      try {
        const content = fs.readFileSync(packageJsonPath, 'utf-8');
        const pkg = JSON.parse(content);
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };

        const frameworkMap: Record<string, string> = {
          'react': 'React',
          'vue': 'Vue',
          'angular': 'Angular',
          'next': 'Next.js',
          'nuxt': 'Nuxt',
          'express': 'Express',
          'fastify': 'Fastify',
          'nestjs': 'NestJS',
          'django': 'Django',
          'flask': 'Flask',
          'spring-boot': 'Spring Boot',
          'rails': 'Rails'
        };

        for (const [pkg, name] of Object.entries(frameworkMap)) {
          if (deps[pkg]) {
            frameworks.push(name);
          }
        }
      } catch (error) {
        // Ignore errors
      }
    }

    return frameworks;
  }

  /**
   * 提取依赖
   */
  private extractDependencies(): string[] {
    const dependencies: string[] = [];
    const packageJsonPath = path.join(this.projectRoot, 'package.json');

    if (fs.existsSync(packageJsonPath)) {
      try {
        const content = fs.readFileSync(packageJsonPath, 'utf-8');
        const pkg = JSON.parse(content);
        const deps = pkg.dependencies || {};

        dependencies.push(...Object.keys(deps).slice(0, 10)); // Top 10
      } catch (error) {
        // Ignore errors
      }
    }

    return dependencies;
  }

  /**
   * 提取脚本
   */
  private extractScripts(): Record<string, string> {
    const scripts: Record<string, string> = {};
    const packageJsonPath = path.join(this.projectRoot, 'package.json');

    if (fs.existsSync(packageJsonPath)) {
      try {
        const content = fs.readFileSync(packageJsonPath, 'utf-8');
        const pkg = JSON.parse(content);
        return pkg.scripts || {};
      } catch (error) {
        // Ignore errors
      }
    }

    return scripts;
  }

  /**
   * 分析目录结构
   */
  private analyzeDirectories(): DirectoryInfo[] {
    const directories: DirectoryInfo[] = [];
    const importantDirs = ['src', 'lib', 'app', 'components', 'pages', 'utils', 'services', 'models', 'tests', 'test', 'spec', 'docs'];

    try {
      const entries = fs.readdirSync(this.projectRoot, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isDirectory() && !this.ignorePatterns.includes(entry.name)) {
          const dirPath = path.join(this.projectRoot, entry.name);
          const files = this.countFilesInDirectory(dirPath);
          const subdirs = this.getSubdirectories(dirPath);
          const importance = importantDirs.includes(entry.name) ? 'high' : 'medium';

          directories.push({
            name: entry.name,
            path: entry.name,
            fileCount: files,
            subdirectories: subdirs,
            importance
          });
        }
      }

      // 按重要性和文件数排序
      directories.sort((a, b) => {
        if (a.importance !== b.importance) {
          return a.importance === 'high' ? -1 : 1;
        }
        return b.fileCount - a.fileCount;
      });
    } catch (error) {
      // Ignore errors
    }

    return directories;
  }

  /**
   * 统计目录中的文件数
   */
  private countFilesInDirectory(dirPath: string): number {
    try {
      const files = globbySync(['**/*'], {
        cwd: dirPath,
        ignore: this.ignorePatterns,
        onlyFiles: true
      });
      return files.length;
    } catch (error) {
      return 0;
    }
  }

  /**
   * 获取子目录列表
   */
  private getSubdirectories(dirPath: string): string[] {
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      return entries
        .filter(e => e.isDirectory() && !this.ignorePatterns.includes(e.name))
        .map(e => e.name)
        .slice(0, 5); // 最多 5 个
    } catch (error) {
      return [];
    }
  }

  /**
   * 分析文件统计
   */
  private analyzeFileStats(): ProjectStructure['fileStats'] {
    const byExtension: Record<string, number> = {};
    let total = 0;

    try {
      const files = globbySync(['**/*'], {
        cwd: this.projectRoot,
        ignore: this.ignorePatterns,
        onlyFiles: true
      });

      total = files.length;

      for (const file of files) {
        const ext = path.extname(file) || 'no-extension';
        byExtension[ext] = (byExtension[ext] || 0) + 1;
      }
    } catch (error) {
      // Ignore errors
    }

    return { total, byExtension };
  }

  /**
   * 分析 Git 信息
   */
  private analyzeGitInfo(): ProjectStructure['gitInfo'] {
    const gitDir = path.join(this.projectRoot, '.git');
    const isGitRepo = fs.existsSync(gitDir);

    const gitInfo: ProjectStructure['gitInfo'] = { isGitRepo };

    if (isGitRepo) {
      try {
        // 尝试读取 Git 配置
        const configPath = path.join(gitDir, 'config');
        if (fs.existsSync(configPath)) {
          const config = fs.readFileSync(configPath, 'utf-8');
          const urlMatch = config.match(/url = (.+)/);
          if (urlMatch) {
            gitInfo.remoteUrl = urlMatch[1];
          }
        }

        // 尝试读取当前分支
        const headPath = path.join(gitDir, 'HEAD');
        if (fs.existsSync(headPath)) {
          const head = fs.readFileSync(headPath, 'utf-8').trim();
          const branchMatch = head.match(/ref: refs\/heads\/(.+)/);
          if (branchMatch) {
            gitInfo.currentBranch = branchMatch[1];
          }
        }
      } catch (error) {
        // Ignore errors
      }
    }

    return gitInfo;
  }

  /**
   * 生成项目摘要
   */
  generateSummary(structure: ProjectStructure): string {
    const lines: string[] = [];

    lines.push(`# 项目结构分析`);
    lines.push(``);
    lines.push(`**项目名称**: ${structure.name}`);
    lines.push(`**项目类型**: ${structure.type}`);
    lines.push(`**主要语言**: ${structure.mainLanguage}`);

    if (structure.frameworks.length > 0) {
      lines.push(`**框架**: ${structure.frameworks.join(', ')}`);
    }

    lines.push(`**总文件数**: ${structure.fileStats.total}`);

    if (structure.directories.length > 0) {
      lines.push(`**主要目录**:`);
      for (const dir of structure.directories.slice(0, 5)) {
        lines.push(`  - \`${dir.name}/\` (${dir.fileCount} 文件)`);
      }
    }

    if (structure.gitInfo.isGitRepo) {
      lines.push(`**Git 仓库**: 是`);
      if (structure.gitInfo.currentBranch) {
        lines.push(`**当前分支**: ${structure.gitInfo.currentBranch}`);
      }
    }

    return lines.join('\n');
  }
}

/**
 * 快速分析项目
 */
export function analyzeProject(projectRoot: string): ProjectStructure {
  const analyzer = new ProjectStructureAnalyzer(projectRoot);
  return analyzer.analyze();
}
