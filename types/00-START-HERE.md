# Domain Types - START HERE

Welcome to the Claude Code UI domain types! This document helps you get started quickly.

## What is this?

A comprehensive TypeScript type definition system for the Claude Code UI project, extracted from:
- Database schemas
- Actual data structures in use
- API response formats
- Repository interfaces

## Files in this directory

```
types/
├── 00-START-HERE.md      ← You are here!
├── index.d.ts            ← Import point: import type { ... } from '@/types'
├── domain.d.ts           ← Core type definitions (550+ lines)
├── README.md             ← Detailed documentation
└── EXAMPLES.md           ← Code examples and patterns
```

## Quick Start

### 1. Import Types in Your Code

```typescript
// In React components
import type { Session, Message, Project } from '@/types';

// In backend services
import type { OrchestrationTask, MasterMessage } from '@/types';

// Get everything
import type * as Types from '@/types';
```

### 2. Use in TypeScript

```typescript
// Function with types
async function saveSession(
  sessionId: string,
  projectPath: string,
  options: Partial<SessionMetadata>
): Promise<Session> {
  // Implementation
}

// React component with types
interface ChatProps {
  session: Session;
  messages: Message[];
}

export function Chat({ session, messages }: ChatProps) {
  // Implementation
}
```

### 3. Work with Repositories

```typescript
import SessionRepository from '@server/repositories/session-repository.js';
import type { Session, QueryOptions } from '@/types';

// Types are already integrated!
const sessions: Session[] = await SessionRepository.findAll({
  projectPath: '/path/to/project',
  limit: 50,
  offset: 0
});
```

## Core Domains at a Glance

| Domain | Purpose | Main Types |
|--------|---------|-----------|
| **Session** | Claude Code session management | `Session`, `SessionMetadata`, `PermissionPolicy` |
| **Project** | Project/workspace organization | `Project`, `ProjectInfo` |
| **Message** | Chat messages and indexing | `Message`, `IndexedMessage`, `ToolCall` |
| **Master Message** | Cross-session coordination | `MasterMessage`, `MessageStatus` |
| **Task** | Orchestration and execution | `OrchestrationTask`, `TaskRequest` |
| **User & Auth** | Account and credentials | `User`, `APIKey`, `UserCredential` |
| **Search** | Message indexing and FTS | `SearchOptions`, `SearchResult` |
| **API** | Response formats | `APIResponse<T>`, `PaginatedResponse<T>` |

## Most Commonly Used Types

```typescript
// Session management
Session, SessionMetadata, SessionStatus, PermissionPolicy

// Messages and chat
Message, ToolCall, MessageRole, MasterMessage

// Tasks and orchestration
OrchestrationTask, TaskStatus, Priority, TaskRequest

// Search and indexing
SearchOptions, SearchResult, IndexStatistics

// API responses
APIResponse<T>, PaginatedResponse<T>, OperationResult<T>

// Enums for constants
Priority, TaskStatus, SessionStatus, MessageStatus, 
MessageRole, MasterMessageType
```

## Enums Reference

All enums use string literals for database compatibility:

```typescript
// Priority: 'low' | 'normal' | 'high' | 'urgent'
// SessionStatus: 'pending' | 'active' | 'paused' | 'completed' | 'failed' | 'cancelled'
// TaskStatus: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'
// MessageStatus: 'pending' | 'processing' | 'handled' | 'dismissed'
// MessageRole: 'user' | 'assistant' | 'system'
// MasterMessageType: 'issue_found' | 'help_needed' | 'task_completed' | ...
```

## Documentation Map

```
For quick reference      → README.md (detailed guide)
For code examples        → EXAMPLES.md (copy-paste patterns)
For complete reference   → domain.d.ts (source of truth)
For imports              → index.d.ts
```

## Database Alignment

These types directly correspond to database tables:

```sql
-- Database              TypeScript Type
users              →     User
api_keys           →     APIKey
user_credentials   →     UserCredential
session_metadata   →     SessionMetadata
message_index      →     IndexedMessage
master_messages    →     MasterMessage
orchestration_tasks →   OrchestrationTask
index_status       →     IndexStatus
```

## Common Tasks

### Creating a Session
See: `EXAMPLES.md` → "Session Management" → "Creating a Session"

### Handling Messages
See: `EXAMPLES.md` → "Message Handling" → "Indexing a Message"

### Working with Tasks
See: `EXAMPLES.md` → "Task Orchestration" → "Creating a Task"

### API Response Types
See: `EXAMPLES.md` → "API Responses"

### React Components
See: `EXAMPLES.md` → "React Components"

## Type Safety Benefits

✓ IDE autocomplete for all properties
✓ Compile-time type checking
✓ Self-documenting code
✓ Catch errors before runtime
✓ Refactoring support
✓ API contract validation

## Best Practices

1. **Always use type imports**
   ```typescript
   import type { Session } from '@/types';  // ✓ Correct
   import { Session } from '@/types';       // ✗ Avoid
   ```

2. **Use enums when checking values**
   ```typescript
   if (task.status === TaskStatus.COMPLETED) { }  // ✓
   if (task.status === 'completed') { }          // ✓ Also okay
   ```

3. **Provide defaults matching types**
   ```typescript
   const task: OrchestrationTask = {
     status: 'pending',  // Must match TaskStatus enum
     priority: 'normal', // Must match Priority enum
   };
   ```

4. **Validate at API boundaries**
   ```typescript
   // Type incoming data from API
   const session: Session = await api.getSession(id);
   
   // Validate before sending
   if (!isValidSession(session)) throw new Error('Invalid session');
   ```

## Extending Types

To add new types:

1. Add to `types/domain.d.ts`
2. Document in `types/README.md`
3. Add examples to `types/EXAMPLES.md`
4. Follow naming conventions:
   - Interfaces: `PascalCase` (e.g., `SessionMetadata`)
   - Enums: `PascalCase` (e.g., `TaskStatus`)
   - Fields: `snake_case` (e.g., `session_id`)

## Troubleshooting

**"Cannot find module '@/types'"**
- Ensure `tsconfig.json` has `"types/**/*"` in include
- Check that `types/index.d.ts` exists

**"Type 'X' is not assignable to 'Y'"**
- Check enum values are exactly matching
- Use `Priority.HIGH` instead of `'high'` for certainty

**"Property doesn't exist on type"**
- Check if field is optional (`?`)
- Some fields are only in specific contexts (check examples)

## Performance Notes

- Types are compile-time only (zero runtime overhead)
- All types use literal values for database compatibility
- JSON fields use `Record<string, any>` or specific interfaces

## Next Steps

1. Start with `README.md` for comprehensive overview
2. Look at `EXAMPLES.md` for patterns matching your use case
3. Reference `domain.d.ts` for exact type definitions
4. Import `@/types` in your code with confidence!

## Contributing

When adding types:
- Include JSDoc comments
- Link to database tables
- Provide usage examples
- Update this document

---

**Questions?** Check `README.md` for detailed explanations of each domain.

**Need examples?** See `EXAMPLES.md` for copy-paste ready code.

**Looking for a specific type?** Use Ctrl+F in `domain.d.ts`.

Happy typing!
