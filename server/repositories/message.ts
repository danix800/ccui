import { messageIndexDb, type IndexStatus } from '@server/database/sessions';
import { BaseRepository } from '@server/repositories/base';

import type { QueryOptions } from '@server/repositories/base';
import type { UnknownRecord } from '@shared/models/core/common';

// Message-related types
export interface MessageIndexEntry {
  id?: string;
  session_id: string;
  project_path: string;
  message_id: string;
  role: string;
  content: string;
  indexed_at?: string;
}

export interface MessageQueryOptions extends QueryOptions {
  projectPath?: string;
  sessionId?: string;
  role?: string;
}

export interface MessageCreateData {
  sessionId: string;
  projectPath: string;
  message: {
    id: string;
    role: string;
    content: string;
  } & UnknownRecord;
}

export interface SearchResult {
  results: MessageIndexEntry[];
  total: number;
  query?: string;
  options?: MessageQueryOptions;
  limit?: number;
  offset?: number;
  message?: string;
}

export interface SearchOptions extends MessageQueryOptions {
  projectPath?: string;
  sessionId?: string;
  role?: string;
  limit?: number;
  offset?: number;
}

export interface IndexStats {
  totalMessages: number;
  totalSessions: number;
  totalProjects?: number;
  indexingStatus?: Array<{ status: string; count: number }>;
  indexSize?: number;
}

/**
 * Message Repository
 *
 * Provides data access abstraction for message-related operations.
 * Wraps the existing messageIndexDb functionality for message indexing and search.
 */
class MessageRepository extends BaseRepository<MessageIndexEntry, string> {
  constructor() {
    super('message_index');
  }

  /**
   * Find a message by session and message ID
   * Note: The current messageIndexDb doesn't have a direct findById for individual messages.
   * This would require querying the session storage directly.
   * @param messageId - The message ID
   * @returns The message or null if not found
   */
  async findById(_messageId: string): Promise<MessageIndexEntry | null> {
    // The current system doesn't support direct message lookup by ID alone
    // since messages are stored by session ID. This method would need session context.
    throw new Error('findById requires session context. Use findBySessionAndId instead.');
  }

  /**
   * Find messages with optional filtering
   * @param options - Query options
   * @returns Array of messages
   */
  async findAll(options: MessageQueryOptions = {}): Promise<MessageIndexEntry[]> {
    try {
      // This implementation would require extending messageIndexDb to support general queries
      // For now, we'll delegate to the search functionality
      const { projectPath, sessionId, role, limit = 50, offset = 0 } = options;

      // If no search criteria, return empty array (avoid returning all messages)
      if (!projectPath && !sessionId) {
        return [];
      }

      // Use search with wildcard to get all messages for the context
      const searchOptions: SearchOptions = {
        projectPath,
        sessionId,
        role,
        limit,
        offset,
      };

      // Since the current messageIndexDb only supports FTS search,
      // we'll use a wildcard search to get all messages
      const result = await this.search('*', searchOptions);
      return result.results || [];
    } catch (error) {
      throw new Error(`Failed to find messages: ${(error as Error).message}`);
    }
  }

  /**
   * Index a single message (equivalent to create)
   * @param data - Message data
   * @returns The indexed message info
   */
  async create(data: Partial<MessageIndexEntry> | MessageCreateData): Promise<MessageIndexEntry> {
    try {
      // Handle MessageCreateData format
      const createData = data as MessageCreateData;
      const { sessionId, projectPath, message } = createData;

      if (!sessionId || !projectPath || !message) {
        throw new Error('sessionId, projectPath, and message are required');
      }

      const success = messageIndexDb.indexMessage(sessionId, projectPath, message);

      if (!success) {
        throw new Error('Failed to index message');
      }

      return {
        session_id: sessionId,
        project_path: projectPath,
        message_id: message.id,
        role: message.role,
        content: message.content,
      };
    } catch (error) {
      throw new Error(`Failed to create message: ${(error as Error).message}`);
    }
  }

