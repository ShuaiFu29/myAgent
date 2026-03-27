/**
 * Git 工作流 Skill
 *
 * 自动化 Git 操作，包括分支管理、提交、推送等
 */

import { Skill, type SkillMetadata, type SkillExecutionContext, type SkillResult } from '../core/skill.js';
import { execSync } from 'child_process';

export class GitWorkflowSkill extends Skill {
  metadata: SkillMetadata = {
    id: 'git-workflow',
    name: 'Git 工作流',
    description: '自动化 Git 操作，包括分支管理、提交、推送等',
    version: '1.0.0',
    author: 'my-claude-code',
    category: 'git',
    tags: ['git', 'workflow', 'automation', 'vcs'],
    parameters: [
      {
        name: 'action',
        type: 'string',
        description: '操作类型',
        required: true,
        enum: ['status', 'create-branch', 'switch-branch', 'commit', 'push', 'pull', 'log']
      },
      {
        name: 'branchName',
        type: 'string',
        description: '分支名称',
        required: false
      },
      {
        name: 'message',
        type: 'string',
        description: '提交消息',
        required: false
      },
      {
        name: 'projectPath',
        type: 'string',
        description: '项目路径',
        required: false,
        default: '.'
      }
    ]
  };

  async execute(context: SkillExecutionContext): Promise<SkillResult> {
    const startTime = Date.now();
    const { action, branchName, message, projectPath = '.' } = context.parameters;

    try {
      if (typeof action !== 'string') {
        return {
          success: false,
          output: '操作类型必须是字符串'
        };
      }

      let result: unknown;

      switch (action) {
        case 'status':
          result = this.getGitStatus(projectPath as string);
          break;
        case 'create-branch':
          if (!branchName) {
            return { success: false, output: '创建分支需要指定分支名称' };
          }
          result = this.createBranch(projectPath as string, branchName as string);
          break;
        case 'switch-branch':
          if (!branchName) {
            return { success: false, output: '切换分支需要指定分支名称' };
          }
          result = this.switchBranch(projectPath as string, branchName as string);
          break;
        case 'commit':
          if (!message) {
            return { success: false, output: '提交需要指定提交消息' };
          }
          result = this.commit(projectPath as string, message as string);
          break;
        case 'push':
          result = this.push(projectPath as string);
          break;
        case 'pull':
          result = this.pull(projectPath as string);
          break;
        case 'log':
          result = this.getLog(projectPath as string);
          break;
        default:
          return { success: false, output: `未知的操作: ${action}` };
      }

      return {
        success: true,
        output: result,
        metadata: {
          executionTime: Date.now() - startTime,
          toolsCalled: ['git'],
          skillsCalled: []
        }
      };
    } catch (error) {
      return {
        success: false,
        output: `Git 操作失败: ${(error as Error).message}`
      };
    }
  }

  private getGitStatus(projectPath: string): Record<string, unknown> {
    try {
      const output = execSync('git status --porcelain', { cwd: projectPath, encoding: 'utf-8' });
      const lines = output.trim().split('\n').filter(l => l);
      
      return {
        action: 'status',
        changedFiles: lines.length,
        changes: lines.slice(0, 10), // 只显示前 10 个
        hasChanges: lines.length > 0
      };
    } catch (error) {
      return {
        action: 'status',
        error: (error as Error).message
      };
    }
  }

  private createBranch(projectPath: string, branchName: string): Record<string, unknown> {
    try {
      execSync(`git checkout -b ${branchName}`, { cwd: projectPath });
      return {
        action: 'create-branch',
        branchName,
        success: true,
        message: `成功创建分支: ${branchName}`
      };
    } catch (error) {
      return {
        action: 'create-branch',
        branchName,
        success: false,
        error: (error as Error).message
      };
    }
  }

  private switchBranch(projectPath: string, branchName: string): Record<string, unknown> {
    try {
      execSync(`git checkout ${branchName}`, { cwd: projectPath });
      return {
        action: 'switch-branch',
        branchName,
        success: true,
        message: `成功切换到分支: ${branchName}`
      };
    } catch (error) {
      return {
        action: 'switch-branch',
        branchName,
        success: false,
        error: (error as Error).message
      };
    }
  }

  private commit(projectPath: string, message: string): Record<string, unknown> {
    try {
      execSync('git add .', { cwd: projectPath });
      execSync(`git commit -m "${message}"`, { cwd: projectPath });
      return {
        action: 'commit',
        message,
        success: true,
        result: '提交成功'
      };
    } catch (error) {
      return {
        action: 'commit',
        message,
        success: false,
        error: (error as Error).message
      };
    }
  }

  private push(projectPath: string): Record<string, unknown> {
    try {
      const output = execSync('git push', { cwd: projectPath, encoding: 'utf-8' });
      return {
        action: 'push',
        success: true,
        output: output.trim()
      };
    } catch (error) {
      return {
        action: 'push',
        success: false,
        error: (error as Error).message
      };
    }
  }

  private pull(projectPath: string): Record<string, unknown> {
    try {
      const output = execSync('git pull', { cwd: projectPath, encoding: 'utf-8' });
      return {
        action: 'pull',
        success: true,
        output: output.trim()
      };
    } catch (error) {
      return {
        action: 'pull',
        success: false,
        error: (error as Error).message
      };
    }
  }

  private getLog(projectPath: string): Record<string, unknown> {
    try {
      const output = execSync('git log --oneline -10', { cwd: projectPath, encoding: 'utf-8' });
      const commits = output.trim().split('\n');
      return {
        action: 'log',
        commits,
        count: commits.length
      };
    } catch (error) {
      return {
        action: 'log',
        error: (error as Error).message
      };
    }
  }
}
