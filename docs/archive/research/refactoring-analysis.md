---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-07
updated: 2026-02-07
archived_from: docs/refactoring-analysis.md
---

# Claude Code UI - Refactoring Analysis & Roadmap

This document provides a comprehensive analysis of the current codebase architecture and recommendations for future refactoring to achieve long-term maintainability and engineering best practices.

## Table of Contents

1. [Current State Summary](#current-state-summary)
2. [Backend Analysis](#backend-analysis)
3. [Frontend Analysis](#frontend-analysis)
4. [Architecture Design Principles](#architecture-design-principles)
5. [Refactoring Roadmap](#refactoring-roadmap)
6. [TypeScript Migration Evaluation](#phase-4-typescript-migration-optional-after-phase-2)

---

## Current State Summary

### Completed Refactoring (v1)

| Layer | Batches | Modules Refactored | Status |
|-------|---------|-------------------|--------|
| Frontend | 1-11 | Components split into sub-components | Done |
| Database | 12 | `db.js` → `database/` | Done |
| Core | 13-14 | `projects.js`, `claude-sdk.js` | Done |
| Routes | 15-19 | `internal-api`, `git`, `agent`, `mcp`, `projects` | Done |
| Entry | 20 | `index.js` → `index/` (10 modules) | Done |

### Metrics After v1 Refactoring

**Backend:**
- Original `index.js`: 2,286 lines → 117 lines (thin hub)
- 21 files still >300 lines (acceptable range)
- Test pass rate: 84.3% (97/115)

**Frontend:**
- 92 component files with sub-directories
- 93 custom hooks extracted
- 5 Context providers
- Largest files: ChatInterface (740), ChatInput (629), TaskList (518)

---

## Backend Analysis

### Current Architecture

```
server/
├── index.js              # Entry point (thin hub)
├── index/                # Core modules
│   ├── config.js
│   ├── shared-state.js
│   ├── middleware.js
│   ├── api-routes.js
│   ├── websocket-handler.js
│   ├── file-operations.js
│   ├── ai-master.js
│   ├── file-tree.js
│   ├── projects-watcher.js
│   └── server-lifecycle.js
├── database/             # Data access layer
├── routes/               # HTTP route handlers
├── middleware/           # Express middleware
├── projects/             # Project management
├── claude-sdk/           # Claude SDK integration
└── utils/                # Utility functions
```

### Files >300 Lines Analysis

| File | Lines | Responsibility | Recommendation |
|------|-------|----------------|----------------|
| `claude-sdk/core.js` | 778 | SDK core query | Consider splitting message loop |
| `index/websocket-handler.js` | 739 | WebSocket handling | Consider splitting chat/shell handlers |
| `index/api-routes.js` | 664 | Route mounting | Acceptable - configuration |
| `projects/discovery.js` | 547 | Project discovery | Acceptable - single responsibility |
| `permission-evaluator.js` | 440 | Permission evaluation | Acceptable - single class |

### Identified Issues

1. **Lack of Clear Domain Boundaries**
   - Mixed organization: some by technical layer, some by feature
   - No explicit domain model

2. **Anemic Domain Model**
   - Business logic scattered in route handlers
   - No rich domain objects

3. **Missing Service Layer**
   - Routes directly access database
   - No orchestration layer for complex operations

4. **Tight Coupling to External Services**
   - Claude SDK, Cursor CLI, Codex directly referenced
   - Hard to swap or mock providers

### Recommended Architecture (DDD-lite)

```
server/
├── domain/                    # Domain layer
│   ├── session/
│   │   ├── Session.js         # Entity
│   │   ├── SessionRepository.js
│   │   └── SessionService.js
│   ├── project/
│   └── message/
│
├── application/               # Use cases
│   ├── StartSessionUseCase.js
│   └── SendMessageUseCase.js
│
├── infrastructure/            # External concerns
│   ├── persistence/
│   │   ├── sqlite/
│   │   └── filesystem/
│   ├── ai-providers/
│   │   ├── claude/
│   │   ├── cursor/
│   │   └── codex/
│   └── external/
│       ├── github/
│       └── mcp/
│
├── interfaces/                # API layer
│   ├── http/
│   └── websocket/
│
└── shared/                    # Shared kernel
    ├── valueObjects/
    └── errors/
```

---

## Frontend Analysis

### Current Architecture

```
src/
├── App.jsx              # Root component
├── components/          # 92 component files
│   ├── chat/            # 34 files
│   ├── settings/        # 35 files
│   ├── sidebar/         # 19 files
│   └── ...
├── hooks/               # 93 custom hooks
├── contexts/            # 5 contexts
├── services/            # 3 service files
├── utils/               # 27 utility files
└── handlers/            # Message handlers
```

### Strengths

1. **Good Hook Extraction**
   - ChatInterface reduced from ~2000+ to 740 lines
   - 12+ hooks extracted for state management

2. **Reasonable Component Splitting**
   - Feature-specific sub-directories (chat/, settings/, sidebar/)
   - Separation of concerns in rendering

3. **Moderate Context Usage**
   - Only 5 global contexts (not overused)

### Identified Issues

1. **Hook Fragmentation**
   - 93 hooks is excessive
   - Many single-use hooks (e.g., 4 separate CodeEditor hooks)
   - Hard to discover and maintain

2. **Organization by Technical Type**
   ```
   # Current (by type)
   src/
   ├── components/
   ├── hooks/
   └── utils/

   # Better (by feature)
   src/features/
   ├── chat/
   │   ├── components/
   │   ├── hooks/
   │   └── utils/
   └── taskmaster/
   ```

3. **Scattered State Management**
   - Mix of Context, useState, localStorage
   - No unified strategy

4. **Incomplete API Layer**
   - `utils/api.js` mixes HTTP, auth, and business logic
   - No clear separation

### Recommended Architecture

```
src/
├── features/                  # Feature modules
│   ├── chat/
│   │   ├── components/
│   │   │   ├── ChatInterface.jsx
│   │   │   ├── ChatInput/
│   │   │   └── MessageList/
│   │   ├── hooks/
│   │   │   ├── useMessages.js
│   │   │   └── useSessionState.js
│   │   ├── services/
│   │   │   └── chatService.js
│   │   └── index.js           # Public API
│   │
│   ├── taskmaster/
│   ├── git/
│   └── settings/
│
├── shared/                    # Shared code
│   ├── components/
│   │   ├── ui/                # Base UI components
│   │   └── layout/
│   ├── hooks/
│   │   └── useAuth.js
│   ├── utils/
│   └── api/
│       ├── client.js          # HTTP client
│       ├── projects.js        # Project API
│       └── sessions.js        # Session API
│
├── app/                       # App shell
│   ├── App.jsx
│   ├── contexts/
│   └── routes/
│
└── main.jsx
```

---

## Architecture Design Principles

### Evaluation Dimensions

| Dimension | Description | Backend | Frontend |
|-----------|-------------|---------|----------|
| **File Size** | Single file not too large | Good | Moderate |
| **Single Responsibility** | One module does one thing | Moderate | Moderate |
| **Dependency Direction** | High-level doesn't depend on low-level impl | Poor | Poor |
| **Domain Boundaries** | Clear business concept boundaries | Missing | Missing |
| **Testability** | Core logic easy to unit test | Poor | Poor |
| **Replaceability** | External deps can be swapped | Poor | Poor |

### Guiding Principles for v2

1. **Feature-First Organization**
   - Group by business capability, not technical type
   - Each feature is self-contained

2. **Clean Architecture Layers**
   - Domain: Business rules (no framework deps)
   - Application: Use cases (orchestration)
   - Infrastructure: External concerns (DB, API)
   - Interface: HTTP/WebSocket adapters

3. **Dependency Inversion**
   - Define interfaces in domain layer
   - Implement in infrastructure layer
   - Inject dependencies

4. **Pragmatic DDD**
   - Identify core domain (Session, Message)
   - Supporting domains (Project, Permission)
   - Generic domains (Auth, File ops)

---

## Refactoring Roadmap

### Phase 1: Consolidation (High Priority)

**Backend:**
- [ ] Introduce Service layer between routes and data access
- [ ] Define repository interfaces
- [ ] Split `claude-sdk/core.js` (778 lines)
- [ ] Split `websocket-handler.js` (739 lines)

**Frontend:**
- [ ] Consolidate related hooks (e.g., CodeEditor hooks → single file)
- [ ] Complete Services layer
- [ ] Split `ChatInput.jsx` (629 lines)

### Phase 2: Feature-based Reorganization (Medium Priority)

**Backend:**
- [ ] Create `providers/` for AI integrations (claude, cursor, codex)
- [ ] Unify provider interface
- [ ] Move route handlers to feature directories

**Frontend:**
- [ ] Reorganize to `features/` structure
- [ ] Move feature-specific hooks into feature directories
- [ ] Create `shared/` for common code

### Phase 3: Clean Architecture (Lower Priority)

**Backend:**
- [ ] Define domain entities (Session, Project, Message)
- [ ] Create use case layer
- [ ] Implement repository pattern

**Frontend:**
- [ ] Unify state management (consider Zustand/Jotai if needed)
- [ ] Create domain models for frontend
- [ ] Implement proper API layer

### Phase 4: TypeScript Migration (Optional, After Phase 2)

**Decision Point**: Evaluate after Phase 2 completion whether to proceed with TypeScript migration.

#### Cost-Benefit Analysis

**Benefits:**

| Benefit | Impact | Description |
|---------|--------|-------------|
| Type Safety | High | Catch type errors at compile time instead of runtime |
| IDE Support | High | Better autocomplete, refactoring, go-to-definition |
| Interface Contracts | High | Domain layer entities and repositories become explicit contracts |
| Refactoring Confidence | Medium | Type system provides safety net for large-scale changes |
| Documentation | Medium | Types serve as inline documentation |
| Onboarding | Medium | New developers understand codebase faster |

**Costs:**

| Cost | Estimate | Description |
|------|----------|-------------|
| File Conversion | ~200+ files | All `.js`/`.jsx` → `.ts`/`.tsx` |
| Type Definitions | 2-3 weeks | Writing types for domain models, APIs, props |
| Third-party Types | 1 week | Some libraries may lack `@types/*` packages |
| Build Config | 2-3 days | tsconfig.json, Vite config updates |
| Learning Curve | Varies | Team familiarity with TypeScript |
| CI/CD Updates | 1-2 days | Add type checking to pipeline |

**Total Estimated Effort**: 4-6 weeks (with experienced TS developers)

#### Migration Strategy (If Approved)

**Recommended: Incremental Migration**

```
Phase 4a: Foundation (Week 1-2)
├── Add tsconfig.json with allowJs: true
├── Configure Vite for TypeScript
├── Add type checking to CI (errors as warnings initially)
└── Create shared type definitions:
    └── types/
        ├── domain.d.ts      # Session, Project, Message
        ├── api.d.ts         # API request/response types
        └── components.d.ts  # Common prop types

Phase 4b: Domain Layer First (Week 2-3)
├── Convert domain entities to TypeScript
├── Type repository interfaces
└── Type service layer

Phase 4c: API Layer (Week 3-4)
├── Type HTTP client
├── Type WebSocket handlers
└── Type route handlers

Phase 4d: UI Layer (Week 4-6)
├── Convert shared components
├── Convert feature components
└── Convert hooks (with generic types where needed)

Phase 4e: Strict Mode (Week 6+)
├── Enable strict: true
├── Fix all type errors
└── Remove allowJs: true
```

#### Decision Criteria

**Proceed with TypeScript if:**
- [ ] Phase 2 architecture is stable
- [ ] Team has TypeScript experience (or time to learn)
- [ ] Long-term maintenance is a priority
- [ ] Codebase will continue to grow

**Delay or Skip TypeScript if:**
- [ ] Rapid feature development is priority
- [ ] Team prefers JavaScript
- [ ] Project scope is limited/stable
- [ ] Resource constraints

#### Files Priority for Conversion

**High Priority (Convert First):**
```
server/
├── domain/           # New domain entities (start fresh in TS)
├── claude-sdk/       # Complex types, SDK integration
└── database/         # Data models

src/
├── shared/api/       # API client, request/response types
├── features/*/services/  # Service layer
└── contexts/         # Global state types
```

**Medium Priority:**
```
server/routes/        # Route handlers
src/features/*/hooks/ # Custom hooks
src/features/*/components/  # Feature components
```

**Low Priority (Convert Last):**
```
server/utils/         # Simple utilities
src/utils/            # Helper functions
scripts/              # Build scripts (may stay JS)
```

### Success Metrics

| Metric | Target |
|--------|--------|
| Max file size | < 500 lines |
| Hook count | < 50 (consolidated) |
| Test coverage | > 80% |
| Build time | < 30s |
| Bundle size | < 2MB |

---

## Appendix: File Size Reference

### Backend Files >300 Lines

```
778  server/claude-sdk/core.js
739  server/index/websocket-handler.js
664  server/index/api-routes.js
547  server/projects/discovery.js
468  server/routes/taskmaster/tasks.js
458  server/routes/cursor/sessions.js
447  server/projects/claude-sessions.js
442  server/routes/agent/github-ops.js
440  server/permission-evaluator.js
439  server/routes/taskmaster/templates.js
438  server/projects/codex-sessions.js
422  server/routes/mcp/servers.js
420  server/routes/internal-api/sessions.js
415  server/index/file-operations.js
394  server/routes/taskmaster/prd-routes.js
358  server/routes/git/commits.js
348  server/routes/cursor/config.js
340  server/database/sessions.js
308  server/routes/commands/claude-commands.js
303  server/utils/commandParser.js
301  server/cli.js
```

### Frontend Files >200 Lines

```
740  src/components/ChatInterface.jsx
629  src/components/chat/ChatInput.jsx
518  src/components/TaskList.jsx
455  src/components/chat/MessageComponent.jsx
434  src/App.jsx
391  src/components/Settings.jsx
375  src/components/chat/ToolResultRenderers.jsx
329  src/utils/storageManager.js
326  src/hooks/useSessionLoader.js
310  src/components/GitPanel.jsx
306  src/hooks/usePRDTemplates.js
304  src/components/Sidebar.jsx
300  src/utils/messageConverter.js
```
