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
- **Phase 3**: Frontend feature-based organization 🔄 **NEXT**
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

## Final Merge to Main

Only when ALL phases are complete and verified:
1. Rebase `feature/refactoring` onto latest main
2. User reviews and approves
3. Fast-forward merge to main
4. Clean up worktree and branch