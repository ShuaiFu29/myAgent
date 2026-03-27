/**
 * AI 监控分析器单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { AIBehaviorTracker, AIActionType, ActionPriority } from '../../../src/core/ai-behavior-tracker';
import { AIMonitorAnalyzer } from '../../../src/core/ai-monitor-analyzer';

describe('AIMonitorAnalyzer', () => {
  let tracker: AIBehaviorTracker;
  let analyzer: AIMonitorAnalyzer;

  beforeEach(() => {
    tracker = new AIBehaviorTracker();
    analyzer = new AIMonitorAnalyzer(tracker);
  });

  describe('analyzeAction', () => {
    it('should analyze successful action', () => {
      const actionId = tracker.recordAction(AIActionType.CODE_EDIT, 'Edit file', {});
      tracker.updateActionResult(actionId, true, { lines: 10 }, undefined, 500);

      const actions = tracker.getActions();
      const action = actions[0];
      const analysis = analyzer.analyzeAction(action);

      expect(analysis.success).toBe(true);
      expect(analysis.efficiency).toBeGreaterThan(50);
      expect(analysis.insights.length).toBeGreaterThan(0);
    });

    it('should analyze failed action', () => {
      const actionId = tracker.recordAction(AIActionType.FILE_READ, 'Read file', {});
      tracker.updateActionResult(actionId, false, undefined, 'File not found');

      const actions = tracker.getActions();
      const action = actions[0];
      const analysis = analyzer.analyzeAction(action);

      expect(analysis.success).toBe(false);
      expect(analysis.efficiency).toBeLessThan(50);
    });

    it('should assess action impact', () => {
      const actionId = tracker.recordAction(AIActionType.CODE_GENERATION, 'Generate', {});
      tracker.updateActionResult(actionId, true);

      const actions = tracker.getActions();
      const action = actions[0];
      action.affectedFiles = ['file1.ts', 'file2.ts', 'file3.ts'];

      const analysis = analyzer.analyzeAction(action);
      expect(analysis.impact).toBe('high');
    });
  });

  describe('analyzeDecision', () => {
    it('should analyze high confidence decision', () => {
      const decisionId = tracker.recordDecision(
        'Which approach?',
        [
          { id: 'a', description: 'A', pros: ['Fast'], cons: [], score: 90 },
          { id: 'b', description: 'B', pros: [], cons: ['Slow'], score: 50 },
        ],
        'a',
        'A is better',
        90
      );

      const decisions = tracker.getDecisions();
      const decision = decisions[0];
      const analysis = analyzer.analyzeDecision(decision);

      expect(analysis.confidence).toBe(90);
      expect(analysis.riskLevel).toBe('low');
    });

    it('should identify low confidence decision', () => {
      const decisionId = tracker.recordDecision(
        'Which?',
        [
          { id: 'a', description: 'A', pros: [], cons: [], score: 50 },
          { id: 'b', description: 'B', pros: [], cons: [], score: 50 },
        ],
        'a',
        'Unclear',
        40
      );

      const decisions = tracker.getDecisions();
      const decision = decisions[0];
      const analysis = analyzer.analyzeDecision(decision);

      expect(analysis.riskLevel).toBe('high');
    });

    it('should detect suboptimal choice', () => {
      const decisionId = tracker.recordDecision(
        'Which?',
        [
          { id: 'a', description: 'A', pros: [], cons: [], score: 60 },
          { id: 'b', description: 'B', pros: [], cons: [], score: 90 },
        ],
        'a',
        'Reason',
        75
      );

      const decisions = tracker.getDecisions();
      const decision = decisions[0];
      const analysis = analyzer.analyzeDecision(decision);

      expect(analysis.riskLevel).toBe('high');
    });
  });

  describe('analyzeThinking', () => {
    it('should analyze thinking process', () => {
      const thinkingId = tracker.recordThinking(
        'How to solve?',
        [
          { step: 1, description: 'Analyze', conclusion: 'Problem is X' },
          { step: 2, description: 'Plan', conclusion: 'Solution is Y' },
          { step: 3, description: 'Verify', conclusion: 'Solution works' },
        ],
        'Solution is Y',
        85
      );

      const thinkings = tracker.getThinkings();
      const thinking = thinkings[0];
      const analysis = analyzer.analyzeThinking(thinking);

      expect(analysis.stepCount).toBe(3);
      expect(analysis.confidence).toBe(85);
      expect(analysis.clarity).toBeGreaterThan(50);
    });

    it('should identify shallow thinking', () => {
      const thinkingId = tracker.recordThinking(
        'Quick thought',
        [{ step: 1, description: 'Think' }],
        'Conclusion',
        50
      );

      const thinkings = tracker.getThinkings();
      const thinking = thinkings[0];
      const analysis = analyzer.analyzeThinking(thinking);

      expect(analysis.clarity).toBeLessThan(75);
    });
  });

  describe('generateSessionReport', () => {
    it('should generate complete session report', () => {
      // Add some actions
      const id1 = tracker.recordAction(AIActionType.CODE_EDIT, 'Edit', {});
      const id2 = tracker.recordAction(AIActionType.FILE_READ, 'Read', {});
      tracker.updateActionResult(id1, true, {}, undefined, 500);
      tracker.updateActionResult(id2, true, {}, undefined, 300);

      // Add decision
      tracker.recordDecision(
        'Which?',
        [{ id: 'a', description: 'A', pros: [], cons: [], score: 80 }],
        'a',
        'Reason',
        80
      );

      // Add thinking
      tracker.recordThinking(
        'Topic',
        [{ step: 1, description: 'Step' }],
        'Conclusion',
        75
      );

      const report = analyzer.generateSessionReport();

      expect(report.sessionId).toBeDefined();
      expect(report.totalActions).toBe(2);
      expect(report.totalDecisions).toBe(1);
      expect(report.totalThinkings).toBe(1);
      expect(report.successRate).toBe(100);
      expect(report.overallEfficiency).toBeGreaterThan(0);
      expect(report.overallQuality).toBeGreaterThan(0);
    });

    it('should calculate success rate', () => {
      const id1 = tracker.recordAction(AIActionType.TOOL_CALL, 'C1', {});
      const id2 = tracker.recordAction(AIActionType.TOOL_CALL, 'C2', {});
      const id3 = tracker.recordAction(AIActionType.TOOL_CALL, 'C3', {});

      tracker.updateActionResult(id1, true);
      tracker.updateActionResult(id2, true);
      tracker.updateActionResult(id3, false);

      const report = analyzer.generateSessionReport();
      expect(report.successRate).toBeCloseTo(66.67, 1);
    });

    it('should identify failed actions', () => {
      const id1 = tracker.recordAction(AIActionType.FILE_READ, 'R1', {});
      const id2 = tracker.recordAction(AIActionType.FILE_READ, 'R2', {});

      tracker.updateActionResult(id1, true);
      tracker.updateActionResult(id2, false, undefined, 'Error');

      const report = analyzer.generateSessionReport();
      expect(report.failedActions.length).toBe(1);
      expect(report.failedActions[0].success).toBe(false);
    });

    it('should generate insights', () => {
      const id1 = tracker.recordAction(AIActionType.CODE_EDIT, 'E1', {});
      tracker.updateActionResult(id1, true);

      const report = analyzer.generateSessionReport();
      expect(report.insights.length).toBeGreaterThan(0);
    });

    it('should generate recommendations', () => {
      const id1 = tracker.recordAction(AIActionType.TOOL_CALL, 'C1', {});
      tracker.updateActionResult(id1, false, undefined, 'Failed');

      const report = analyzer.generateSessionReport();
      expect(report.recommendations.length).toBeGreaterThan(0);
    });
  });

  describe('getActionTimeline', () => {
    it('should return actions in chronological order', () => {
      const id1 = tracker.recordAction(AIActionType.THINKING, 'T1', {});
      const id2 = tracker.recordAction(AIActionType.ANALYSIS, 'A1', {});
      const id3 = tracker.recordAction(AIActionType.PLANNING, 'P1', {});

      const timeline = analyzer.getActionTimeline();
      expect(timeline.length).toBe(3);
      expect(timeline[0].actionId).toBe(id1);
      expect(timeline[1].actionId).toBe(id2);
      expect(timeline[2].actionId).toBe(id3);
    });
  });

  describe('getActionDependencies', () => {
    it('should identify action dependencies', () => {
      const id1 = tracker.recordAction(AIActionType.THINKING, 'T1', {});
      const id2 = tracker.recordAction(AIActionType.ANALYSIS, 'A1', {});

      const actions = tracker.getActions();
      actions[1].parentActionId = id1;

      const dependencies = analyzer.getActionDependencies();
      expect(dependencies.has(id2)).toBe(true);
      expect(dependencies.get(id2)).toContain(id1);
    });
  });

  describe('efficiency calculation', () => {
    it('should calculate high efficiency for fast successful actions', () => {
      const actionId = tracker.recordAction(AIActionType.CODE_EDIT, 'Edit', {});
      tracker.updateActionResult(actionId, true, {}, undefined, 100);

      const actions = tracker.getActions();
      const analysis = analyzer.analyzeAction(actions[0]);
      expect(analysis.efficiency).toBeGreaterThan(70);
    });

    it('should calculate low efficiency for slow failed actions', () => {
      const actionId = tracker.recordAction(AIActionType.FILE_READ, 'Read', {});
      tracker.updateActionResult(actionId, false, undefined, 'Error', 5000);

      const actions = tracker.getActions();
      const analysis = analyzer.analyzeAction(actions[0]);
      expect(analysis.efficiency).toBeLessThan(50);
    });
  });

  describe('risk assessment', () => {
    it('should assess decision risk levels', () => {
      // High risk decision
      tracker.recordDecision(
        'Q1?',
        [{ id: 'a', description: 'A', pros: [], cons: [], score: 50 }],
        'a',
        'Reason',
        30
      );

      // Low risk decision
      tracker.recordDecision(
        'Q2?',
        [{ id: 'b', description: 'B', pros: [], cons: [], score: 95 }],
        'b',
        'Reason',
        95
      );

      const report = analyzer.generateSessionReport();
      expect(report.riskAssessment.highRisk).toBe(1);
      expect(report.riskAssessment.lowRisk).toBe(1);
    });
  });
});
