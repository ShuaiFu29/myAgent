/**
 * 监控命令
 * 提供查询和展示 AI 行为、决策和思考过程的命令
 */

/* eslint-disable no-console */

import { Command } from 'commander';
import chalk from 'chalk';
import { AIBehaviorTracker } from '../../core/ai-behavior-tracker.js';
import { AIMonitorAnalyzer } from '../../core/ai-monitor-analyzer.js';

/**
 * 简单的表格渲染器
 */
class SimpleTableRenderer {
  renderTable(rows: Record<string, unknown>[]): void {
    if (rows.length === 0) return;

    // 获取列名
    const columns = Object.keys(rows[0]);
    
    // 计算列宽
    const colWidths: Record<string, number> = {};
    for (const col of columns) {
      colWidths[col] = Math.max(
        col.length,
        ...rows.map(row => String(row[col]).length)
      );
    }

    // 打印表头
    const header = columns.map(col => col.padEnd(colWidths[col])).join(' | ');
    console.log(header);
    console.log('-'.repeat(header.length));

    // 打印行
    for (const row of rows) {
      const line = columns.map(col => String(row[col]).padEnd(colWidths[col])).join(' | ');
      console.log(line);
    }
  }
}

/**
 * 监控命令类
 */
export class MonitorCommand {
  private tracker: AIBehaviorTracker;
  private analyzer: AIMonitorAnalyzer;
  private renderer: SimpleTableRenderer;

  constructor(tracker?: AIBehaviorTracker) {
    // 如果没有提供 tracker，创建一个新的
    this.tracker = tracker || new AIBehaviorTracker();
    this.analyzer = new AIMonitorAnalyzer(this.tracker);
    this.renderer = new SimpleTableRenderer();
  }

  /**
   * 处理 REPL 中的 /monitor 命令
   * @param args 命令参数，如 ['report']、['actions', 'tool_call'] 等
   */
  public async handle(args: string[]): Promise<void> {
    if (args.length === 0) {
      this.showHelp();
      return;
    }

    const subcommand = args[0].toLowerCase();
    const restArgs = args.slice(1);

    switch (subcommand) {
      case 'report':
        this.showSessionReport();
        break;
      case 'actions':
        this.showActions(restArgs[0], {});
        break;
      case 'decisions':
        this.showDecisions({});
        break;
      case 'thinking':
        this.showThinking();
        break;
      case 'timeline':
        this.showTimeline();
        break;
      case 'stats':
        this.showStats();
        break;
      case 'action':
        if (restArgs.length === 0) {
          console.log(chalk.red('  错误: 需要提供操作 ID'));
        } else {
          this.showActionDetail(restArgs[0]);
        }
        break;
      case 'decision':
        if (restArgs.length === 0) {
          console.log(chalk.red('  错误: 需要提供决策 ID'));
        } else {
          this.showDecisionDetail(restArgs[0]);
        }
        break;
      case 'export':
        this.exportSessionData(restArgs[0]);
        break;
      case 'help':
        this.showHelp();
        break;
      default:
        console.log(chalk.red(`  未知子命令: ${subcommand}。输入 /monitor help 查看帮助。`));
    }
  }

  /**
   * 注册监控命令
   */
  public register(program: Command): void {
    const monitorCmd = program
      .command('monitor')
      .description('查看 AI 的行为、决策和思考过程');

    // 显示会话报告
    monitorCmd
      .command('report')
      .description('显示完整的会话分析报告')
      .action(() => this.showSessionReport());

    // 显示操作列表
    monitorCmd
      .command('actions [type]')
      .description('显示 AI 的操作列表')
      .option('-f, --failed', '只显示失败的操作')
      .option('-s, --successful', '只显示成功的操作')
      .option('-p, --priority <level>', '按优先级过滤 (low|medium|high|critical)')
      .action((type, options) => this.showActions(type, options));

    // 显示决策列表
    monitorCmd
      .command('decisions')
      .description('显示 AI 的决策列表')
      .option('-r, --risk <level>', '按风险等级过滤 (low|medium|high)')
      .action((options) => this.showDecisions(options));

    // 显示思考过程
    monitorCmd
      .command('thinking')
      .description('显示 AI 的思考过程')
      .action(() => this.showThinking());

    // 显示操作时间线
    monitorCmd
      .command('timeline')
      .description('显示操作时间线')
      .action(() => this.showTimeline());

    // 显示统计信息
    monitorCmd
      .command('stats')
      .description('显示会话统计信息')
      .action(() => this.showStats());

    // 显示特定操作的详情
    monitorCmd
      .command('action <id>')
      .description('显示特定操作的详细信息')
      .action((id) => this.showActionDetail(id));

    // 显示特定决策的详情
    monitorCmd
      .command('decision <id>')
      .description('显示特定决策的详细信息')
      .action((id) => this.showDecisionDetail(id));

    // 导出会话数据
    monitorCmd
      .command('export [filename]')
      .description('导出会话数据为 JSON 文件')
      .action((filename) => this.exportSessionData(filename));

    // 显示帮助
    monitorCmd
      .command('help')
      .description('显示监控命令帮助')
      .action(() => this.showHelp());
  }

