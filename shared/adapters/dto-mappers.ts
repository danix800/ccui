import type {
  SessionMetadata as DbSessionMetadata,
  SessionMetadataWithParsedPolicy as DbSessionWithPolicy,
  Message as DbMessage,
  SearchResult as DbSearchResult,
} from '../../server/database/sessions.js';
import type {
  Session,
  SessionMetadata,
  PermissionPolicy,
  Message,
  ContentBlock,
  IndexedMessage,
  SearchResult,
} from '../models/index.js';

// ============================================================================
// SESSION MAPPINGS
// ============================================================================

/**
 * Map database session metadata to domain SessionMetadata
 */
export function dbToSessionMetadata(dbSession: DbSessionMetadata): SessionMetadata {
  return {
    session_id: dbSession.session_id,
    project_path: dbSession.project_path,
    permission_policy: dbSession.permission_policy ? JSON.parse(dbSession.permission_policy) : null,
    model: dbSession.model ?? null,
    created_at: dbSession.created_at,
    updated_at: dbSession.updated_at,
  };
}

/**
 * Map database session with parsed policy to domain Session
 */
export function dbToSession(dbSession: DbSessionWithPolicy): Session {
  return {
    session_id: dbSession.session_id,
    project_path: dbSession.project_path,
    permission_policy: dbSession.permission_policy
      ? { mode: 'normal', ...dbSession.permission_policy }
      : null,
    model: dbSession.model ?? null,
    created_at: dbSession.created_at,
    updated_at: dbSession.updated_at,
    // Additional fields would be populated from other sources
    status: 'active', // Would come from runtime state
  };
}

/**
 * Map domain PermissionPolicy to database JSON string
 */
export function permissionPolicyToDb(policy: PermissionPolicy | null): string | null {
  return policy ? JSON.stringify(policy) : null;
}

// ============================================================================
// MESSAGE MAPPINGS
// ============================================================================

/**
 * Parse message content from various formats
 */
function parseMessageContent(content: string | any[]): string | ContentBlock[] {
  if (typeof content === 'string') {
    try {
      // Try to parse as JSON array
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      return content;
    } catch {
      // If not JSON, return as string
      return content;
    }
  }
  return content;
}

/**
 * Map database message to domain Message
 */
export function dbToMessage(dbMessage: DbMessage, sessionId: string, projectPath: string): Message {
  return {
    id: dbMessage.id,
    session_id: sessionId,
    project_path: projectPath,
    role: dbMessage.role,
    content: parseMessageContent(dbMessage.content),
    tool_calls: dbMessage.tool_calls
      ? typeof dbMessage.tool_calls === 'string'
        ? JSON.parse(dbMessage.tool_calls)
        : dbMessage.tool_calls
      : null,
    created_at: dbMessage.created_at || new Date().toISOString(),
  };
}

/**
 * Map domain Message to database format
 */
export function messageToDb(message: Message): DbMessage {
  // Extract text content for indexing
  let textContent = '';
  if (typeof message.content === 'string') {
    textContent = message.content;
  } else if (Array.isArray(message.content)) {
    textContent = message.content
      .filter((block): block is ContentBlock => block.type === 'text' && !!block.text)
      .map((block) => block.text)
      .join('\n');
  }

  return {
    id: message.id,
    role: message.role,
    content: typeof message.content === 'string' ? message.content : message.content,
    tool_calls: message.tool_calls,
    created_at: message.created_at,
  };
}

/**
 * Map database search result to domain IndexedMessage
 */
export function dbToIndexedMessage(dbResult: DbSearchResult): IndexedMessage {
  const content = parseMessageContent(dbResult.content);

  return {
    id: dbResult.id,
    session_id: dbResult.session_id,
    project_path: dbResult.project_path,
    role: dbResult.role,
    content: content,
    created_at: dbResult.created_at,
    snippet: dbResult.snippet,
    rank: dbResult.rank,
  };
}

/**
 * Map database search results to domain SearchResult
 */
export function dbToSearchResult(dbResponse: {
  results: DbSearchResult[];
  total: number;
  limit: number;
  offset: number;
  message?: string;
}): SearchResult {
  return {
    results: dbResponse.results.map(dbToIndexedMessage),
    total: dbResponse.total,
    limit: dbResponse.limit,
    offset: dbResponse.offset,
    message: dbResponse.message,
  };
}

// ============================================================================
// API RESPONSE MAPPINGS
// ============================================================================

/**
 * Transform API message response to domain Message
 */
export function apiToMessage(apiMessage: any): Message {
  // Handle different API response formats
  if ('claude_message' in apiMessage) {
    // Claude API format
    const cm = apiMessage.claude_message;
    return {
      id: cm.id || apiMessage.id || '',
      session_id: apiMessage.session_id || '',
      project_path: apiMessage.project_path || '',
      role: cm.role || 'assistant',
      content: cm.content,
      created_at: cm.created_at || apiMessage.created_at || new Date().toISOString(),
    };
  }

  // Direct message format
  return {
    id: apiMessage.id,
    session_id: apiMessage.session_id,
    project_path: apiMessage.project_path,
    role: apiMessage.role,
    content: apiMessage.content,
    tool_calls: apiMessage.tool_calls,
    created_at: apiMessage.created_at || new Date().toISOString(),
  };
}

/**
 * Transform a list of API messages
 */
export function apiToMessages(apiMessages: any[]): Message[] {
  return apiMessages.map(apiToMessage);
}
