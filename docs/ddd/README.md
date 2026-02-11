# Domain-Driven Design (DDD) Recommendations

## Overview

This document outlines recommendations for applying DDD principles to improve type safety and code organization in Claude Code UI.

**Created**: 2026-02-11
**Status**: Proposal

---

## Current Problem Analysis

### The `any` Problem

The codebase has **1284 `no-explicit-any`** ESLint warnings, indicating:

1. **Missing domain model definitions** - Core concepts like `Session`, `Project`, `Message`, `Tool` lack strict type boundaries
2. **Type information lost between layers** - Data flowing from API to components loses type safety through `any`
3. **No DTO/VO distinction** - Raw API responses and UI view models share the same loose `any` types

### Where `any` Appears Most

| Category              | Examples                                     | Root Cause             |
| --------------------- | -------------------------------------------- | ---------------------- |
| Type definition files | `data?: any`, `input: any`, `toolInput: any` | Missing domain models  |
| Component props       | `latestVersion?: any`, `mcpFormData?: any`   | No prop interfaces     |
| Callback parameters   | `(data: any) => void`                        | Untyped event handlers |
| External data         | `[key: string]: any`                         | No API response types  |

---

## Proposed Domain Model

### Core Domains

```
┌─────────────────────────────────────────────────────────────┐
│                      Claude Code UI                          │
├──────────┬──────────┬──────────┬──────────┬────────────────┤
│   Chat   │ Session  │ Project  │ Settings │   TaskMaster   │
├──────────┼──────────┼──────────┼──────────┼────────────────┤
│ Message  │ Session  │ Project  │ McpServer│ Task           │
│ ToolCall │ Status   │ File     │ Credential│ PRD           │
│ ToolResult│ History │ GitState │ ApiKey   │ Template       │
└──────────┴──────────┴──────────┴──────────┴────────────────┘
```

### Entity Definitions

#### Session Domain

```typescript
// types/domain/session.ts

/** Session entity - has identity and lifecycle */
interface Session {
  id: SessionId;
  projectPath: ProjectPath;
  status: SessionStatus;
  createdAt: ISOTimestamp;
  lastActivityAt: ISOTimestamp;
  messageCount: number;
}

/** Value objects */
type SessionId = string & { readonly brand: unique symbol };
type SessionStatus = 'running' | 'idle' | 'completed' | 'failed';
type ISOTimestamp = string & { readonly brand: unique symbol };

/** Session aggregate */
interface ChatSession {
  session: Session;
  messages: Message[];
  pendingToolCalls: ToolCall[];
}
```

#### Message Domain

```typescript
// types/domain/message.ts

/** Discriminated union for type-safe message handling */
type Message = UserMessage | AssistantMessage | SystemMessage | ToolCallMessage | ToolResultMessage;

interface UserMessage {
  type: 'user';
  id: MessageId;
  content: string;
  timestamp: ISOTimestamp;
  attachments?: Attachment[];
}

interface AssistantMessage {
  type: 'assistant';
  id: MessageId;
  content: string;
  timestamp: ISOTimestamp;
  thinkingContent?: string;
}

interface ToolCallMessage {
  type: 'tool_call';
  id: MessageId;
  toolName: string;
  input: ToolInput;
  timestamp: ISOTimestamp;
}

interface ToolResultMessage {
  type: 'tool_result';
  id: MessageId;
  toolCallId: MessageId;
  result: ToolResult;
  isError: boolean;
  timestamp: ISOTimestamp;
}
```

#### Project Domain

```typescript
// types/domain/project.ts

interface Project {
  id: ProjectId;
  name: string;
  path: ProjectPath;
  encodedName: string;
  sessionCount: number;
  lastActivityAt?: ISOTimestamp;
}

type ProjectPath = string & { readonly brand: unique symbol };
type ProjectId = string & { readonly brand: unique symbol };

interface ProjectWorkspace {
  project: Project;
  sessions: Session[];
  gitStatus?: GitStatus;
}
```

---

## Implementation Strategy

### Phase 1: Foundation Types (1-2 days)

Create `types/domain/` directory structure:

