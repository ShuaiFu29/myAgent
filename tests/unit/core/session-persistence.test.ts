import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { homedir } from 'os';
import { SessionPersistence } from '../../../src/core/session-persistence';
import { Message } from '../../../src/core/types';

describe('SessionPersistence', () => {
  let persistence: SessionPersistence;
  let testSessionsDir: string;

  beforeEach(() => {
    // 使用临时目录进行测试
    testSessionsDir = path.join(homedir(), '.my-claude-code-test', 'sessions');
    
    // 清理测试目录
    if (fs.existsSync(testSessionsDir)) {
      fs.rmSync(testSessionsDir, { recursive: true });
    }

    // 创建持久化实例，传入自定义目录
    persistence = new SessionPersistence(10, testSessionsDir);
  });

  afterEach(() => {
    // 清理测试目录
    if (fs.existsSync(testSessionsDir)) {
      fs.rmSync(testSessionsDir, { recursive: true });
    }
    vi.restoreAllMocks();
  });

  const createTestMessages = (count: number): Message[] => {
    return Array.from({ length: count }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Message ${i + 1}`
    }));
  };

  describe('saveSession and loadSession', () => {
    it('should save and load a session', () => {
      const messages = createTestMessages(3);
      const sessionId = persistence.saveSession(messages, 'Test Session');

      const loaded = persistence.loadSession(sessionId);
      expect(loaded).not.toBeNull();
      expect(loaded?.metadata.name).toBe('Test Session');
      expect(loaded?.messages).toEqual(messages);
    });

    it('should generate unique session IDs', () => {
      const messages = createTestMessages(1);
      const id1 = persistence.saveSession(messages);
      const id2 = persistence.saveSession(messages);

      expect(id1).not.toBe(id2);
    });

    it('should preserve session ID if provided', () => {
      const messages = createTestMessages(1);
      const customId = 'custom-session-id';
      const id = persistence.saveSession(messages, 'Test', undefined, customId);

      expect(id).toBe(customId);
    });

    it('should return null for non-existent session', () => {
      const loaded = persistence.loadSession('non-existent-id');
      expect(loaded).toBeNull();
    });

    it('should update session metadata on save', async () => {
      const messages = createTestMessages(2);
      const id = persistence.saveSession(messages, 'Session 1');
      
      const loaded1 = persistence.loadSession(id);
      const createdAt = loaded1?.metadata.createdAt;

      // Wait a bit and update
      await new Promise(resolve => setTimeout(resolve, 10));
      const newMessages = createTestMessages(5);
      persistence.saveSession(newMessages, 'Session 1 Updated', undefined, id);

      const loaded2 = persistence.loadSession(id);
      expect(loaded2?.metadata.createdAt).toBe(createdAt);
      expect(loaded2?.metadata.updatedAt).toBeGreaterThan(createdAt!);
      expect(loaded2?.metadata.messageCount).toBe(5);
    });
  });

  describe('getSessionMetadata', () => {
    it('should return session metadata', () => {
      const messages = createTestMessages(3);
      const sessionId = persistence.saveSession(messages, 'Test Session', '/path/to/project');

      const metadata = persistence.getSessionMetadata(sessionId);
      expect(metadata).not.toBeNull();
      expect(metadata?.name).toBe('Test Session');
      expect(metadata?.projectPath).toBe('/path/to/project');
      expect(metadata?.messageCount).toBe(3);
    });

    it('should return null for non-existent session', () => {
      const metadata = persistence.getSessionMetadata('non-existent');
      expect(metadata).toBeNull();
    });
  });

  describe('listSessions', () => {
    it('should list all sessions sorted by update time', async () => {
      const messages = createTestMessages(1);
      
      const id1 = persistence.saveSession(messages, 'Session 1');
      await new Promise(resolve => setTimeout(resolve, 10));
      const id2 = persistence.saveSession(messages, 'Session 2');
      await new Promise(resolve => setTimeout(resolve, 10));
      const id3 = persistence.saveSession(messages, 'Session 3');

      const sessions = persistence.listSessions();
      expect(sessions).toHaveLength(3);
      expect(sessions[0].id).toBe(id3); // Most recent first
      expect(sessions[2].id).toBe(id1); // Oldest last
    });

    it('should return empty array when no sessions exist', () => {
      const sessions = persistence.listSessions();
      expect(sessions).toEqual([]);
    });
  });

  describe('deleteSession', () => {
    it('should delete a session', () => {
      const messages = createTestMessages(1);
      const sessionId = persistence.saveSession(messages);

      expect(persistence.loadSession(sessionId)).not.toBeNull();
      
      const deleted = persistence.deleteSession(sessionId);
      expect(deleted).toBe(true);
      expect(persistence.loadSession(sessionId)).toBeNull();
    });

    it('should return false when deleting non-existent session', () => {
      const deleted = persistence.deleteSession('non-existent');
      expect(deleted).toBe(false);
    });
  });

  describe('getLatestSession', () => {
    it('should return the most recent session', async () => {
      const messages = createTestMessages(1);
      
      persistence.saveSession(messages, 'Session 1');
      await new Promise(resolve => setTimeout(resolve, 10)); // Ensure different timestamps
      const id2 = persistence.saveSession(messages, 'Session 2');

      const latest = persistence.getLatestSession();
      expect(latest?.metadata.id).toBe(id2);
    });

    it('should return null when no sessions exist', () => {
      const latest = persistence.getLatestSession();
      expect(latest).toBeNull();
    });
  });

  describe('searchSessions', () => {
    it('should search sessions by name', () => {
      const messages = createTestMessages(1);
      
      persistence.saveSession(messages, 'Python Project');
      persistence.saveSession(messages, 'JavaScript Project');
      persistence.saveSession(messages, 'TypeScript Project');

      const results = persistence.searchSessions('python');
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('Python Project');
    });

    it('should search sessions by project path', () => {
      const messages = createTestMessages(1);
      
      persistence.saveSession(messages, 'Session 1', '/home/user/project1');
      persistence.saveSession(messages, 'Session 2', '/home/user/project2');

      const results = persistence.searchSessions('project1');
      expect(results).toHaveLength(1);
      expect(results[0].projectPath).toBe('/home/user/project1');
    });

    it('should return empty array for no matches', () => {
      const messages = createTestMessages(1);
      persistence.saveSession(messages, 'Test Session');

      const results = persistence.searchSessions('nonexistent');
      expect(results).toHaveLength(0);
    });
  });

  describe('exportSession and importSession', () => {
    it('should export and import a session', () => {
      const messages = createTestMessages(3);
      const originalId = persistence.saveSession(messages, 'Original Session');

      const exported = persistence.exportSession(originalId);
      expect(exported).not.toBeNull();

      const importedId = persistence.importSession(exported!);
      expect(importedId).not.toBeNull();

      const imported = persistence.loadSession(importedId!);
      expect(imported?.metadata.name).toBe('Original Session');
      expect(imported?.messages).toEqual(messages);
    });

    it('should return null for invalid JSON', () => {
      const importedId = persistence.importSession('invalid json');
      expect(importedId).toBeNull();
    });

    it('should return null for invalid session format', () => {
      const invalidSession = JSON.stringify({ invalid: 'format' });
      const importedId = persistence.importSession(invalidSession);
      expect(importedId).toBeNull();
    });

    it('should use custom session ID when importing', () => {
      const messages = createTestMessages(1);
      const originalId = persistence.saveSession(messages);
      const exported = persistence.exportSession(originalId)!;

      const customId = 'custom-import-id';
      const importedId = persistence.importSession(exported, customId);
      expect(importedId).toBe(customId);
    });
  });

  describe('getStats', () => {
    it('should return correct statistics', async () => {
      const messages1 = createTestMessages(3);
      const messages2 = createTestMessages(5);
      const messages3 = createTestMessages(2);

      persistence.saveSession(messages1, 'Session 1');
      await new Promise(resolve => setTimeout(resolve, 10));
      persistence.saveSession(messages2, 'Session 2');
      await new Promise(resolve => setTimeout(resolve, 10));
      persistence.saveSession(messages3, 'Session 3');

      const stats = persistence.getStats();
      expect(stats.totalSessions).toBe(3);
      expect(stats.totalMessages).toBe(10);
      expect(stats.newestSession?.name).toBe('Session 3');
      expect(stats.oldestSession?.name).toBe('Session 1');
    });

    it('should return zero stats when no sessions exist', () => {
      const stats = persistence.getStats();
      expect(stats.totalSessions).toBe(0);
      expect(stats.totalMessages).toBe(0);
      expect(stats.newestSession).toBeNull();
      expect(stats.oldestSession).toBeNull();
    });
  });

  describe('clearAllSessions', () => {
    it('should delete all sessions', () => {
      const messages = createTestMessages(1);
      
      persistence.saveSession(messages, 'Session 1');
      persistence.saveSession(messages, 'Session 2');
      persistence.saveSession(messages, 'Session 3');

      const count = persistence.clearAllSessions();
      expect(count).toBe(3);
      expect(persistence.listSessions()).toHaveLength(0);
    });

    it('should return 0 when no sessions exist', () => {
      const count = persistence.clearAllSessions();
      expect(count).toBe(0);
    });
  });

  describe('cleanup old sessions', () => {
    it('should keep only the most recent sessions', async () => {
      const cleanupTestDir = path.join(homedir(), '.my-claude-code-cleanup-test', 'sessions');
      if (fs.existsSync(cleanupTestDir)) {
        fs.rmSync(cleanupTestDir, { recursive: true });
      }
      
      const cleanupPersistence = new SessionPersistence(3, cleanupTestDir); // Max 3 sessions
      const messages = createTestMessages(1);

      const ids = [];
      for (let i = 0; i < 5; i++) {
        ids.push(cleanupPersistence.saveSession(messages, `Session ${i + 1}`));
        await new Promise(resolve => setTimeout(resolve, 10)); // Ensure different timestamps
      }

      const sessions = cleanupPersistence.listSessions();
      expect(sessions).toHaveLength(3);
      
      // Should keep the 3 most recent
      expect(sessions.map(s => s.name)).toEqual(['Session 5', 'Session 4', 'Session 3']);
      
      // Cleanup
      if (fs.existsSync(cleanupTestDir)) {
        fs.rmSync(cleanupTestDir, { recursive: true });
      }
    });
  });

  describe('session with project path', () => {
    it('should save and retrieve project path', () => {
      const messages = createTestMessages(1);
      const projectPath = '/home/user/my-project';
      const sessionId = persistence.saveSession(messages, 'Project Session', projectPath);

      const loaded = persistence.loadSession(sessionId);
      expect(loaded?.metadata.projectPath).toBe(projectPath);
    });
  });
});
