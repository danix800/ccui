---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-11
updated: 2026-02-13
archived_from: docs/ddd/README.md
---

# Domain-Driven Design (DDD) Recommendations

## Overview

This document outlines recommendations (DDD-inspired, TypeScript-first) to improve type safety and code organization in Claude Code UI.

**Created**: 2026-02-11
**Status**: Proposal

---

## Current Problem Analysis

### The `any` Problem

As of **2026-02-12**, the codebase has **1286 `@typescript-eslint/no-explicit-any`** warnings (see `docs/ddd/PLAN.md` for the measured baseline). This indicates:

1. **No single authoritative model/contract** - `Session`, `Project`, `Message`, `Tool*` exist in multiple places with different shapes
2. **Type information lost between layers** - Data flowing from API to components loses type safety through `any`
3. **No DTO/VO distinction** - Raw API responses and UI view models share the same loose `any` types
4. **Boundary leaks** - provider-specific formats leak across layers, forcing downstream `any` as “glue”

### Where `any` Appears Most

| Category              | Examples                                     | Root Cause             |
| --------------------- | -------------------------------------------- | ---------------------- |
| Type definition files | `data?: any`, `input: any`, `toolInput: any` | Missing domain models  |
| Component props       | `latestVersion?: any`, `mcpFormData?: any`   | No prop interfaces     |
| Callback parameters   | `(data: any) => void`                        | Untyped event handlers |
| External data         | `[key: string]: any`                         | No API response types  |

---

## What We Observed In This Repo (Important)

The issue is not only “missing types”, but also **type duplication and inconsistency**:

- **Multiple overlapping type sources** exist (e.g. `types/domain.d.ts`, `src/types/domain.d.ts`, `src/types/components.d.ts`, `src/types/messageHandlers.ts`)
- **Provider-aware WebSocket message routing** still exists (`claude-*` / `cursor-*` / `codex-*`), which means the contract is not yet provider-agnostic
- Some current types are “open” (`[key: string]: any` / `Record<string, any>`) which negates the benefit of having types at all

The net effect: adding a new “DDD domain model folder” without consolidating boundaries will create _another_ type universe.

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

### Phase 0: Choose A Single Source Of Truth (0.5-1 day)

- Pick one authoritative contract for cross-layer communication (especially WebSocket events).
- Stop the bleeding at boundaries: treat all external inputs as `unknown` until validated.
- Document the decision and migration plan (see `docs/ddd/WS-CONTRACT.md`).
- Maintain an executable, checkable rollout plan (see `docs/ddd/PLAN.md`).

### Phase 1: Contract-First Boundaries (1-2 days)

Define a provider-agnostic WebSocket contract (typed union) and validators. Then adapt each provider (Claude/Cursor/Codex) into that contract on the server side.

### Phase 2: Reduce High-Impact `any` (1 week)

```
1) WebSocket message types + handlers (`src/types/messageHandlers.ts`, `src/handlers/messageHandlers/*`)
2) UI-facing types (`src/types/components.d.ts`) by extracting *real* models from actual runtime data
3) Server services with `any[]` payloads (message/session/project services) by aligning them to the contract
```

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

For external APIs (Claude/Cursor/Codex providers, MCP servers), define adapters that translate external formats into internal contracts.

```typescript
// adapters/provider.ts (conceptual)
import type { Message } from '@/types';

export function toMessage(external: unknown): Message {
  // Validate + transform external type to internal contract
}

export function fromMessage(message: Message): unknown {
  // Transform internal contract to provider-specific output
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

| Metric                     | Current                | Target                           |
| -------------------------- | ---------------------- | -------------------------------- |
| `no-explicit-any` warnings | 1284                   | <100                             |
| Type sources               | Multiple, inconsistent | Single contract + bounded models |
| Type coverage              | Unknown                | >90%                             |

---

## Next Steps

1. [ ] Agree on the provider-agnostic WebSocket contract and migration plan (`docs/ddd/WS-CONTRACT.md`)
1. [ ] Write/maintain the implementation plan with concrete checkpoints (`docs/ddd/PLAN.md`)
1. [ ] Consolidate the WebSocket types into a single source of truth (prefer `.ts` modules over “ambient” `.d.ts`)
1. [ ] Replace `any` at boundaries with `unknown` + validators/type guards
1. [ ] Gradually migrate UI and server code to consume the contract
1. [ ] Introduce DTO ↔ domain ↔ view-model mappings where needed

---

## References

- [Domain-Driven Design by Eric Evans](https://www.domainlanguage.com/ddd/)
- [TypeScript Handbook - Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [Branded Types in TypeScript](https://egghead.io/blog/using-branded-types-in-typescript)