  /**
   * 显示会话报告
   */
  private showSessionReport(): void {
    const report = this.analyzer.generateSessionReport();

    console.log('\n' + chalk.bold.cyan('═══════════════════════════════════════════════════════════'));
    console.log(chalk.bold.cyan('                    AI 监控分析报告'));
    console.log(chalk.bold.cyan('═══════════════════════════════════════════════════════════\n'));

    // 基本信息
    console.log(chalk.bold('📊 会话信息'));
    console.log(`  会话 ID: ${chalk.gray(report.sessionId)}`);
    console.log(`  持续时间: ${chalk.yellow(this.formatDuration(report.duration))}`);
    console.log();

    // 操作统计
    console.log(chalk.bold('🎯 操作统计'));
    console.log(`  总操作数: ${chalk.cyan(report.totalActions)}`);
    console.log(`  成功率: ${chalk.green(report.successRate.toFixed(1))}%`);
    console.log(`  平均耗时: ${chalk.yellow(Math.round(report.averageActionDuration))}ms`);
    console.log();

    // 操作类型分布
    console.log(chalk.bold('📋 操作类型分布'));
    for (const [type, count] of Object.entries(report.actionsByType)) {
      const percentage = ((count / report.totalActions) * 100).toFixed(1);
      console.log(`  ${type}: ${chalk.cyan(count)} (${percentage}%)`);
    }
    console.log();

    // 决策统计
    console.log(chalk.bold('🤔 决策统计'));
    console.log(`  总决策数: ${chalk.cyan(report.totalDecisions)}`);
    console.log(`  平均置信度: ${chalk.yellow(report.averageConfidence.toFixed(1))}%`);
    console.log(`  风险评估:`);
    console.log(`    - 高风险: ${chalk.red(report.riskAssessment.highRisk)}`);
    console.log(`    - 中风险: ${chalk.yellow(report.riskAssessment.mediumRisk)}`);
    console.log(`    - 低风险: ${chalk.green(report.riskAssessment.lowRisk)}`);
    console.log();

    // 思考过程统计
    console.log(chalk.bold('💭 思考过程统计'));
    console.log(`  总思考数: ${chalk.cyan(report.totalThinkings)}`);
    console.log(`  平均清晰度: ${chalk.yellow(report.averageClarity.toFixed(1))}%`);
    console.log();

    // 整体评估
    console.log(chalk.bold('⭐ 整体评估'));
    console.log(`  效率评分: ${chalk.cyan(report.overallEfficiency.toFixed(1))}/100`);
    console.log(`  质量评分: ${chalk.cyan(report.overallQuality.toFixed(1))}/100`);
    console.log();

    // 洞察
    if (report.insights.length > 0) {
      console.log(chalk.bold('💡 洞察'));
      for (const insight of report.insights) {
        console.log(`  ${insight}`);
      }
      console.log();
    }

    // 建议
    if (report.recommendations.length > 0) {
      console.log(chalk.bold('📝 建议'));
      for (const rec of report.recommendations) {
        console.log(`  ${rec}`);
      }
      console.log();
    }

    console.log(chalk.bold.cyan('═══════════════════════════════════════════════════════════\n'));
  }

