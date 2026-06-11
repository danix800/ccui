---
kind: convention
status: accepted
owner: dingfei
created: 2026-02-10
updated: 2026-02-10
---

# Parallel Task Breakdown for Code Quality Fixes

## Overview

This document defines parallelizable tasks for fixing code quality issues, designed for AI Master orchestration.

**Created**: 2026-02-10
**Purpose**: Enable multi-session parallel execution of code quality fixes

---

## Architecture Analysis Summary

### Frontend (src/) - 301 modules

- **Independent modules**: 150 (49.8%) - fully parallelizable
- **Low coupling (1-3 deps)**: 110 (36.5%) - safely parallelizable
- **High coupling (4+ deps)**: 41 (13.6%) - needs coordination
- **Circular dependencies**: 0 ✓

### Backend (server/) - 76 modules

- **5-layer architecture**: Routes → Services → Data Access → Utils → Foundation
- **All 44 route files**: 100% parallelizable
- **6 database modules**: parallelizable (only depend on connection.ts)
- **Circular dependencies**: 0 ✓

---

## Dependency Topology

### Backend Dependency Layers

```
Layer 0 (Foundation - Fix First):
├── server/utils/logger.ts
└── server/database/connection.ts

Layer 1 (Database Modules - Parallel):
├── server/database/users.ts
├── server/database/sessions.ts
├── server/database/api-keys.ts
├── server/database/credentials.ts
├── server/database/master-messages.ts
└── server/database/orchestration.ts

Layer 2 (Data Aggregation):
└── server/database/db.ts

Layer 3 (Repositories - Parallel):
├── server/repositories/base-repository.ts
├── server/repositories/session-repository.ts
├── server/repositories/message-repository.ts
├── server/repositories/master-messages-repository.ts
└── server/repositories/orchestration-repository.ts

Layer 4 (Providers & Services - Partial Parallel):
├── server/providers/base-provider.ts
├── server/providers/claude/index.ts
├── server/providers/codex/index.ts
├── server/services/session-service.ts
├── server/services/project-service.ts
├── server/services/message-service.ts
└── server/services/indexer.ts

Layer 5 (Routes - All Parallel):
├── server/routes/auth.ts
├── server/routes/projects.ts
├── server/routes/git.ts
├── server/routes/mcp.ts
├── server/routes/settings.ts
├── server/routes/commands.ts
├── server/routes/taskmaster/*.ts (all)
└── ... (44 route files total)
```

### Frontend Dependency Layers

```
Layer 0 (Foundation - Fix First):
├── src/utils/api.ts (42 dependents - CRITICAL)
├── src/lib/utils.ts
└── types/domain.d.ts

Layer 1 (Base UI Components - Parallel):
├── src/components/ui/button.tsx
├── src/components/ui/input.tsx
├── src/components/ui/dialog.tsx
├── src/components/ui/dropdown-menu.tsx
└── ... (other ui components)

Layer 2 (Utilities - Parallel):
├── src/utils/messageUtils.ts
├── src/utils/fileUtils.ts
├── src/utils/storageManager.ts
├── src/utils/websocket.ts
└── ... (25 utils total)

Layer 3 (Hooks - Mostly Parallel):
├── src/hooks/useLocalStorage.ts (independent)
├── src/hooks/useAuthStatus.ts (independent)
├── src/hooks/usePermissions.ts (independent)
├── src/hooks/useAudioRecorder.ts (independent)
└── ... (24 independent hooks)

Layer 4 (Feature Components - Partial Parallel):
├── src/features/chat/components/*.tsx
├── src/features/settings/components/*.tsx
├── src/features/git/components/*.tsx
└── src/features/taskmaster/components/*.tsx

Layer 5 (Complex Components - Sequential):
├── src/features/chat/components/ChatInterface.tsx (27 deps)
├── src/components/Sidebar.tsx (15 deps)
└── src/App.tsx (12 deps)
```

---

## Parallel Execution Batches

### Batch 0: ESLint Auto-fixes (Single Session)

**Duration**: 10 minutes
**Command**: `npm run lint:fix`
**Scope**: All files

### Batch 1: Foundation Layer (Sequential, Single Session)

**Duration**: 1-2 hours
**Dependencies**: None
**Files**:

```
- server/utils/logger.ts
- server/database/connection.ts
- src/utils/api.ts
- src/lib/utils.ts
- types/domain.d.ts
```

### Batch 2: Backend Database & Utils (4 Parallel Sessions)

#### Session 2A: Database Modules

```
- server/database/users.ts
- server/database/sessions.ts
```

