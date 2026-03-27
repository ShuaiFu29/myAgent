import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { ProjectStructureAnalyzer, analyzeProject } from '../../../src/core/project-structure-analyzer';
import { homedir } from 'os';

describe('ProjectStructureAnalyzer', () => {
  let testProjectDir: string;
  let analyzer: ProjectStructureAnalyzer;

  beforeEach(() => {
    // 创建测试项目目录
    testProjectDir = path.join(homedir(), '.test-project-structure');
    
    if (fs.existsSync(testProjectDir)) {
      fs.rmSync(testProjectDir, { recursive: true });
    }

    fs.mkdirSync(testProjectDir, { recursive: true });
    analyzer = new ProjectStructureAnalyzer(testProjectDir);
  });

  afterEach(() => {
    if (fs.existsSync(testProjectDir)) {
      fs.rmSync(testProjectDir, { recursive: true });
    }
  });

  describe('detectProjectType', () => {
    it('should detect Node.js project', () => {
      fs.writeFileSync(path.join(testProjectDir, 'package.json'), '{}');
      const structure = analyzer.analyze();
      expect(structure.type).toBe('nodejs');
    });

    it('should detect Python project', () => {
      fs.writeFileSync(path.join(testProjectDir, 'requirements.txt'), '');
      const structure = analyzer.analyze();
      expect(structure.type).toBe('python');
    });

    it('should detect Rust project', () => {
      fs.writeFileSync(path.join(testProjectDir, 'Cargo.toml'), '');
      const structure = analyzer.analyze();
      expect(structure.type).toBe('rust');
    });

    it('should detect Go project', () => {
      fs.writeFileSync(path.join(testProjectDir, 'go.mod'), '');
      const structure = analyzer.analyze();
      expect(structure.type).toBe('go');
    });

    it('should return unknown for unrecognized project', () => {
      const structure = analyzer.analyze();
      expect(structure.type).toBe('unknown');
    });
  });

  describe('detectMainLanguage', () => {
    it('should detect TypeScript as main language', () => {
      fs.mkdirSync(path.join(testProjectDir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(testProjectDir, 'src', 'index.ts'), '');
      fs.writeFileSync(path.join(testProjectDir, 'src', 'utils.ts'), '');
      fs.writeFileSync(path.join(testProjectDir, 'src', 'main.js'), '');

      const structure = analyzer.analyze();
      expect(structure.mainLanguage).toBe('.ts');
    });

    it('should detect Python as main language', () => {
      fs.mkdirSync(path.join(testProjectDir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(testProjectDir, 'src', 'main.py'), '');
      fs.writeFileSync(path.join(testProjectDir, 'src', 'utils.py'), '');

      const structure = analyzer.analyze();
      expect(structure.mainLanguage).toBe('.py');
    });

    it('should return unknown when no source files', () => {
      const structure = analyzer.analyze();
      expect(structure.mainLanguage).toBe('unknown');
    });
  });

  describe('extractScripts', () => {
    it('should extract npm scripts', () => {
      const packageJson = {
        scripts: {
          build: 'tsc',
          test: 'vitest',
          dev: 'tsx src/index.ts'
        }
      };
      fs.writeFileSync(
        path.join(testProjectDir, 'package.json'),
        JSON.stringify(packageJson)
      );

      const structure = analyzer.analyze();
      expect(structure.scripts).toEqual(packageJson.scripts);
    });

    it('should return empty object when no package.json', () => {
      const structure = analyzer.analyze();
      expect(structure.scripts).toEqual({});
    });
  });

  describe('analyzeDirectories', () => {
    it('should identify important directories', () => {
      fs.mkdirSync(path.join(testProjectDir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(testProjectDir, 'tests'), { recursive: true });
      fs.mkdirSync(path.join(testProjectDir, 'docs'), { recursive: true });
      fs.mkdirSync(path.join(testProjectDir, 'other'), { recursive: true });

      fs.writeFileSync(path.join(testProjectDir, 'src', 'index.ts'), '');
      fs.writeFileSync(path.join(testProjectDir, 'tests', 'test.ts'), '');

      const structure = analyzer.analyze();
      const srcDir = structure.directories.find(d => d.name === 'src');
      const testsDir = structure.directories.find(d => d.name === 'tests');

      expect(srcDir?.importance).toBe('high');
      expect(testsDir?.importance).toBe('high');
    });

    it('should ignore node_modules and .git', () => {
      fs.mkdirSync(path.join(testProjectDir, 'node_modules'), { recursive: true });
      fs.mkdirSync(path.join(testProjectDir, '.git'), { recursive: true });
      fs.mkdirSync(path.join(testProjectDir, 'src'), { recursive: true });

      const structure = analyzer.analyze();
      const hasNodeModules = structure.directories.some(d => d.name === 'node_modules');
      const hasGit = structure.directories.some(d => d.name === '.git');

      expect(hasNodeModules).toBe(false);
      expect(hasGit).toBe(false);
    });
  });

  describe('analyzeFileStats', () => {
    it('should count files by extension', () => {
      fs.mkdirSync(path.join(testProjectDir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(testProjectDir, 'src', 'index.ts'), '');
      fs.writeFileSync(path.join(testProjectDir, 'src', 'utils.ts'), '');
      fs.writeFileSync(path.join(testProjectDir, 'src', 'main.js'), '');
      fs.writeFileSync(path.join(testProjectDir, 'README.md'), '');

      const structure = analyzer.analyze();
      expect(structure.fileStats.total).toBe(4);
      expect(structure.fileStats.byExtension['.ts']).toBe(2);
      expect(structure.fileStats.byExtension['.js']).toBe(1);
      expect(structure.fileStats.byExtension['.md']).toBe(1);
    });

    it('should return zero stats for empty project', () => {
      const structure = analyzer.analyze();
      expect(structure.fileStats.total).toBe(0);
      expect(Object.keys(structure.fileStats.byExtension)).toHaveLength(0);
    });
  });

  describe('analyzeGitInfo', () => {
    it('should detect git repository', () => {
      fs.mkdirSync(path.join(testProjectDir, '.git'), { recursive: true });
      const structure = analyzer.analyze();
      expect(structure.gitInfo.isGitRepo).toBe(true);
    });

    it('should return false for non-git project', () => {
      const structure = analyzer.analyze();
      expect(structure.gitInfo.isGitRepo).toBe(false);
    });

    it('should extract git branch from HEAD', () => {
      fs.mkdirSync(path.join(testProjectDir, '.git'), { recursive: true });
      fs.writeFileSync(
        path.join(testProjectDir, '.git', 'HEAD'),
        'ref: refs/heads/main'
      );

      const structure = analyzer.analyze();
      expect(structure.gitInfo.currentBranch).toBe('main');
    });
  });

  describe('generateSummary', () => {
    it('should generate project summary', () => {
      fs.writeFileSync(path.join(testProjectDir, 'package.json'), '{}');
      fs.mkdirSync(path.join(testProjectDir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(testProjectDir, 'src', 'index.ts'), '');

      const structure = analyzer.analyze();
      const summary = analyzer.generateSummary(structure);

      expect(summary).toContain('项目结构分析');
      expect(summary).toContain('nodejs');
      expect(summary).toContain('src/');
    });

    it('should include git info when available', () => {
      fs.mkdirSync(path.join(testProjectDir, '.git'), { recursive: true });
      fs.writeFileSync(
        path.join(testProjectDir, '.git', 'HEAD'),
        'ref: refs/heads/develop'
      );

      const structure = analyzer.analyze();
      const summary = analyzer.generateSummary(structure);

      expect(summary).toContain('Git 仓库');
      expect(summary).toContain('develop');
    });
  });

  describe('analyzeProject function', () => {
    it('should analyze project and return structure', () => {
      fs.writeFileSync(path.join(testProjectDir, 'package.json'), '{}');
      const structure = analyzeProject(testProjectDir);

      expect(structure.type).toBe('nodejs');
      expect(structure.root).toBe(testProjectDir);
    });
  });

  describe('detectFrameworks', () => {
    it('should detect React framework', () => {
      const packageJson = {
        dependencies: {
          react: '^18.0.0',
          'react-dom': '^18.0.0'
        }
      };
      fs.writeFileSync(
        path.join(testProjectDir, 'package.json'),
        JSON.stringify(packageJson)
      );

      const structure = analyzer.analyze();
      expect(structure.frameworks).toContain('React');
    });

    it('should detect multiple frameworks', () => {
      const packageJson = {
        dependencies: {
          react: '^18.0.0',
          express: '^4.0.0'
        }
      };
      fs.writeFileSync(
        path.join(testProjectDir, 'package.json'),
        JSON.stringify(packageJson)
      );

      const structure = analyzer.analyze();
      expect(structure.frameworks).toContain('React');
      expect(structure.frameworks).toContain('Express');
    });

    it('should return empty array when no frameworks', () => {
      const packageJson = {
        dependencies: {
          lodash: '^4.0.0'
        }
      };
      fs.writeFileSync(
        path.join(testProjectDir, 'package.json'),
        JSON.stringify(packageJson)
      );

      const structure = analyzer.analyze();
      expect(structure.frameworks).toHaveLength(0);
    });
  });

  describe('extractDependencies', () => {
    it('should extract top dependencies', () => {
      const packageJson = {
        dependencies: {
          react: '^18.0.0',
          'react-dom': '^18.0.0',
          lodash: '^4.0.0'
        }
      };
      fs.writeFileSync(
        path.join(testProjectDir, 'package.json'),
        JSON.stringify(packageJson)
      );

      const structure = analyzer.analyze();
      expect(structure.dependencies.length).toBeGreaterThan(0);
      expect(structure.dependencies).toContain('react');
    });
  });

  describe('project name', () => {
    it('should use directory name as project name', () => {
      const structure = analyzer.analyze();
      expect(structure.name).toBe(path.basename(testProjectDir));
    });
  });
});