  /**
   * 显示操作列表
   */
  private showActions(type?: string, options?: Record<string, unknown>): void {
    let actions = this.tracker.getActions();

    // 按类型过滤
    if (type) {
      actions = actions.filter(a => a.type === type);
    }

    // 按状态过滤
    if (options?.failed) {
      actions = actions.filter(a => !a.success);
    } else if (options?.successful) {
      actions = actions.filter(a => a.success);
    }

    // 按优先级过滤
    if (options?.priority) {
      actions = actions.filter(a => a.priority === options.priority);
    }

    console.log('\n' + chalk.bold.cyan('AI 操作列表'));
    console.log(chalk.gray(`共 ${actions.length} 个操作\n`));

    if (actions.length === 0) {
      console.log(chalk.gray('没有找到匹配的操作'));
      return;
    }

    // 表格显示
    const table = actions.map((action, index) => ({
      '#': index + 1,
      '类型': action.type,
      '描述': action.description.substring(0, 30),
      '状态': action.success ? chalk.green('✓') : chalk.red('✗'),
      '耗时': `${action.duration}ms`,
      '优先级': action.priority,
    }));

    this.renderer.renderTable(table);
    console.log();
  }

  /**
   * 显示决策列表
   */
  private showDecisions(options?: Record<string, unknown>): void {
    const decisions = this.tracker.getDecisions();
    const analyses = decisions.map(d => this.analyzer['analyzeDecision'](d));

    // 按风险等级过滤
    let filtered = analyses;
    if (options?.risk) {
      filtered = analyses.filter(a => a.riskLevel === options.risk);
    }

    console.log('\n' + chalk.bold.cyan('AI 决策列表'));
    console.log(chalk.gray(`共 ${filtered.length} 个决策\n`));

    if (filtered.length === 0) {
      console.log(chalk.gray('没有找到匹配的决策'));
      return;
    }

    // 表格显示
    const table = filtered.map((analysis, index) => ({
      '#': index + 1,
      '问题': analysis.question.substring(0, 30),
      '选择': analysis.selectedOption.substring(0, 20),
      '置信度': `${analysis.confidence}%`,
      '风险': this.getRiskColor(analysis.riskLevel),
    }));

    this.renderer.renderTable(table);
    console.log();
  }

  /**
   * 显示思考过程
   */
  private showThinking(): void {
    const thinkings = this.tracker.getThinkings();

    console.log('\n' + chalk.bold.cyan('AI 思考过程'));
    console.log(chalk.gray(`共 ${thinkings.length} 个思考过程\n`));

    if (thinkings.length === 0) {
      console.log(chalk.gray('没有找到思考过程'));
      return;
    }

    for (const thinking of thinkings) {
      console.log(chalk.bold(`📌 ${thinking.topic}`));
      console.log(`   置信度: ${chalk.yellow(thinking.confidence)}%`);
      console.log(`   步骤数: ${thinking.steps.length}`);
      console.log(`   结论: ${thinking.conclusion}`);
      console.log();
    }
  }

  /**
   * 显示操作时间线
   */
  private showTimeline(): void {
    const timeline = this.analyzer.getActionTimeline();

    console.log('\n' + chalk.bold.cyan('操作时间线'));
    console.log(chalk.gray(`共 ${timeline.length} 个操作\n`));

    if (timeline.length === 0) {
      console.log(chalk.gray('没有找到操作'));
      return;
    }

    let lastTime = timeline[0].timestamp;
    for (const item of timeline) {
      const elapsed = item.timestamp - lastTime;
      const status = item.success ? chalk.green('✓') : chalk.red('✗');
      const time = new Date(item.timestamp).toLocaleTimeString();
      console.log(`${status} [${time}] (+${elapsed}ms) ${item.type}: ${item.description}`);
      lastTime = item.timestamp;
    }
    console.log();
  }

  /**
   * 显示统计信息
   */
  private showStats(): void {
    const stats = this.tracker.getSessionStats();

    console.log('\n' + chalk.bold.cyan('会话统计'));
    console.log(`  会话 ID: ${chalk.gray(stats.sessionId)}`);
    console.log(`  持续时间: ${chalk.yellow(this.formatDuration(stats.duration))}`);
    console.log(`  总操作数: ${chalk.cyan(stats.totalActions)}`);
    console.log(`  成功: ${chalk.green(stats.successfulActions)}`);
    console.log(`  失败: ${chalk.red(stats.failedActions)}`);
    console.log(`  总决策数: ${chalk.cyan(stats.totalDecisions)}`);
    console.log(`  总思考数: ${chalk.cyan(stats.totalThinkings)}`);
    console.log();
  }

