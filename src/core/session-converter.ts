/**
 * 会话数据格式转换器
 * 用于在 SessionPersistence 和 SessionDatabase 格式之间转换
 */

import type { Session } from './types.js';
import type { PersistedSession } from './session-persistence.js';

export class SessionConverter {
  /**
   * 将 SessionPersistence 格式转换为 Session 格式
   */
  static fromPersistenceFormat(data: PersistedSession): Session {
    return {
      id: data.metadata.id,
      title: data.metadata.name,
      description: '',
      messages: data.messages,
      metadata: {
        createdAt: new Date(data.metadata.createdAt).toISOString(),
        updatedAt: new Date(data.metadata.updatedAt).toISOString(),
        tags: [],
        archived: false,
        starred: false,
      },
      stats: {
        messageCount: data.metadata.messageCount,
        tokenCount: 0,
        duration: 0,
      },
    };
  }

  /**
   * 将 Session 格式转换为 SessionPersistence 格式
   */
  static toPersistenceFormat(session: Session): PersistedSession {
    return {
      metadata: {
        id: session.id,
        name: session.title,
        createdAt: new Date(session.metadata.createdAt).getTime(),
        updatedAt: new Date(session.metadata.updatedAt).getTime(),
        messageCount: session.messages.length,
      },
      messages: session.messages,
    };
  }
}
