---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-07
updated: 2026-02-07
archived_from: REFACTORING-GUIDE.md
---

# Refactoring Project Guide

## Project Architecture

This is the refactoring worktree for Claude Code UI. All refactoring work happens here, **NOT in main**.

```
main (stable, DO NOT TOUCH until refactoring is complete)
└── .worktrees/refactoring (feature/refactoring branch) ← YOU ARE HERE
    ├── Sub-worktrees for parallel tasks (if needed)
    └── All changes merge here first
```

## Critical Rules

### 1. Main Branch Protection
- **NEVER** merge to main until the entire refactoring is complete and verified
- **NEVER** push to main
- All work stays in `feature/refactoring` branch

### 2. Worktree Usage
- For parallel tasks that may conflict, create sub-worktrees from `feature/refactoring`
- For simple independent tasks, work directly in this worktree
- Sub-worktree changes merge back to `feature/refactoring`, NOT to main

### 3. Session Management
- Sessions working on refactoring should be created in the **refactoring project**
- Do NOT create sessions in the main claudecodeui project for refactoring work
- Each session's working directory should be the refactoring worktree

### 4. Verification Before Merge
- Run `npm run build` after any significant changes
- Run tests if available
- Verify manually if needed
- Only after verification, consider merging

## Phase 1 Tasks (COMPLETED ✅)

| Task | Branch | Status | Description |
|------|--------|--------|-------------|
| sdk-split | feature/sdk-split | ✅ Completed | Split server/claude-sdk/core.js |
| websocket-split | feature/websocket-split | ✅ Completed | Split websocket-handler.js |
| chatinput-split | feature/chatinput-split | ✅ Completed | Split ChatInput.jsx into components |
| hook-consolidation | feature/hook-consolidation | ✅ Completed | Reduce hooks from 102 to <50 |

All Phase 1 branches have been merged into `feature/refactoring`.

## Merge Order

1. Merge all feature branches into `feature/refactoring`
2. Resolve any conflicts
3. Verify build passes
4. Continue to Phase 2 (or report completion)

## Phase Overview

- **Phase 1**: Split large files, consolidate hooks ✅ **COMPLETED**
- **Phase 2**: Backend DDD-lite restructuring ✅ **COMPLETED**
- **Phase 3**: Frontend feature-based organization 🔄 **IN PROGRESS**
- **Phase 4**: TypeScript migration (optional, based on decision)

## Phase 2: Backend DDD-lite Restructuring ✅ **COMPLETED**

**Goal**: Reorganize backend code to follow DDD-lite principles with clear domain boundaries.

### Phase 2 Tasks

| Task ID | Task | Description | Priority | Status |
|---------|------|-------------|----------|--------|
| P2-1 | Create providers/ directory | Create `server/providers/` for AI integrations (claude, cursor, codex) | High | ✅ Completed |
| P2-2 | Define provider interface | Create unified interface for all AI providers | High | ✅ Completed |
| P2-3 | Refactor Claude provider | Move Claude SDK logic to providers/claude/ | Medium | ✅ Completed |
| P2-4 | Refactor Cursor provider | Move Cursor logic to providers/cursor/ | Medium | ✅ Completed |
| P2-5 | Refactor Codex provider | Move Codex logic to providers/codex/ | Medium | ✅ Completed |
| P2-6 | Create Service layer | Add service layer between routes and data access | Medium | ✅ Completed |
| P2-7 | Define repository interfaces | Create interfaces for data repositories | Low | ✅ Completed |

**Phase 2 Summary**:
- ✅ Provider layer: Unified AI provider interfaces (claude, cursor, codex)
- ✅ Service layer: Business logic abstraction for sessions, projects, messages
- ✅ Repository layer: Data access abstraction for database operations
- ✅ Maintains backward compatibility with existing routes and database modules
- ✅ Build verified and passing

## Phase 3: Frontend Feature-based Organization 🔄 **IN PROGRESS**

**Goal**: Reorganize frontend code into feature modules with clear boundaries.

### Phase 3 Target Structure

```
src/
├── features/                  # Feature modules
│   ├── chat/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── services/
│   │   └── index.js
│   ├── taskmaster/
│   ├── git/
│   └── settings/
├── shared/
│   ├── components/
│   ├── hooks/
│   └── utils/
└── app/
    ├── App.jsx
    └── contexts/
```

### Phase 3 Tasks

| Task ID | Task | Description | Priority | Status |
|---------|------|-------------|----------|--------|
| P3-1 | Create features/ directory structure | Create all feature directories and placeholder index.js files | High | ✅ Completed |
| P3-2 | Reorganize chat feature | Move chat components, hooks to features/chat/ | Medium | ✅ Completed |
| P3-3 | Reorganize taskmaster feature | Move taskmaster components, hooks to features/taskmaster/ | Medium | ✅ Completed |
| P3-4 | Reorganize git feature | Move git components, hooks to features/git/ | Medium | ✅ Completed |
| P3-5 | Reorganize settings feature | Move settings components, hooks to features/settings/ | Medium | ✅ Completed |
| P3-6 | Create shared/ for common code | Move common components, hooks, utils to shared/ | Low | ✅ Completed |

**Phase 3 Progress**:
- ✅ Directory structure created with feature modules (chat, taskmaster, git, settings)
- ✅ Shared directory structure (components/ui, hooks, utils, api)
- ✅ Placeholder index.js files for each module
- ✅ Code reorganization completed for P3-2 through P3-6:
  - Chat feature: 50 files reorganized to features/chat/
  - Taskmaster feature: 28 files reorganized to features/taskmaster/
  - Git feature: 12 files reorganized to features/git/
  - Settings feature: 48 files reorganized to features/settings/
  - Shared utilities: Common components and utilities extracted to shared/
- ✅ Shared/ components and utilities:
  - `shared/components/DetailsCollapsible.jsx` - Reusable collapsible details component
  - `shared/utils/textHelpers.js` - Common text processing utilities
  - `shared/utils/validators.js` - Common validation functions
  - `shared/index.js` - Central exports for shared modules
- ✅ Build verified passing
- ✅ Phase 3 ALL SUBTASKS COMPLETE (P3-1 through P3-6)

## Final Merge to Main

Only when ALL phases are complete and verified:
1. Rebase `feature/refactoring` onto latest main
2. User reviews and approves
3. Fast-forward merge to main
4. Clean up worktree and branch