  /**
   * Update message - Not supported by current implementation
   * @param messageId - The message ID
   * @param data - Data to update
   * @returns False (not supported)
   */
  async update(_messageId: string, _data: Partial<MessageIndexEntry>): Promise<boolean> {
    // Message updates are not supported in the current implementation
    // Messages are typically immutable once indexed
    return false;
  }

  /**
   * Delete message - Not directly supported, use deleteBySession
   * @param messageId - The message ID
   * @returns False (not supported without session context)
   */
  async delete(_messageId: string): Promise<boolean> {
    // Individual message deletion is not supported
    // Only session-level deletion is available
    throw new Error('Individual message deletion not supported. Use deleteBySession instead.');
  }

  /**
   * Count messages with optional filtering
   * @param options - Query options
   * @returns Number of messages
   */
  async count(options: MessageQueryOptions = {}): Promise<number> {
    try {
      const { projectPath, sessionId } = options;

      if (!projectPath && !sessionId) {
        // Get total count
        const stats = messageIndexDb.getIndexStats();
        return stats.totalMessages;
      }

      // For specific filtering, we need to use search
      const result = await this.search('*', { ...options, limit: 0 });
      return result.total || 0;
    } catch (error) {
      throw new Error(`Failed to count messages: ${(error as Error).message}`);
    }
  }

  /**
   * Index multiple messages in a batch
   * @param sessionId - The session ID
   * @param projectPath - The project path
   * @param messages - Array of messages to index
   * @returns Number of messages indexed
   */
  async indexBatch(
    sessionId: string,
    projectPath: string,
    messages: Parameters<typeof messageIndexDb.indexMessages>[2]
  ): Promise<number> {
    try {
      return messageIndexDb.indexMessages(sessionId, projectPath, messages);
    } catch (error) {
      throw new Error(`Failed to index batch: ${(error as Error).message}`);
    }
  }

  /**
   * Search messages with full-text search
   * @param query - Search query
   * @param options - Search options
   * @returns Search results with pagination info
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchResult> {
    try {
      const result = messageIndexDb.search(query, options);

      return {
        results: (result.results ?? []).map((row) => ({
          id: String(row.id),
          session_id: row.session_id,
          project_path: row.project_path,
          message_id: row.message_id,
          role: row.role,
          content: row.content,
        })),
        total: result.total,
        query,
        options,
        limit: result.limit,
        offset: result.offset,
        message: result.message,
      };
    } catch (error) {
      throw new Error(`Failed to search messages: ${(error as Error).message}`);
    }
  }

  /**
   * Delete all messages for a session
   * @param sessionId - The session ID
   * @returns True if deleted
   */
  async deleteBySession(sessionId: string): Promise<boolean> {
    try {
      return messageIndexDb.deleteSessionIndex(sessionId);
    } catch (error) {
      throw new Error(`Failed to delete session messages: ${(error as Error).message}`);
    }
  }

  /**
   * Get indexing statistics
   * @returns Indexing stats
   */
  async getStats(): Promise<IndexStats> {
    try {
      return messageIndexDb.getIndexStats();
    } catch (error) {
      throw new Error(`Failed to get message stats: ${(error as Error).message}`);
    }
  }

  /**
   * Update index status for a session
   * @param projectPath - The project path
   * @param sessionId - The session ID
   * @param status - The status to set
   * @param options - Additional options
   * @returns True if updated
   */
  async updateIndexStatus(
    projectPath: string,
    sessionId: string,
    status: string,
    options: UnknownRecord = {}
  ): Promise<boolean> {
    try {
      return messageIndexDb.updateIndexStatus(projectPath, sessionId, status, options);
    } catch (error) {
      throw new Error(`Failed to update index status: ${(error as Error).message}`);
    }
  }

  /**
   * Get index status for a session
   * @param projectPath - The project path
   * @param sessionId - The session ID
   * @returns Index status or null
   */
  async getIndexStatus(projectPath: string, sessionId: string): Promise<IndexStatus | null> {
    try {
      return messageIndexDb.getIndexStatus(projectPath, sessionId);
    } catch (error) {
      throw new Error(`Failed to get index status: ${(error as Error).message}`);
    }
  }
}

export default new MessageRepository();
