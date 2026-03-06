import { masterMessagesDb } from '@server/database/master-messages';
import { BaseRepository } from '@server/repositories/base';

import type {
  MasterMessageWithParsedDetails,
  MessageStats as DbMessageStats,
} from '@server/database/master-messages';
import type { QueryOptions } from '@server/repositories/base';

// Use the database types directly but extend with additional fields needed by repository
export interface MasterMessage extends MasterMessageWithParsedDetails {
  progress?: number;
  current_step?: string;
  blockers?: string[];
  task_id?: string;
  updated_at?: string;
}
export type MessagePriority = 'low' | 'normal' | 'high' | 'urgent';
export type MessageType =
  | 'issue_found'
  | 'help_needed'
  | 'task_completed'
  | 'progress'
  | 'status_update'
  | 'coordination_request';
export type MessageStatus = 'pending' | 'processing' | 'handled' | 'dismissed';

export interface MasterMessageQueryOptions extends QueryOptions {
  priority?: MessagePriority;
  type?: MessageType;
  status?: MessageStatus;
}

export interface MasterMessageCreateData {
  fromSessionId: string;
  fromProjectPath: string;
  type: MessageType;
  summary: string;
  options?: {
    priority?: MessagePriority;
    details?: unknown;
    suggestedTarget?: string;
    progress?: number;
    currentStep?: string;
    blockers?: string[];
    taskId?: string;
  };
}

export interface MessageStats {
  byStatus: Array<{ status: string; count: number }>;
  pendingByPriority: Array<{ priority: string; count: number }>;
}

/**
 * Master Messages Repository
 *
 * Provides data access abstraction for cross-session coordination messages.
 * Wraps the existing masterMessagesDb functionality.
 */
class MasterMessagesRepository extends BaseRepository<MasterMessage, number> {
  constructor() {
    super('master_messages');
  }

  /**
   * Find a master message by ID
   * @param messageId - The message ID
   * @returns The message or null if not found
   */
  async findById(messageId: number): Promise<MasterMessage | null> {
    try {
      const result = masterMessagesDb.getMessage(messageId);
      return result || null;
    } catch (error) {
      throw new Error(`Failed to find master message ${messageId}: ${(error as Error).message}`);
    }
  }

  /**
   * Find all master messages with optional filtering
   * @param options - Query options
   * @returns Array of master messages
   */
  async findAll(options: MasterMessageQueryOptions = {}): Promise<MasterMessage[]> {
    try {
      const { limit = 50, priority, type, status, offset } = options;

      let messages: MasterMessage[];

      if (status === 'pending' || (!status && !limit && !priority && !type)) {
        // Use the optimized pending messages query
        messages = masterMessagesDb.getPendingMessages({ limit, priority, type });
      } else {
        // For other filters, use recent messages and filter
        messages = masterMessagesDb.getRecentMessages(limit * 2); // Get more to account for filtering

        // Apply status filter if specified
        if (status) {
          messages = messages.filter((msg) => msg.status === status);
        }

        // Apply priority filter if specified
        if (priority) {
          messages = messages.filter((msg) => msg.priority === priority);
        }

        // Apply type filter if specified
        if (type) {
          messages = messages.filter((msg) => msg.type === type);
        }

        // Apply pagination
        if (offset) {
          messages = messages.slice(offset);
        }
        if (limit) {
          messages = messages.slice(0, limit);
        }
      }

      return messages;
    } catch (error) {
      throw new Error(`Failed to find master messages: ${(error as Error).message}`);
    }
  }

  /**
   * Create a new master message
   * @param data - Message data
   * @returns The created message
   */
  async create(data: MasterMessageCreateData): Promise<MasterMessage> {
    try {
      const { fromSessionId, fromProjectPath, type, summary, options = {} } = data;

      if (!fromSessionId || !fromProjectPath || !type || !summary) {
        throw new Error('fromSessionId, fromProjectPath, type, and summary are required');
      }

      const result = masterMessagesDb.createMessage(
        fromSessionId,
        fromProjectPath,
        type,
        summary,
        options
      );

      // Convert CreateMessageResult to MasterMessage by adding required fields
      const createdMessage: MasterMessage = {
        id: typeof result.id === 'bigint' ? Number(result.id) : result.id,
        from_session_id: result.fromSessionId,
        from_project_path: fromProjectPath,
        type: result.type as MessageType,
        summary: result.summary,
        priority: (options.priority || 'normal') as MessagePriority,
        status: 'pending' as MessageStatus,
        details: options.details,
        suggested_target: options.suggestedTarget,
        progress: options.progress,
        current_step: options.currentStep,
        blockers: options.blockers,
        task_id: options.taskId,
        created_at: new Date().toISOString(),
        handled_by: undefined,
        handled_at: undefined,
        response: undefined,
      };

      return createdMessage;
    } catch (error) {
      throw new Error(`Failed to create master message: ${(error as Error).message}`);
    }
  }

