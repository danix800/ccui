# AI Master Symlink Identity Fix

## Problem

When `.claude-code-ui` is a symlink (e.g., to a PV mount like `/data/ccui-data`), AI Master appears as a duplicate entry in the sidebar:

1. A "real" project discovered from `~/.claude/projects/` with the resolved path (e.g., `/data/ccui-data/ai-master`)
2. A "virtual" AI Master entry created by the frontend using the unresolved path (e.g., `/home/agent/.../claudecodeui/.claude-code-ui/ai-master`)

### Root Cause

The server computes `AI_MASTER_WORKSPACE` via `path.join(process.cwd(), '.claude-code-ui', 'ai-master')` which preserves the symlink in the path. Claude CLI internally resolves symlinks (realpath), so it records `cwd: "/data/ccui-data/ai-master"` in JSONL and creates the project directory as `-data-ccui-data-ai-master`.

The frontend filter checks `projectPath.includes('.claude-code-ui/ai-master')` — this fails on the resolved path because it no longer contains the `.claude-code-ui` segment.

### Why It Doesn't Happen on macOS (Without Symlinks)

Without symlinks, `path.join()` and `realpath()` produce the same result. The JSONL `cwd` contains `.claude-code-ui/ai-master`, so the frontend marker check succeeds.

## Design

### Approach: Backend Registration + Explicit Filtering

Stop relying on path substring markers. Instead, explicitly register AI Master in `project-config.json` with a flag, and filter it out in the backend before the project list reaches the frontend.

### Change 1: Resolve `AI_MASTER_WORKSPACE` Path

**File**: `server/index/config.ts`

Resolve the symlink at the `.claude-code-ui` level (which exists before `ai-master/` is created), then append `ai-master`:

```typescript
import { realpathSync } from 'fs';

const ccuiDataDir = path.join(process.cwd(), '.claude-code-ui');
let resolvedCcuiDataDir: string;
try {
  resolvedCcuiDataDir = realpathSync(ccuiDataDir);
} catch {
  resolvedCcuiDataDir = ccuiDataDir; // fallback if not yet created
}
export const AI_MASTER_WORKSPACE = path.join(resolvedCcuiDataDir, 'ai-master');
```

**Why resolve at `.claude-code-ui` level**: The `ai-master/` subdirectory may not exist yet at import time (created later by `ensureAIMasterWorkspace`). But `.claude-code-ui/` is created by the deployment/entrypoint script before the server starts. Resolving the parent avoids ENOENT.

### Change 2: Extend `ProjectConfig` Interface

**File**: `server/projects/config.ts`

Add `isAIMaster` flag:

```typescript
interface ProjectConfig {
  [projectName: string]: {
    displayName?: string;
    manuallyAdded?: boolean;
    originalPath?: string;
    path?: string;
    isAIMaster?: boolean; // NEW
  };
}
```

### Change 3: Register AI Master in `project-config.json`

**File**: `server/index/ai-master.ts`

After creating the workspace directory, register it:

```typescript
import { updateProjectConfig } from '@server/projects/config';
import { pathToProjectName } from '@server/projects/discovery';

// Inside ensureAIMasterWorkspace, after mkdir succeeds:
const projectName = pathToProjectName(AI_MASTER_WORKSPACE);
await updateProjectConfig((cfg) => {
  cfg[projectName] = {
    ...cfg[projectName],
    originalPath: AI_MASTER_WORKSPACE,
    isAIMaster: true,
  };
  return cfg;
});
```

This ensures `extractProjectDirectory` finds the `originalPath` via the config check (line 375 of `discovery.ts`) and never falls through to the fragile `replace(/-/g, '/')` fallback.

### Change 4: Backend Filtering in `listProjects`

**File**: `server/services/project-service.ts`

Filter out AI Master projects before returning:

```typescript
// After building the result list, before caching:
const config = await loadProjectConfig();
result = result.filter((p) => {
  // Check by path match against any config entry marked as AI Master
  const aiMasterPaths = Object.values(config)
    .filter((c) => c.isAIMaster)
    .map((c) => c.originalPath);
  return !aiMasterPaths.includes(p.path);
});
```

AI Master no longer appears in `/api/projects` responses at all.

### Change 5: Simplify Frontend

**File**: `src/hooks/useProjects.ts`

Remove the `filterAIMasterProjects` call and the marker-based filtering logic. The frontend still:

1. Fetches `/api/ai-master/workspace` to get the (now resolved) workspace path
2. Creates a virtual AI Master entry via `createVirtualAIMaster()` if needed
3. But no longer needs to filter discovered projects — the backend already excluded AI Master

```typescript
// REMOVE these lines:
// const projectFilter = createProjectFilter(currentAIMasterPath);
// data = projectFilter.filterAIMasterProjects(data);
// if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(data)) { ... }

// KEEP (simplified):
// Always add virtual AI Master since backend never includes it
if (currentAIMasterPath) {
  const virtualAIMaster = createVirtualAIMaster(currentAIMasterPath);
  if (virtualAIMaster) {
    data.unshift(virtualAIMaster);
  }
}
```

**File**: `src/utils/projectFilter.ts`

Simplify: remove `filterAIMasterProjects`, `hasCurrentAIMaster`, `AI_MASTER_PATH_MARKER`. Keep `createVirtualAIMaster` (refactored to take path as parameter) and `isAIMasterProject` (updated to use path equality, not marker substring).

### Change 6: Unify `permission-approval.ts`

**File**: `server/claude-sdk/permission-approval.ts`

Replace the local `AI_MASTER_WORKSPACE` definition with an import from `config.ts`:

```typescript
// REMOVE: const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');
import { AI_MASTER_WORKSPACE } from '@server/index/config';
```

## Files Changed

| File                                       | Change Type                              | Risk |
| ------------------------------------------ | ---------------------------------------- | ---- |
| `server/index/config.ts`                   | Resolve symlink on `AI_MASTER_WORKSPACE` | Low  |
| `server/projects/config.ts`                | Add `isAIMaster` to interface            | None |
| `server/index/ai-master.ts`                | Register AI Master in project config     | Low  |
| `server/services/project-service.ts`       | Filter AI Master from project list       | Low  |
| `src/hooks/useProjects.ts`                 | Remove frontend filtering logic          | Low  |
| `src/utils/projectFilter.ts`               | Simplify (remove marker-based checks)    | Low  |
| `server/claude-sdk/permission-approval.ts` | Import instead of local definition       | None |

## Out of Scope

- The `replace(/-/g, '/')` fallback bug in `extractProjectDirectory` — separate issue, not triggered in practice when `originalPath` is set in config
- AI Master removal — evaluated separately, not in this fix
- Template hardcoded example paths (`/Users/dingfei/...`) — cosmetic, not a runtime issue

## Testing

1. **Symlink environment**: Verify AI Master appears once in sidebar when `.claude-code-ui` is a symlink
2. **Non-symlink environment**: Verify no regression — AI Master still appears correctly
3. **Fresh environment**: Verify AI Master appears even with no prior JSONL sessions
4. **Multiple worktrees**: Verify each worktree's AI Master is independent
5. **project-config.json**: Verify `isAIMaster: true` is written after startup
