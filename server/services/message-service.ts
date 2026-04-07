/**
 * Message Service
 *
 * Business logic layer for message management.
 * Handles message retrieval, search, and indexing operations.
 *
 * @module services/message-service
 */

import { messageIndexDb } from '@server/database/sessions';
import { getSessionMessages as getClaudeMessages } from '@server/projects/claude-sessions';
import { getCodexSessionMessages } from '@server/projects/codex-sessions';
import { getProvider } from '@server/providers/index';
import { sessionEntryCache } from '@server/services/session-entry-cache';
import { isPlainRecord } from '@shared/utils/record';

import type {
  DbMessage as IndexedMessage,
  SearchResult as IndexedSearchResult,
} from '@server/database/sessions';

function toServiceMessage(value: unknown): ServiceMessage {
  if (isPlainRecord(value)) return value as ServiceMessage;
  return { content: String(value) };
}

function encodeClaudeProjectNameFromPath(projectPath: string): string {
  return projectPath.replace(/[\\/.\s~_]/g, '-');
}

interface MessageOptions {
  projectName: string;
  projectPath?: string;
  limit?: number | null;
  offset?: number;
  provider?: string;
}

interface MessageResult {
  messages: ServiceMessage[];
  total: number;
  hasMore: boolean;
  offset?: number;
  limit?: number | null;
}

interface SearchOptions {
  projectPath?: string | null;
  sessionId?: string | null;
  role?: string | null;
  limit?: number;
  offset?: number;
}

interface SearchResult {
  messages: IndexedSearchResult[];
  total: number;
  hasMore: boolean;
  offset: number;
  limit: number;
}

interface IndexStatusOptions {
  lastMessageId?: string;
  messageCount?: number;
  error?: string;
}

interface CacheEntry {
  data: MessageResult;
  timestamp: number;
}

interface IndexStatus {
  status: string;
  last_message_id?: string;
  message_count?: number;
}

interface IndexStats {
  totalMessages: number;
  totalSessions: number;
  totalProjects: number;
  indexingStatus: Array<{ status: string; count: number }>;
}

interface ServiceMessage {
  uuid?: string;
  id?: string;
  sessionId?: string;
  type?: string;
  message?: {
    role?: string;
    content?: string | Array<{ type: string; text: string }>;
  };
  timestamp?: string;
  toolName?: string;
  toolInput?: unknown;
  toolCallId?: string;
  output?: unknown;
  content?: string | Array<{ type: string; text: string }>;
}

interface FormattedMessage {
  id: string;
  sessionId?: string;
  type?: string;
  role?: string;
  timestamp?: string;
  content: string;
  toolName?: string;
  toolInput?: unknown;
  toolCallId?: string;
  output?: unknown;
}

/**
 * Message Service class
 * Provides unified message management across all providers
 */
class MessageService {
  private messageCache: Map<string, CacheEntry>;
  private cacheTimeout: number;

  constructor() {
    // Message cache for frequently accessed messages
    this.messageCache = new Map();
    this.cacheTimeout = 10000; // 10 seconds cache TTL
  }

