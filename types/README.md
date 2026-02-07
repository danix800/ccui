# Type Definitions

This directory contains TypeScript type definitions for Claude Code UI, defining the core domain entities and their relationships.

## File Organization

- **`domain.d.ts`** - Core domain types (generated from database schemas and actual data structures)
- **`index.d.ts`** - Central export point for all type definitions
- **`README.md`** - This file

## Quick Import Guide

```typescript
// Import specific types
import type { Session, Message, OrchestrationTask } from '@/types';

// Or import everything
import type * as Types from '@/types';
```

## Core Domains

### 1. **Session** - Claude Code Session Management

Represents a Claude Code session that maintains conversation state and settings.

```typescript
interface SessionMetadata {
  session_id: string;           // Claude Code session ID
  project_path: string;         // Project directory path
  permission_policy?: PermissionPolicy;  // Access control settings
  model?: string;               // AI model used
  created_at: string;
  updated_at: string;
}

interface Session extends SessionMetadata {
  status?: SessionStatus;
  messageCount?: number;
}
```

**Status Values**: PENDING, ACTIVE, PAUSED, COMPLETED, FAILED, CANCELLED

**Database Table**: `session_metadata`

**Usage**:
- Persist session settings across memory restarts
- Recover permission policies after reconnection
- Track session activity and history

### 2. **Project** - Project/Workspace

Represents a project directory that users work on.

```typescript
interface Project {
  id: string;
  name: string;
  path: string;
  type: string;                 // local, git, etc.
  created_at: string;
  last_accessed?: string;
  session_count?: number;
  metadata?: Record<string, any>;
}
```

**Database**: Stored as directories, metadata in `session_metadata` table

**Usage**:
- Organize and track user workspaces
- Associate sessions with projects
- Store project-specific configuration

### 3. **Message** - Chat Messages

Represents messages in conversations between user and AI.

```typescript
interface Message {
  id: string;
  session_id: string;
  project_path: string;
  role: MessageRole;           // 'user', 'assistant', 'system'
  content: string | ContentBlock[];
  tool_calls?: ToolCall[];     // If assistant called tools
  created_at: string;
  indexed_at?: string;
}

enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system'
}
```

**Database Tables**: 
- `message_index` - Full indexed messages with metadata
- `messages_fts` - FTS5 virtual table for full-text search

**Features**:
- Full-text search across messages
- Content can be text or structured (blocks with text, tool uses, etc.)
- Tool calls tracked for debugging/audit

### 4. **ToolCall** - AI Tool Invocations

Represents a tool call made by the AI assistant.

```typescript
interface ToolCall {
  id: string;
  type: 'tool_use';
  name: string;                // Tool name
  input: Record<string, any>;  // Tool parameters
  result?: string | null;      // Execution result
  isError?: boolean;
}
```

**Usage**:
- Track what tools the AI used
- Store tool inputs and outputs
- Audit AI decision-making process

### 5. **Master Messages** - Cross-Session Coordination

Messages for AI Master to coordinate work across multiple sessions.

```typescript
interface MasterMessage {
  id?: number;
  from_session_id: string;
  from_project_path: string;
  type: MasterMessageType;     // issue_found, help_needed, etc.
  priority: Priority;          // low, normal, high, urgent
  summary: string;
  details?: Record<string, any>;
  status: MessageStatus;       // pending, processing, handled, dismissed
  handled_by?: string;         // AI Master session ID
  response?: string;
  created_at: string;
  handled_at?: string;
}

enum MasterMessageType {
  ISSUE_FOUND = 'issue_found',
  HELP_NEEDED = 'help_needed',
  TASK_COMPLETED = 'task_completed',
  STATUS_UPDATE = 'status_update',
  ERROR_REPORT = 'error_report',
  REQUEST = 'request'
}

enum MessageStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  HANDLED = 'handled',
  DISMISSED = 'dismissed'
}
```

**Database Table**: `master_messages`

**Usage**:
- Child sessions report issues to AI Master
- Coordinate between parallel development sessions
- Request help or resources

### 6. **Orchestration Task** - Task Decomposition

Represents tasks decomposed by AI Master for parallel execution.