#### Session 2B: Database Modules

```
- server/database/api-keys.ts
- server/database/credentials.ts
```

#### Session 2C: Database Modules

```
- server/database/master-messages.ts
- server/database/orchestration.ts
```

#### Session 2D: Server Utils

```
- server/utils/commandParser.ts
- server/utils/gitConfig.ts
- server/utils/mcp-detector.ts
- server/utils/permissionModeMapper.ts
```

### Batch 3: Repositories & Base Components (4 Parallel Sessions)

#### Session 3A: Repositories

```
- server/repositories/base-repository.ts
- server/repositories/session-repository.ts
- server/repositories/message-repository.ts
```

#### Session 3B: Repositories

```
- server/repositories/master-messages-repository.ts
- server/repositories/orchestration-repository.ts
- server/database/db.ts
```

#### Session 3C: Frontend UI Components

```
- src/components/ui/button.tsx
- src/components/ui/input.tsx
- src/components/ui/dialog.tsx
- src/components/ui/textarea.tsx
```

#### Session 3D: Frontend Utils

```
- src/utils/messageUtils.ts
- src/utils/fileUtils.ts
- src/utils/messageConverter.ts
- src/utils/diffUtils.ts
```

### Batch 4: Services & Hooks (6 Parallel Sessions)

#### Session 4A: Backend Services

```
- server/services/session-service.ts
- server/services/project-service.ts
```

#### Session 4B: Backend Services

```
- server/services/message-service.ts
- server/services/indexer.ts
```

#### Session 4C: Frontend Hooks (Independent)

```
- src/hooks/useProjects.ts (74 errors - HIGH PRIORITY)
- src/hooks/useLocalStorage.ts
- src/hooks/useAuthStatus.ts
```

#### Session 4D: Frontend Hooks

```
- src/hooks/useMenuOperations.ts (40 errors)
- src/hooks/usePanelManagement.ts (30 errors)
- src/hooks/useFileOperations.ts (29 errors)
```

#### Session 4E: Frontend Hooks

```
- src/hooks/useMcpServers.ts (39 errors)
- src/hooks/useDraggable.ts (29 errors)
- src/hooks/useSplitViewState.ts (27 errors)
```

#### Session 4F: Frontend Hooks

```
- src/hooks/useMainContentProps.ts (32 errors)
- src/hooks/useSidebar.ts (28 errors)
- src/hooks/useAppUtilities.ts (29 errors)
```

### Batch 5: Routes (8 Parallel Sessions)

#### Session 5A: Auth & User Routes

```
- server/routes/auth.ts
- server/routes/cli-auth.ts
- server/routes/user.ts
```

#### Session 5B: Project Routes

```
- server/routes/projects.ts
- server/routes/internal-api/projects.ts
```

#### Session 5C: Git Routes

```
- server/routes/git.ts
- server/routes/git/branches.ts
- server/routes/git/commits.ts
- server/routes/git/file-ops.ts
- server/routes/git/remotes.ts
```

#### Session 5D: MCP & Commands

```
- server/routes/mcp.ts
- server/routes/mcp-utils.ts
- server/routes/commands.ts
- server/routes/commands/*.ts
```

#### Session 5E: TaskMaster Routes (Part 1)

```
- server/routes/taskmaster/index.ts
- server/routes/taskmaster/tasks.ts
- server/routes/taskmaster/prd-routes.ts
```

#### Session 5F: TaskMaster Routes (Part 2)

```
- server/routes/taskmaster/analysis.ts
- server/routes/taskmaster/detection.ts
- server/routes/taskmaster/steps.ts
- server/routes/taskmaster/templates.ts
```

#### Session 5G: Agent Routes

```
- server/routes/agent.ts
- server/routes/agent/index.ts
- server/routes/agent/agent-endpoint.ts
- server/routes/agent/stream-handlers.ts
```

#### Session 5H: Other Routes

```
- server/routes/settings.ts
- server/routes/system.ts
- server/routes/search.ts
- server/routes/cursor.ts
```

### Batch 6: Feature Components (6 Parallel Sessions)

#### Session 6A: Chat Components (Part 1)

```
- src/features/chat/components/ChatInput/index.tsx (45 errors)
- src/features/chat/components/ChatInput/TextareaWithHighlight.tsx
```

#### Session 6B: Chat Components (Part 2)

```
- src/features/chat/components/ToolInputRenderers.tsx (29 errors)
- src/features/chat/components/ToolResultRenderers.tsx (27 errors)
- src/features/chat/components/SimpleToolRenderers.tsx
```