  /**
   * Update message status - not directly supported, use specific status methods
   * @param messageId - The message ID
   * @param data - Data to update
   * @returns False (not supported)
   */
  async update(_messageId: number, _data: Partial<MasterMessage>): Promise<boolean> {
    // Master messages don't support general updates
    // Use specific methods like markProcessing, markHandled, etc.
    throw new Error(
      'General updates not supported. Use markProcessing, markHandled, or dismiss methods.'
    );
  }

  /**
   * Delete master message - not supported
   * @param messageId - The message ID
   * @returns False (not supported)
   */
  async delete(_messageId: number): Promise<boolean> {
    // Master messages are typically not deleted, only marked as handled/dismissed
    throw new Error('Master message deletion not supported. Use dismiss method instead.');
  }

  /**
   * Count master messages with optional filtering
   * @param options - Query options
   * @returns Number of messages
   */
  async count(options: MasterMessageQueryOptions = {}): Promise<number> {
    try {
      const { status: _status = 'pending', priority: _priority, type: _type } = options;

      // Get messages and count them (since the DB doesn't have a direct count method)
      const messages = await this.findAll({ ...options, limit: 1000 }); // High limit for counting
      return messages.length;
    } catch (error) {
      throw new Error(`Failed to count master messages: ${(error as Error).message}`);
    }
  }

  /**
   * Find pending messages (optimized query)
   * @param options - Query options
   * @returns Array of pending messages
   */
  async findPending(
    options: Omit<MasterMessageQueryOptions, 'status'> = {}
  ): Promise<MasterMessage[]> {
    try {
      const result: MasterMessage[] = masterMessagesDb.getPendingMessages(options);
      return result;
    } catch (error) {
      throw new Error(`Failed to find pending messages: ${(error as Error).message}`);
    }
  }

  /**
   * Mark a message as being processed
   * @param messageId - The message ID
   * @param handledBy - Session ID of the handler
   * @returns True if marked as processing
   */
  async markProcessing(messageId: number, handledBy: string): Promise<boolean> {
    try {
      return masterMessagesDb.markProcessing(messageId, handledBy);
    } catch (error) {
      throw new Error(
        `Failed to mark message ${messageId} as processing: ${(error as Error).message}`
      );
    }
  }

  /**
   * Mark a message as handled
   * @param messageId - The message ID
   * @param handledBy - Session ID of the handler
   * @param response - Response message
   * @returns True if marked as handled
   */
  async markHandled(messageId: number, handledBy: string, response?: string): Promise<boolean> {
    try {
      return masterMessagesDb.markHandled(messageId, handledBy, response || null);
    } catch (error) {
      throw new Error(
        `Failed to mark message ${messageId} as handled: ${(error as Error).message}`
      );
    }
  }

  /**
   * Dismiss a message (won't be handled)
   * @param messageId - The message ID
   * @param handledBy - Session ID of the dismisser
   * @param response - Dismissal reason
   * @returns True if dismissed
   */
  async dismiss(messageId: number, handledBy: string, response?: string): Promise<boolean> {
    try {
      return masterMessagesDb.dismissMessage(messageId, handledBy, response || null);
    } catch (error) {
      throw new Error(`Failed to dismiss message ${messageId}: ${(error as Error).message}`);
    }
  }

  /**
   * Get message statistics
   * @returns Statistics object
   */
  async getStats(): Promise<MessageStats> {
    try {
      const result: DbMessageStats = masterMessagesDb.getStats();
      return result;
    } catch (error) {
      throw new Error(`Failed to get master message stats: ${(error as Error).message}`);
    }
  }

  /**
   * Get recent messages (for history/audit)
   * @param limit - Maximum number of messages (default: 100)
   * @returns Array of recent messages
   */
  async getRecent(limit: number = 100): Promise<MasterMessage[]> {
    try {
      const result: MasterMessage[] = masterMessagesDb.getRecentMessages(limit);
      return result;
    } catch (error) {
      throw new Error(`Failed to get recent messages: ${(error as Error).message}`);
    }
  }
}

export default new MasterMessagesRepository();