```typescript
interface OrchestrationTask {
  id: string;                  // UUID
  parent_id?: string;          // For subtasks
  title: string;
  description?: string;
  status: TaskStatus;          // pending, in_progress, completed, failed
  priority: Priority;
  assigned_session_id?: string;
  assigned_project_path?: string;
  phase: number;               // Execution phase
  depends_on?: string[];       // Array of task IDs
  result?: Record<string, any>;
  error?: string;
  created_at: string;
  started_at?: string;
  completed_at?: string;
}

enum TaskStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled'
}
```

**Database Table**: `orchestration_tasks`

**Features**:
- Parent-child task relationships
- Dependency tracking for parallel execution
- Phase-based execution planning
- Per-phase task grouping

## Priority Levels

Consistent across messages and tasks:

```typescript
enum Priority {
  LOW = 'low',
  NORMAL = 'normal',
  HIGH = 'high',
  URGENT = 'urgent'
}
```

Order: URGENT > HIGH > NORMAL > LOW

## Permission Policy

Controls access levels for sessions:

```typescript
interface PermissionPolicy {
  mode: PermissionMode | string;
  [key: string]: any;  // Additional settings
}

enum PermissionMode {
  STRICT = 'strict',      // Limited access
  NORMAL = 'normal',      // Standard access
  BYPASS_ALL = 'bypass_all'  // Full access
}
```

## Database Statistics

Track indexing and operation status:

```typescript
interface IndexStatistics {
  totalMessages: number;
  totalSessions: number;
  totalProjects: number;
  indexingStatus: Array<{
    status: string;
    count: number;
  }>;
}

interface MessageStatistics {
  byStatus?: Array<{ status: string; count: number }>;
  pendingByPriority?: Array<{ priority: string; count: number }>;
}

interface OrchestrationStatistics {
  byStatus?: Array<{ status: string; count: number }>;
  byPhase?: Array<{ phase: number; count: number }>;
  pendingByPriority?: Array<{ priority: string; count: number }>;
}
```

## API Response Types

Standard patterns for API responses:

```typescript
// Standard response
interface APIResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  [key: string]: any;
}

// Paginated response
interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  total: number;
  limit: number;
  offset: number;
  error?: string;
}
```

## Search & Indexing

### Message Indexing

- **Full-text search** via FTS5 virtual table
- **Index status tracking** to monitor progress
- **Batch indexing** for efficient bulk operations

```typescript
interface SearchOptions {
  projectPath?: string;
  sessionId?: string;
  role?: MessageRole;
  limit?: number;
  offset?: number;
}

interface SearchResult {
  results: IndexedMessage[];
  total: number;
  limit: number;
  offset: number;
}
```

## Related Repositories

These types are used with the following repositories:

- **SessionRepository** - `server/repositories/session-repository.js`
- **MessageRepository** - `server/repositories/message-repository.js`
- **MasterMessagesRepository** - `server/repositories/master-messages-repository.js`
- **OrchestrationRepository** - `server/repositories/orchestration-repository.js`

## Type Usage Examples

### Creating a Session

```typescript
import type { Session } from '@/types';

const session: Session = {
  session_id: 'sess_123',
  project_path: '/path/to/project',
  permission_policy: { mode: 'normal' },
  model: 'claude-3-opus',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  status: 'active',
  messageCount: 42
};
```

### Handling Messages

```typescript
import type { Message, ToolCall } from '@/types';

const message: Message = {
  id: 'msg_456',
  session_id: 'sess_123',
  project_path: '/path/to/project',
  role: 'assistant',
  content: 'I found the issue...',
  tool_calls: [
    {
      id: 'tc_789',
      type: 'tool_use',
      name: 'bash',
      input: { command: 'ls -la' },
      result: 'total 42\n...',
      isError: false
    }
  ],
  created_at: new Date().toISOString()
};
```

### Creating Tasks

```typescript
import type { OrchestrationTask, TaskStatus } from '@/types';

const task: OrchestrationTask = {
  id: 'task_abc',
  title: 'Refactor authentication module',
  description: 'Split auth logic into separate files',
  status: 'pending',
  priority: 'high',
  phase: 1,
  depends_on: [],
  created_at: new Date().toISOString()
};
```

## Future Enhancements

Types in this module can be extended to support:

- WebSocket message types
- State management (Redux/Zustand)
- React hook return types
- API request/response validation with Zod
- GraphQL schema types
- Event types for pub/sub systems

## Contributing

When adding new domains:

1. Define the interface/enum
2. Add documentation comment
3. Link to related database tables
4. Provide usage examples
5. Update this README

See `REFACTORING-GUIDE.md` for architectural guidelines.