#### Session 6C: Settings Components

```
- src/features/settings/components/PermissionsContent.tsx (36 errors)
- src/features/settings/components/McpServerFormModal.tsx (24 errors)
- src/features/settings/components/CredentialsSettings.tsx (19 errors)
```

#### Session 6D: Git Components

```
- src/features/git/components/GitPanel.tsx (37 errors)
- src/features/git/components/FileChangeItem.tsx (28 errors)
- src/features/git/components/CommitArea.tsx (25 errors)
```

#### Session 6E: Git Components (Legacy)

```
- src/components/git/GitRemoteActions.tsx (55 errors)
- src/components/git/GitFileList.tsx (39 errors)
```

#### Session 6F: TaskMaster Components

```
- src/features/taskmaster/components/TaskList.tsx (20 errors)
- src/features/taskmaster/components/TaskList/TaskMasterEmptyStates.tsx (17 errors)
- src/features/taskmaster/components/TaskCard.tsx
```

### Batch 7: Complex Components (3 Sequential Sessions)

#### Session 7A: ChatInterface Refactor

```
- src/features/chat/components/ChatInterface.tsx (44 errors)
```

**Note**: This is the most complex component, may need splitting

#### Session 7B: Sidebar & Navigation

```
- src/components/Sidebar.tsx (44 errors)
- src/components/sidebar/components/MobileProjectHeader.tsx (32 errors)
- src/components/sidebar/components/SessionItem.tsx (30 errors)
```

#### Session 7C: Settings & App

```
- src/features/settings/components/Settings.tsx (25 errors)
- src/App.tsx (12 errors)
```

---

## Task Definition for AI Master

### Task Schema

```json
{
  "task_id": "quality-fix-{batch}-{session}",
  "title": "Fix TypeScript errors in {module_group}",
  "description": "Fix all TypeScript and ESLint errors in the specified files",
  "phase": {batch_number},
  "depends_on": ["{previous_batch_tasks}"],
  "files": ["{file_list}"],
  "expected_errors": {error_count},
  "instructions": [
    "Run: npx tsc --noEmit 2>&1 | grep '{file_pattern}'",
    "Fix all TS errors systematically",
    "Run: npm run lint -- {files}",
    "Fix all ESLint errors",
    "Run: npm run check",
    "Commit with message: fix({scope}): add types to {module}"
  ]
}
```

### Orchestration Rules

1. **Batch Dependencies**: Batch N+1 can only start after Batch N completes
2. **Session Independence**: Sessions within same batch are fully independent
3. **Commit Strategy**: Each session commits independently after fixing its files
4. **Merge Strategy**: Use rebase to maintain linear history
5. **Conflict Resolution**: Foundation files (Batch 1) must complete before parallel work

### Estimated Timeline

| Batch | Sessions     | Duration  | Cumulative |
| ----- | ------------ | --------- | ---------- |
| 0     | 1            | 10 min    | 10 min     |
| 1     | 1            | 2 hours   | 2.2 hours  |
| 2     | 4 parallel   | 1 hour    | 3.2 hours  |
| 3     | 4 parallel   | 1 hour    | 4.2 hours  |
| 4     | 6 parallel   | 2 hours   | 6.2 hours  |
| 5     | 8 parallel   | 1.5 hours | 7.7 hours  |
| 6     | 6 parallel   | 2 hours   | 9.7 hours  |
| 7     | 3 sequential | 3 hours   | 12.7 hours |

**Total**: ~13 hours with maximum parallelization (vs ~40+ hours sequential)

---

## Verification Commands

### Per-Session Verification

```bash
# Check specific files
npx tsc --noEmit 2>&1 | grep "{file_pattern}" | wc -l

# Should return 0 after fixing
```

### Post-Batch Verification

```bash
# Full check after each batch
npm run check
```

### Final Verification

```bash
# All errors should be 0
npm run typecheck 2>&1 | grep -c "error TS"
npm run lint 2>&1 | grep -c " error "
```

---

## Risk Mitigation

1. **Merge Conflicts**:
   - Foundation files (Batch 1) done first by single session
   - Each session works on distinct files
   - Use atomic commits per file group

2. **Type Definition Changes**:
   - `types/domain.d.ts` changes must be in Batch 1
   - All sessions pull latest before starting

3. **API Contract Changes**:
   - `src/utils/api.ts` changes must be in Batch 1
   - Backend routes should not change API signatures

4. **Test Failures**:
   - Run `npm run test` after Batch 4 (services complete)
   - Run full test suite after Batch 7
