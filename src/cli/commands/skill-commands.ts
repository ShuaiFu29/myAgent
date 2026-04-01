/**
 * Skill 相关命令
 *
 * 提供 Skill 管理和执行的命令
 */

/* eslint-disable no-console */

import { Command } from 'commander';
import chalk from 'chalk';
import type { SkillRegistry } from '../../core/skill.js';
import type { SkillExecutor } from '../../core/skill-executor.js';

export function createSkillCommands(
  skillRegistry: SkillRegistry,
  _skillExecutor: SkillExecutor
): Command {
  const skillCmd = new Command('skill')
    .description('Skill 管理和执行命令');

  skillCmd
    .command('list')
    .description('列出所有可用的 Skill')
    .action(() => {
      const skills = skillRegistry.listSkills();
      
      if (skills.length === 0) {
        console.log(chalk.yellow('\n⚠️  没有可用的 Skill\n'));
        return;
      }

      console.log(chalk.cyan('\n📚 可用的 Skill:\n'));
      
      // 按分类分组
      const byCategory: Record<string, typeof skills> = {};
      for (const skill of skills) {
        const category = skill.category || '其他';
        if (!byCategory[category]) {
          byCategory[category] = [];
        }
        byCategory[category].push(skill);
      }

      for (const [category, categorySkills] of Object.entries(byCategory)) {
        console.log(chalk.bold(`${category}:`));
        for (const skill of categorySkills) {
          console.log(`  ${chalk.green('•')} ${chalk.bold(skill.name)} ${chalk.gray(`(${skill.id})`)}`);
          console.log(`    ${skill.description}`);
          if (skill.tags?.length) {
            console.log(`    ${chalk.gray(`标签: ${skill.tags.join(', ')}`)}`);
          }
        }
        console.log();
      }
    });

  skillCmd
    .command('search <query>')
    .description('搜索 Skill')
    .action((query: string) => {
      const results = skillRegistry.searchSkills(query);
      
      if (results.length === 0) {
        console.log(chalk.yellow(`\n❌ 未找到匹配的 Skill: ${query}\n`));
        return;
      }

      console.log(chalk.cyan(`\n🔍 搜索结果 (${results.length} 个):\n`));
      for (const skill of results) {
        console.log(`  ${chalk.green('•')} ${chalk.bold(skill.name)} ${chalk.gray(`(${skill.id})`)}`);
        console.log(`    ${skill.description}`);
      }
      console.log();
    });

  skillCmd
    .command('info <skillId>')
    .description('查看 Skill 详情')
    .action((skillId: string) => {
      const skill = skillRegistry.getSkill(skillId);
      
      if (!skill) {
        console.log(chalk.red(`\n❌ Skill 不存在: ${skillId}\n`));
        return;
      }

      const metadata = skill.metadata;
      console.log(chalk.cyan('\n📖 Skill 详情:\n'));
      console.log(`  ${chalk.bold('名称:')} ${metadata.name}`);
      console.log(`  ${chalk.bold('ID:')} ${metadata.id}`);
      console.log(`  ${chalk.bold('描述:')} ${metadata.description}`);
      console.log(`  ${chalk.bold('版本:')} ${metadata.version}`);
      
      if (metadata.author) {
        console.log(`  ${chalk.bold('作者:')} ${metadata.author}`);
      }
      
      if (metadata.category) {
        console.log(`  ${chalk.bold('分类:')} ${metadata.category}`);
      }
      
      if (metadata.tags?.length) {
        console.log(`  ${chalk.bold('标签:')} ${metadata.tags.join(', ')}`);
      }

      if (metadata.parameters.length > 0) {
        console.log(`\n  ${chalk.bold('参数:')}`);
        for (const param of metadata.parameters) {
          const required = param.required ? chalk.red(' *必需') : '';
          console.log(`    ${chalk.green('•')} ${param.name} (${param.type})${required}`);
          console.log(`      ${param.description}`);
          if (param.default !== undefined) {
            console.log(`      默认值: ${param.default}`);
          }
          if (param.enum) {
            console.log(`      可选值: ${param.enum.join(', ')}`);
          }
        }
      }

      if (metadata.requiredTools?.length) {
        console.log(`\n  ${chalk.bold('所需工具:')} ${metadata.requiredTools.join(', ')}`);
      }

      if (metadata.requiredSkills?.length) {
        console.log(`\n  ${chalk.bold('所需 Skill:')} ${metadata.requiredSkills.join(', ')}`);
      }

      console.log();
    });

  skillCmd
    .command('count')
    .description('显示 Skill 数量统计')
    .action(() => {
      const count = skillRegistry.getCount();
      const skills = skillRegistry.listSkills();
      
      // 按分类统计
      const byCategory: Record<string, number> = {};
      for (const skill of skills) {
        const category = skill.category || '其他';
        byCategory[category] = (byCategory[category] || 0) + 1;
      }

      console.log(chalk.cyan('\n📊 Skill 统计:\n'));
      console.log(`  ${chalk.bold('总数:')} ${count}`);
      console.log(`\n  ${chalk.bold('按分类:')}`);
      for (const [category, count] of Object.entries(byCategory)) {
        console.log(`    ${category}: ${count}`);
      }
      console.log();
    });

  return skillCmd;
}