  /**
   * Gets messages for a session
   *
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Messages with pagination info
   */
  async getMessages(sessionId: string, options: MessageOptions): Promise<MessageResult> {
    const { projectName, projectPath, limit = null, offset = 0, provider = 'claude' } = options;

    if (!projectName) {
      throw new Error('projectName is required for message retrieval');
    }

    // Generate cache key
    const cacheKey = `${projectName}:${sessionId}:${limit}:${offset}`;

    // Check cache
    if (this.messageCache.has(cacheKey)) {
      const cached = this.messageCache.get(cacheKey)!;
      if (Date.now() - cached.timestamp < this.cacheTimeout) {
        return cached.data;
      }
    }

    let result: unknown;

    if (provider === 'claude') {
      const normalizedProjectPath =
        typeof projectPath === 'string'
          ? projectPath
              .replace(/^\\\\\?\\/, '')
              .replace(/\\/g, '/')
              .replace(/\/+$/, '')
          : null;
      const claudeProjectName = normalizedProjectPath
        ? encodeClaudeProjectNameFromPath(normalizedProjectPath)
        : projectName;

      result = await getClaudeMessages(claudeProjectName, sessionId, limit, offset);
    } else if (provider === 'codex') {
      // getCodexSessionMessages takes (sessionId, limit, offset)
      result = await getCodexSessionMessages(sessionId, limit, offset);
    } else {
      // Try using the provider interface
      const providerInstance = getProvider(provider);
      result = await providerInstance.getMessages(sessionId, {
        projectPath: projectPath ?? projectName,
        limit: limit ?? undefined,
        offset,
      });
    }

    // Normalize result format
    const normalizedResult = this.normalizeMessageResult(result, limit);

    // Update cache
    this.messageCache.set(cacheKey, {
      data: normalizedResult,
      timestamp: Date.now(),
    });

    return normalizedResult;
  }

  /**
   * Invalidate all cached message entries whose key starts with the given projectName.
   * Called by the projects-watcher when a JSONL file changes, so that subsequent
   * API calls re-read from SessionEntryCache instead of returning stale data.
   */
  invalidateForProject(projectName: string): void {
    for (const key of this.messageCache.keys()) {
      if (key.startsWith(projectName + ':')) {
        this.messageCache.delete(key);
      }
    }
  }

  /**
   * Normalizes message result to a consistent format
   *
   * @param result - Raw result from provider
   * @param limit - Requested limit
   * @returns Normalized result with messages, total, hasMore
   */
  normalizeMessageResult(result: unknown, _limit: number | null): MessageResult {
    // Handle array result (backward compatibility)
    if (Array.isArray(result)) {
      return {
        messages: result.map(toServiceMessage),
        total: result.length,
        hasMore: false,
      };
    }

    if (!isPlainRecord(result)) {
      return {
        messages: [],
        total: 0,
        hasMore: false,
      };
    }

    const messages = Array.isArray(result.messages) ? result.messages.map(toServiceMessage) : [];
    const total = typeof result.total === 'number' ? result.total : messages.length;
    const hasMore = typeof result.hasMore === 'boolean' ? result.hasMore : false;
    const offset = typeof result.offset === 'number' ? result.offset : undefined;
    const limit = typeof result.limit === 'number' ? result.limit : undefined;

    return {
      messages,
      total,
      hasMore,
      offset,
      limit,
    };
  }

  /**
   * Gets the most recent messages for a session
   *
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Recent messages
   */
  async getRecentMessages(
    sessionId: string,
    options: { projectName: string; count?: number; provider?: string }
  ): Promise<ServiceMessage[]> {
    const { projectName, count = 10, provider = 'claude' } = options;

    const result = await this.getMessages(sessionId, {
      projectName,
      limit: count,
      offset: 0,
      provider,
    });

    return result.messages;
  }

  /**
   * Searches messages across sessions
   *
   * @param query - Search query
   * @param options - Search options
   * @returns Search results with pagination
   */
  async searchMessages(query: string, options: SearchOptions = {}): Promise<SearchResult> {
    const { projectPath = null, sessionId = null, role = null, limit = 50, offset = 0 } = options;

    const result = messageIndexDb.search(query, {
      projectPath,
      sessionId,
      role,
      limit,
      offset,
    });

    // Convert SearchResponse to SearchResult format
    return {
      messages: result.results || [],
      total: result.total,
      hasMore: result.offset + result.limit < result.total,
      offset: result.offset,
      limit: result.limit,
    };
  }

  /**
   * Indexes messages for a session
   *
   * @param sessionId - Session identifier
   * @param projectPath - Project path
   * @param messages - Messages to index
   * @returns Number of messages indexed
   */
  indexMessages(sessionId: string, projectPath: string, messages: IndexedMessage[]): number {
    return messageIndexDb.indexMessages(sessionId, projectPath, messages);
  }