```
types/domain/
├── index.ts           # Re-exports all domain types
├── session.ts         # Session, SessionStatus, ChatSession
├── message.ts         # Message union type, MessageContent
├── project.ts         # Project, ProjectWorkspace
├── tool.ts            # ToolCall, ToolResult, ToolInput
├── mcp.ts             # McpServer, McpConfig, McpTransport
├── git.ts             # GitStatus, GitFile, GitBranch
├── settings.ts        # Credential, ApiKey, UserSettings
└── common.ts          # Shared value objects (ISOTimestamp, etc.)
```

### Phase 2: Replace High-Impact `any` (1 week)

Priority order:

1. `types/messageHandlers.ts` - Most widely imported
2. `types/components.d.ts` - Used by all components
3. `contexts/*.tsx` - Affects entire app state
4. `hooks/*.ts` - Data layer boundary

### Phase 3: API Layer Types (1 week)

Define request/response types for all API endpoints:

```typescript
// types/api/sessions.ts
interface GetSessionsResponse {
  sessions: Session[];
  total: number;
}

interface CreateSessionRequest {
  projectPath: ProjectPath;
  initialMessage?: string;
}
```

### Phase 4: Type Guards and Validators (Ongoing)

Replace `any` with `unknown` + type guards for external data:

```typescript
// utils/typeGuards.ts
function isSessionMessage(data: unknown): data is Message {
  return (
    typeof data === 'object' &&
    data !== null &&
    'type' in data &&
    ['user', 'assistant', 'tool_call', 'tool_result'].includes(data.type)
  );
}

// Usage
function handleMessage(data: unknown) {
  if (isSessionMessage(data)) {
    // Type-safe: data is Message
    switch (data.type) {
      case 'tool_call':
        processToolCall(data); // data is ToolCallMessage
        break;
    }
  }
}
```

---

## DDD Concepts Applied

### Bounded Contexts

Each feature module is a bounded context:

| Context        | Entities              | Value Objects          |
| -------------- | --------------------- | ---------------------- |
| **Chat**       | Message, Conversation | MessageId, Content     |
| **Session**    | Session               | SessionId, Status      |
| **Project**    | Project, Workspace    | ProjectPath, ProjectId |
| **Settings**   | McpServer, Credential | ServerConfig, Token    |
| **TaskMaster** | Task, PRD             | TaskId, Priority       |

### Anti-Corruption Layer

For external APIs (Claude SDK, MCP servers), define adapters:

```typescript
// adapters/claudeSdk.ts
import type { SDKMessage } from '@anthropic-ai/sdk';
import type { Message } from '@/types/domain';

export function toMessage(sdkMessage: SDKMessage): Message {
  // Transform external type to domain type
}

export function fromMessage(message: Message): SDKMessage {
  // Transform domain type to external type
}
```

### Repository Pattern

Abstract data access behind typed interfaces:

```typescript
// repositories/sessionRepository.ts
interface SessionRepository {
  findById(id: SessionId): Promise<Session | null>;
  findByProject(projectPath: ProjectPath): Promise<Session[]>;
  save(session: Session): Promise<void>;
  delete(id: SessionId): Promise<void>;
}
```

---

## Benefits

1. **Type Safety** - Compiler catches errors before runtime
2. **Self-Documenting** - Types serve as documentation
3. **Refactoring Confidence** - IDE support for safe refactoring
4. **API Contract Clarity** - Clear input/output expectations
5. **Reduced `any`** - Target: <100 `no-explicit-any` warnings

---

## Success Metrics

| Metric                     | Current        | Target                   |
| -------------------------- | -------------- | ------------------------ |
| `no-explicit-any` warnings | 1284           | <100                     |
| Type definition files      | ~3 loose files | Organized domain modules |
| Type coverage              | Unknown        | >90%                     |

---

## Next Steps

1. [ ] Create `types/domain/` directory structure
2. [ ] Define core entities (Session, Message, Project)
3. [ ] Replace `any` in `messageHandlers.ts`
4. [ ] Add type guards for external data
5. [ ] Migrate components to use domain types

---

## References

- [Domain-Driven Design by Eric Evans](https://www.domainlanguage.com/ddd/)
- [TypeScript Handbook - Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [Branded Types in TypeScript](https://egghead.io/blog/using-branded-types-in-typescript)
