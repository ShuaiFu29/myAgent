/**
 * AI 行为追踪器单元测试
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  AIBehaviorTracker,
  AIActionType,
  ActionPriority,
} from '../../../src/core/ai-behavior-tracker';

describe('AIBehaviorTracker', () => {
  let tracker: AIBehaviorTracker;

  beforeEach(() => {
    tracker = new AIBehaviorTracker();
  });

  describe('recordAction', () => {
    it('should record an action', () => {
      const actionId = tracker.recordAction(
        AIActionType.CODE_EDIT,
        'Edit file',
        { file: 'test.ts' }
      );

      expect(actionId).toBeDefined();
      expect(actionId).toMatch(/^action-/);
    });

    it('should record action with priority', () => {
      const actionId = tracker.recordAction(
        AIActionType.TOOL_CALL,
        'Call tool',
        { tool: 'git' },
        ActionPriority.HIGH
      );

      const actions = tracker.getActions();
      const action = actions.find(a => a.id === actionId);
      expect(action?.priority).toBe(ActionPriority.HIGH);
    });

    it('should add action to sequence', () => {
      const id1 = tracker.recordAction(AIActionType.THINKING, 'Think', {});
      const id2 = tracker.recordAction(AIActionType.ANALYSIS, 'Analyze', {});

      const sequence = tracker.getActionSequence();
      expect(sequence).toContain(id1);
      expect(sequence).toContain(id2);
      expect(sequence.indexOf(id1)).toBeLessThan(sequence.indexOf(id2));
    });
  });

  describe('updateActionResult', () => {
    it('should update action result', () => {
      const actionId = tracker.recordAction(AIActionType.CODE_EDIT, 'Edit', {});
      tracker.updateActionResult(actionId, true, { lines: 10 }, undefined, 500);

      const actions = tracker.getActions();
      const action = actions.find(a => a.id === actionId);
      expect(action?.success).toBe(true);
      expect(action?.result).toEqual({ lines: 10 });
      expect(action?.duration).toBe(500);
    });

    it('should update action error', () => {
      const actionId = tracker.recordAction(AIActionType.FILE_READ, 'Read', {});
      tracker.updateActionResult(actionId, false, undefined, 'File not found');

      const actions = tracker.getActions();
      const action = actions.find(a => a.id === actionId);
      expect(action?.success).toBe(false);
      expect(action?.error).toBe('File not found');
    });
  });

  describe('addActionReasoning', () => {
    it('should add reasoning to action', () => {
      const actionId = tracker.recordAction(AIActionType.DECISION, 'Decide', {});
      tracker.addActionReasoning(
        actionId,
        'Because it is the best option',
        ['Option A', 'Option B']
      );

      const actions = tracker.getActions();
      const action = actions.find(a => a.id === actionId);
      expect(action?.reasoning).toBe('Because it is the best option');
      expect(action?.alternatives).toEqual(['Option A', 'Option B']);
    });
  });

  describe('recordDecision', () => {
    it('should record a decision', () => {
      const decisionId = tracker.recordDecision(
        'Which approach to use?',
        [
          {
            id: 'opt1',
            description: 'Approach A',
            pros: ['Fast'],
            cons: ['Complex'],
            score: 80,
          },
          {
            id: 'opt2',
            description: 'Approach B',
            pros: ['Simple'],
            cons: ['Slow'],
            score: 60,
          },
        ],
        'opt1',
        'Approach A is faster',
        85
      );

      expect(decisionId).toBeDefined();
      expect(decisionId).toMatch(/^decision-/);
    });

    it('should store decision with confidence', () => {
      const decisionId = tracker.recordDecision(
        'Test?',
        [{ id: 'a', description: 'A', pros: [], cons: [], score: 100 }],
        'a',
        'Reason',
        90
      );

      const decisions = tracker.getDecisions();
      const decision = decisions.find(d => d.id === decisionId);
      expect(decision?.confidence).toBe(90);
    });
  });

  describe('recordThinking', () => {
    it('should record thinking process', () => {
      const thinkingId = tracker.recordThinking(
        'How to solve this?',
        [
          { step: 1, description: 'Analyze', conclusion: 'Problem is X' },
          { step: 2, description: 'Plan', conclusion: 'Solution is Y' },
        ],
        'Solution is Y',
        80
      );

      expect(thinkingId).toBeDefined();
      expect(thinkingId).toMatch(/^thinking-/);
    });

    it('should store thinking with steps', () => {
      const thinkingId = tracker.recordThinking(
        'Test',
        [
          { step: 1, description: 'Step 1' },
          { step: 2, description: 'Step 2' },
        ],
        'Conclusion',
        75
      );

      const thinkings = tracker.getThinkings();
      const thinking = thinkings.find(t => t.id === thinkingId);
      expect(thinking?.steps.length).toBe(2);
    });
  });

  describe('getActionsByType', () => {
    it('should filter actions by type', () => {
      tracker.recordAction(AIActionType.CODE_EDIT, 'Edit', {});
      tracker.recordAction(AIActionType.CODE_EDIT, 'Edit 2', {});
      tracker.recordAction(AIActionType.FILE_READ, 'Read', {});

      const codeEdits = tracker.getActionsByType(AIActionType.CODE_EDIT);
      expect(codeEdits.length).toBe(2);
      expect(codeEdits.every(a => a.type === AIActionType.CODE_EDIT)).toBe(true);
    });
  });

  describe('getActionsByPriority', () => {
    it('should filter actions by priority', () => {
      tracker.recordAction(AIActionType.THINKING, 'T1', {}, ActionPriority.HIGH);
      tracker.recordAction(AIActionType.THINKING, 'T2', {}, ActionPriority.LOW);
      tracker.recordAction(AIActionType.THINKING, 'T3', {}, ActionPriority.HIGH);

      const highPriority = tracker.getActionsByPriority(ActionPriority.HIGH);
      expect(highPriority.length).toBe(2);
    });
  });

  describe('getFailedActions', () => {
    it('should return only failed actions', () => {
      const id1 = tracker.recordAction(AIActionType.TOOL_CALL, 'Call 1', {});
      const id2 = tracker.recordAction(AIActionType.TOOL_CALL, 'Call 2', {});

      tracker.updateActionResult(id1, true);
      tracker.updateActionResult(id2, false, undefined, 'Error');

      const failed = tracker.getFailedActions();
      expect(failed.length).toBe(1);
      expect(failed[0].id).toBe(id2);
    });
  });

  describe('getSessionStats', () => {
    it('should return session statistics', () => {
      tracker.recordAction(AIActionType.THINKING, 'T1', {});
      tracker.recordAction(AIActionType.ANALYSIS, 'A1', {});
      tracker.recordDecision('Q?', [], 'opt', 'R', 80);

      const stats = tracker.getSessionStats();
      expect(stats.totalActions).toBe(2);
      expect(stats.totalDecisions).toBe(1);
      expect(stats.sessionId).toBeDefined();
    });

    it('should count action types', () => {
      tracker.recordAction(AIActionType.CODE_EDIT, 'E1', {});
      tracker.recordAction(AIActionType.CODE_EDIT, 'E2', {});
      tracker.recordAction(AIActionType.FILE_READ, 'R1', {});

      const stats = tracker.getSessionStats();
      expect(stats.actionsByType[AIActionType.CODE_EDIT]).toBe(2);
      expect(stats.actionsByType[AIActionType.FILE_READ]).toBe(1);
    });

    it('should calculate success rate', () => {
      const id1 = tracker.recordAction(AIActionType.TOOL_CALL, 'C1', {});
      const id2 = tracker.recordAction(AIActionType.TOOL_CALL, 'C2', {});

      tracker.updateActionResult(id1, true);
      tracker.updateActionResult(id2, true);

      const stats = tracker.getSessionStats();
      expect(stats.successfulActions).toBe(2);
      expect(stats.failedActions).toBe(0);
    });
  });

  describe('exportSessionData', () => {
    it('should export all session data', () => {
      const id1 = tracker.recordAction(AIActionType.THINKING, 'T1', {});
      const decisionId = tracker.recordDecision('Q?', [], 'opt', 'R', 80);
      const thinkingId = tracker.recordThinking('Topic', [], 'Conclusion', 75);

      const exported = tracker.exportSessionData();
      expect(exported.sessionId).toBeDefined();
      expect(exported.actions.length).toBe(1);
      expect(exported.decisions.length).toBe(1);
      expect(exported.thinkings.length).toBe(1);
      expect(exported.actionSequence).toContain(id1);
    });
  });

  describe('clear', () => {
    it('should clear all records', () => {
      tracker.recordAction(AIActionType.THINKING, 'T1', {});
      tracker.recordDecision('Q?', [], 'opt', 'R', 80);

      tracker.clear();

      expect(tracker.getActions().length).toBe(0);
      expect(tracker.getDecisions().length).toBe(0);
      expect(tracker.getActionSequence().length).toBe(0);
    });
  });

  describe('session management', () => {
    it('should have unique session IDs', () => {
      const tracker1 = new AIBehaviorTracker();
      const tracker2 = new AIBehaviorTracker();

      expect(tracker1.getSessionId()).not.toBe(tracker2.getSessionId());
    });

    it('should allow custom session ID', () => {
      const customId = 'custom-session-123';
      const tracker = new AIBehaviorTracker(customId);

      expect(tracker.getSessionId()).toBe(customId);
    });
  });
});