  /**
   * Indexes a single message
   *
   * @param sessionId - Session identifier
   * @param projectPath - Project path
   * @param message - Message to index
   * @returns True if indexed successfully
   */
  indexMessage(sessionId: string, projectPath: string, message: IndexedMessage): boolean {
    return messageIndexDb.indexMessage(sessionId, projectPath, message);
  }

  /**
   * Gets message indexing statistics
   *
   * @returns Index statistics
   */
  getIndexStats(): IndexStats {
    return messageIndexDb.getIndexStats();
  }

  /**
   * Gets index status for a session
   *
   * @param projectPath - Project path
   * @param sessionId - Session identifier
   * @returns Index status or null if not indexed
   */
  getIndexStatus(projectPath: string, sessionId: string): IndexStatus | null {
    return messageIndexDb.getIndexStatus(projectPath, sessionId);
  }

  /**
   * Updates index status for a session
   *
   * @param projectPath - Project path
   * @param sessionId - Session identifier
   * @param status - Status ('pending', 'indexing', 'completed', 'error')
   * @param options - Additional status options
   * @returns True if updated successfully
   */
  updateIndexStatus(
    projectPath: string,
    sessionId: string,
    status: string,
    options: IndexStatusOptions = {}
  ): boolean {
    return messageIndexDb.updateIndexStatus(projectPath, sessionId, status, options);
  }

  /**
   * Deletes message index for a session
   *
   * @param sessionId - Session identifier
   * @returns True if deleted successfully
   */
  deleteSessionIndex(sessionId: string): boolean {
    return messageIndexDb.deleteSessionIndex(sessionId);
  }

  /**
   * Extracts text content from a message
   *
   * @param message - Message object
   * @returns Extracted text content
   */
  extractTextContent(message: ServiceMessage): string {
    if (!message || !message.content) {
      return '';
    }

    if (typeof message.content === 'string') {
      return message.content;
    }

    if (Array.isArray(message.content)) {
      return message.content
        .filter((item) => item.type === 'text')
        .map((item) => item.text)
        .join('\n');
    }

    return '';
  }

  /**
   * Formats messages for display
   *
   * @param messages - Raw messages
   * @returns Formatted messages
   */
  formatMessagesForDisplay(messages: ServiceMessage[]): FormattedMessage[] {
    return messages.map((msg) => {
      const formatted: FormattedMessage = {
        id: msg.uuid || msg.id || '',
        sessionId: msg.sessionId,
        type: msg.type,
        role: msg.message?.role,
        timestamp: msg.timestamp,
        content: this.extractTextContent(msg),
      };

      // Add tool information if present
      if (msg.type === 'tool_use' || msg.toolName) {
        formatted.toolName = msg.toolName;
        formatted.toolInput = msg.toolInput;
      }

      if (msg.type === 'tool_result' || msg.output) {
        formatted.toolCallId = msg.toolCallId;
        formatted.output = msg.output;
      }

      return formatted;
    });
  }

  /**
   * Clears the message cache
   */
  clearCache(): void {
    this.messageCache.clear();
  }

  /**
   * Clears cache for a specific session
   *
   * @param sessionId - Session identifier
   */
  clearSessionCache(sessionId: string): void {
    for (const key of this.messageCache.keys()) {
      if (key.includes(`:${sessionId}:`)) {
        this.messageCache.delete(key);
      }
    }
  }
}

// Export singleton instance
const messageService = new MessageService();

// Wire up cache invalidation: when SessionEntryCache detects new data
// (via appendFromStream), invalidate messageService's cache for that project.
sessionEntryCache.onDataChanged((projectName) => {
  messageService.invalidateForProject(projectName);
});

export default messageService;

// Named exports for flexibility
export { MessageService };