  /**
   * 显示操作详情
   */
  private showActionDetail(id: string): void {
    const actions = this.tracker.getActions();
    const action = actions.find(a => a.id === id);

    if (!action) {
      console.log(chalk.red(`\n❌ 找不到操作 ${id}\n`));
      return;
    }

    const analysis = this.analyzer['analyzeAction'](action);

    console.log('\n' + chalk.bold.cyan(`操作详情: ${id}`));
    console.log(`  类型: ${action.type}`);
    console.log(`  描述: ${action.description}`);
    console.log(`  状态: ${action.success ? chalk.green('成功') : chalk.red('失败')}`);
    console.log(`  耗时: ${action.duration}ms`);
    console.log(`  优先级: ${action.priority}`);
    console.log(`  效率: ${chalk.cyan(analysis.efficiency.toFixed(1))}/100`);
    console.log(`  影响: ${analysis.impact}`);

    if (action.reasoning) {
      console.log(`  推理: ${action.reasoning}`);
    }

    if (analysis.insights.length > 0) {
      console.log(`  洞察:`);
      for (const insight of analysis.insights) {
        console.log(`    - ${insight}`);
      }
    }

    console.log();
  }

  /**
   * 显示决策详情
   */
  private showDecisionDetail(id: string): void {
    const decisions = this.tracker.getDecisions();
    const decision = decisions.find(d => d.id === id);

    if (!decision) {
      console.log(chalk.red(`\n❌ 找不到决策 ${id}\n`));
      return;
    }

    const analysis = this.analyzer['analyzeDecision'](decision);

    console.log('\n' + chalk.bold.cyan(`决策详情: ${id}`));
    console.log(`  问题: ${decision.question}`);
    console.log(`  置信度: ${chalk.yellow(decision.confidence)}%`);
    console.log(`  风险: ${this.getRiskColor(analysis.riskLevel)}`);
    console.log(`  推理: ${decision.reasoning}`);
    console.log(`  选择: ${decision.selectedOption}`);
    console.log(`  选项:`);

    for (const option of decision.options) {
      const selected = option.id === decision.selectedOption ? chalk.green('✓') : ' ';
      console.log(`    ${selected} ${option.description} (评分: ${option.score})`);
      console.log(`      优点: ${option.pros.join(', ')}`);
      console.log(`      缺点: ${option.cons.join(', ')}`);
    }

    if (analysis.insights.length > 0) {
      console.log(`  洞察:`);
      for (const insight of analysis.insights) {
        console.log(`    - ${insight}`);
      }
    }

    console.log();
  }

  /**
   * 导出会话数据
   */
  private exportSessionData(filename?: string): void {
    const data = this.tracker.exportSessionData();
    const exportFilename = filename || `ai-monitor-${data.sessionId}.json`;

    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const fs = require('fs');
      fs.writeFileSync(exportFilename, JSON.stringify(data, null, 2));
      console.log(chalk.green(`\n✓ 会话数据已导出到 ${exportFilename}\n`));
    } catch (error) {
      console.log(chalk.red(`\n✗ 导出失败: ${error}\n`));
    }
  }

  /**
   * 显示帮助
   */
  private showHelp(): void {
    console.log('\n' + chalk.bold.cyan('监控命令帮助'));
    console.log(`
  monitor report              显示完整的会话分析报告
  monitor actions [type]      显示 AI 的操作列表
    -f, --failed              只显示失败的操作
    -s, --successful          只显示成功的操作
    -p, --priority <level>    按优先级过滤
  
  monitor decisions            显示 AI 的决策列表
    -r, --risk <level>        按风险等级过滤
  
  monitor thinking             显示 AI 的思考过程
  monitor timeline             显示操作时间线
  monitor stats                显示会话统计信息
  monitor action <id>          显示特定操作的详细信息
  monitor decision <id>        显示特定决策的详细信息
  monitor export [filename]    导出会话数据为 JSON 文件
  monitor help                 显示此帮助信息
    `);
    console.log();
  }

  /**
   * 格式化持续时间
   */
  private formatDuration(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
      return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds % 60}s`;
    } else {
      return `${seconds}s`;
    }
  }

  /**
   * 获取风险等级颜色
   */
  private getRiskColor(level: string): string {
    switch (level) {
      case 'high':
        return chalk.red(level);
      case 'medium':
        return chalk.yellow(level);
      case 'low':
        return chalk.green(level);
      default:
        return level;
    }
  }
}
