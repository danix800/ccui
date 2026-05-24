# AI Master Symlink Identity Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix duplicate AI Master entries in the sidebar when `.claude-code-ui` is a symlink, by switching from path-marker-based identification to explicit backend registration and filtering.

**Architecture:** Resolve symlinks on `AI_MASTER_WORKSPACE` at startup, register AI Master with an `isAIMaster` flag in `project-config.json`, filter it out of `/api/projects` in the backend, and simplify frontend to always use a virtual entry sourced from the dedicated `/api/ai-master/workspace` endpoint.

**Tech Stack:** Node.js, TypeScript, React

---

### Task 1: Resolve AI_MASTER_WORKSPACE symlink in config.ts

**Files:**

- Modify: `server/index/config.ts:55-57`

- [ ] **Step 1: Update AI_MASTER_WORKSPACE to resolve symlinks**

In `server/index/config.ts`, replace lines 55-57:

```typescript
// AI Master workspace directory - project-level for worktree isolation
// Uses process.cwd() to support multiple worktrees with independent AI Master configs
export const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');
```

With:

```typescript
// AI Master workspace directory - project-level for worktree isolation
// Resolve symlinks at the .claude-code-ui level to match Claude CLI's realpath behavior.
// The ai-master/ subdirectory may not exist yet (created by ensureAIMasterWorkspace),
// but .claude-code-ui/ is created by entrypoint scripts before the server starts.
const _ccuiDataDir = path.join(process.cwd(), '.claude-code-ui');
let _resolvedCcuiDataDir: string;
try {
  _resolvedCcuiDataDir = fs.realpathSync(_ccuiDataDir);
} catch {
  _resolvedCcuiDataDir = _ccuiDataDir;
}
export const AI_MASTER_WORKSPACE = path.join(_resolvedCcuiDataDir, 'ai-master');
```

Note: `fs` is already imported at line 7 of `config.ts`.

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS — no type errors.

- [ ] **Step 3: Commit**

```bash
git add server/index/config.ts
git commit -m "fix: resolve symlinks on AI_MASTER_WORKSPACE to match CLI behavior"
```

---

### Task 2: Add isAIMaster flag to ProjectConfig interface

**Files:**

- Modify: `server/projects/config.ts:25-32`

- [ ] **Step 1: Extend the ProjectConfig interface**

In `server/projects/config.ts`, replace lines 25-32:

```typescript
interface ProjectConfig {
  [projectName: string]: {
    displayName?: string;
    manuallyAdded?: boolean;
    originalPath?: string;
    path?: string;
  };
}
```

With:

```typescript
interface ProjectConfig {
  [projectName: string]: {
    displayName?: string;
    manuallyAdded?: boolean;
    originalPath?: string;
    path?: string;
    isAIMaster?: boolean;
  };
}
```

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS — optional field addition is backwards compatible.

- [ ] **Step 3: Commit**

```bash
git add server/projects/config.ts
git commit -m "feat: add isAIMaster flag to ProjectConfig interface"
```

---

### Task 3: Register AI Master in project-config.json on startup

**Files:**

- Modify: `server/index/ai-master.ts:1-14,93-100`

- [ ] **Step 1: Add imports for config registration**

In `server/index/ai-master.ts`, add to the import block (after line 11):

```typescript
import { updateProjectConfig } from '@server/projects/config';
import { pathToProjectName } from '@shared/utils/project-name';
```

- [ ] **Step 2: Register AI Master after workspace directory creation**

In `server/index/ai-master.ts`, inside `ensureAIMasterWorkspace`, add after line 96 (`await fsPromises.mkdir(AI_MASTER_WORKSPACE, { recursive: true });`):

```typescript
// Register AI Master in project config so the backend can filter it
// from the regular projects list. Uses the resolved path from config.ts.
const aiMasterProjectName = pathToProjectName(AI_MASTER_WORKSPACE);
await updateProjectConfig((cfg) => {
  cfg[aiMasterProjectName] = {
    ...cfg[aiMasterProjectName],
    originalPath: AI_MASTER_WORKSPACE,
    isAIMaster: true,
  };
  return cfg;
});
log.info('AI Master registered in project config', { path: AI_MASTER_WORKSPACE });
```

- [ ] **Step 3: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add server/index/ai-master.ts
git commit -m "feat: register AI Master in project-config.json on startup"
```

---

### Task 4: Filter AI Master from listProjects in the backend

**Files:**

- Modify: `server/services/project-service.ts:10-20,316-326`

- [ ] **Step 1: Add import for loadProjectConfig**

In `server/services/project-service.ts`, add to the import block:

```typescript
import { loadProjectConfig } from '@server/projects/config';
```

- [ ] **Step 2: Filter AI Master projects before caching**

In `server/services/project-service.ts`, inside `listProjects`, replace lines 319-325:

```typescript
// Update cache
this.projectCache.set(cacheKey, {
  data: result,
  timestamp: Date.now(),
});

return result;
```

With:

```typescript
// Filter out AI Master projects — they are managed separately via /api/ai-master/workspace
const projectConfig = await loadProjectConfig();
const aiMasterPaths = new Set(
  Object.values(projectConfig)
    .filter((c) => c.isAIMaster)
    .map((c) => c.originalPath)
    .filter((p): p is string => !!p)
);
if (aiMasterPaths.size > 0) {
  result = result.filter((p) => !aiMasterPaths.has(p.path));
}

// Update cache
this.projectCache.set(cacheKey, {
  data: result,
  timestamp: Date.now(),
});

return result;
```

- [ ] **Step 3: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add server/services/project-service.ts
git commit -m "fix: filter AI Master projects from listProjects in backend"
```

---

### Task 5: Simplify frontend — remove marker-based filtering

**Files:**

- Modify: `src/utils/projectFilter.ts` (full rewrite)
- Modify: `src/hooks/useProjects.ts:7,107-117,183-192,248-276`

- [ ] **Step 1: Rewrite projectFilter.ts**

Replace the entire content of `src/utils/projectFilter.ts` with:

```typescript
/**
 * ProjectFilter utility — creates a virtual AI Master entry for the sidebar.
 * Backend filters AI Master from the projects list; frontend only needs to add the virtual entry.
 */

import type { ProjectListItem } from '@shared/models';

/**
 * Create a virtual AI Master project entry for the sidebar.
 * @param currentAIMasterPath - The resolved AI Master workspace path from the server
 * @returns Virtual AI Master project, or null if path is not available
 */
export const createVirtualAIMaster = (
  currentAIMasterPath: string | null
): ProjectListItem | null => {
  if (!currentAIMasterPath) return null;

  return {
    id: currentAIMasterPath.replace(/\//g, '-').replace(/^-/, ''),
    name: currentAIMasterPath.replace(/\//g, '-').replace(/^-/, ''),
    displayName: 'AI Master',
    path: currentAIMasterPath,
    type: 'local',
    created_at: new Date().toISOString(),
    sessions: [],
    sessionMeta: { hasMore: false, totalCount: 0 },
    isVirtual: true,
  };
};

/**
 * Check if a project is an AI Master project by comparing against the known path.
 * @param project - Project to check
 * @param currentAIMasterPath - The resolved AI Master workspace path
 * @returns True if project is AI Master
 */
export const isAIMasterProject = (
  project: ProjectListItem,
  currentAIMasterPath: string | null
): boolean => {
  if (!currentAIMasterPath) return false;
  return (project.path || '') === currentAIMasterPath;
};
```

- [ ] **Step 2: Update useProjects.ts imports**

In `src/hooks/useProjects.ts`, replace line 7:

```typescript
import { createProjectFilter } from '@/utils/projectFilter';
```

With:

```typescript
import { createVirtualAIMaster } from '@/utils/projectFilter';
```

- [ ] **Step 3: Simplify fetchProjects AI Master handling**

In `src/hooks/useProjects.ts`, replace lines 107-117:

```typescript
const currentAIMasterPath = currentAIMasterPathRef.current;
const projectFilter = createProjectFilter(currentAIMasterPath);

// Filter AI Master projects and add virtual entry if needed
data = projectFilter.filterAIMasterProjects(data);
if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(data)) {
  const virtualAIMaster = projectFilter.createVirtualAIMaster();
  if (virtualAIMaster) {
    data.unshift(virtualAIMaster);
  }
}
```

With:

```typescript
// Add virtual AI Master entry — backend already filters AI Master from the list
const currentAIMasterPath = currentAIMasterPathRef.current;
if (currentAIMasterPath) {
  const virtualAIMaster = createVirtualAIMaster(currentAIMasterPath);
  if (virtualAIMaster) {
    data.unshift(virtualAIMaster);
  }
}
```

- [ ] **Step 4: Simplify refreshProjects AI Master handling**

In `src/hooks/useProjects.ts`, replace lines 183-192:

```typescript
const projectFilter = createProjectFilter(currentAIMasterPath);
freshProjects = projectFilter.filterAIMasterProjects(freshProjects);

// Add virtual AI Master if not already present
if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(freshProjects)) {
  const virtualAIMaster = projectFilter.createVirtualAIMaster();
  if (virtualAIMaster) {
    freshProjects.unshift(virtualAIMaster);
  }
}
```

With:

```typescript
// Add virtual AI Master entry — backend already filters AI Master from the list
if (currentAIMasterPath) {
  const virtualAIMaster = createVirtualAIMaster(currentAIMasterPath);
  if (virtualAIMaster) {
    freshProjects.unshift(virtualAIMaster);
  }
}
```

- [ ] **Step 5: Simplify updateProjectsFromWebSocket AI Master handling**

In `src/hooks/useProjects.ts`, replace lines 248-276 (inside `updateProjectsFromWebSocket`):

```typescript
if (hasActive) {
  const currentAIMasterPath = currentAIMasterPathRef.current;
  const projectFilter = createProjectFilter(currentAIMasterPath);
  const filteredProjects = projectFilter.filterAIMasterProjects(updatedProjects);
  const currentProjects = projectsRef.current;

  const isAdditiveUpdate = isUpdateAdditive(
    currentProjects,
    filteredProjects,
    selectedProject,
    selectedSession
  );

  if (!isAdditiveUpdate) {
    return { shouldUpdate: false };
  }
}

// Update projects state with filtered data from WebSocket
const currentAIMasterPath = currentAIMasterPathRef.current;
const projectFilter = createProjectFilter(currentAIMasterPath);
const filteredUpdatedProjects = projectFilter.filterAIMasterProjects(updatedProjects);

// Add virtual AI Master if needed (same as fetchProjects/refreshProjects)
if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(filteredUpdatedProjects)) {
  const virtualAIMaster = projectFilter.createVirtualAIMaster();
  if (virtualAIMaster) {
    filteredUpdatedProjects.unshift(virtualAIMaster);
  }
}
```

With:

```typescript
if (hasActive) {
  const currentProjects = projectsRef.current;

  const isAdditiveUpdate = isUpdateAdditive(
    currentProjects,
    updatedProjects,
    selectedProject,
    selectedSession
  );

  if (!isAdditiveUpdate) {
    return { shouldUpdate: false };
  }
}

// Add virtual AI Master entry — backend already filters AI Master from the list
const currentAIMasterPath = currentAIMasterPathRef.current;
const filteredUpdatedProjects = [...updatedProjects];
if (currentAIMasterPath) {
  const virtualAIMaster = createVirtualAIMaster(currentAIMasterPath);
  if (virtualAIMaster) {
    filteredUpdatedProjects.unshift(virtualAIMaster);
  }
}
```

- [ ] **Step 6: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/utils/projectFilter.ts src/hooks/useProjects.ts
git commit -m "refactor: simplify frontend AI Master handling, remove marker-based filtering"
```

---

### Task 6: Unify permission-approval.ts AI_MASTER_WORKSPACE

**Files:**

- Modify: `server/claude-sdk/permission-approval.ts:158`

- [ ] **Step 1: Replace local definition with import**

In `server/claude-sdk/permission-approval.ts`, remove line 158:

```typescript
const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');
```

And add to the existing import block at the top of the file:

```typescript
import { AI_MASTER_WORKSPACE } from '@server/index/config';
```

Check if the `path` import and `process.cwd()` are still used elsewhere in the file. If not, remove unused imports.

- [ ] **Step 2: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add server/claude-sdk/permission-approval.ts
git commit -m "refactor: import AI_MASTER_WORKSPACE from config instead of local definition"
```

---

### Task 7: Update projectFilter tests

**Files:**

- Modify: `src/__tests__/utils/projectFilter.test.ts`

- [ ] **Step 1: Rewrite tests to match new API**

Replace the entire content of `src/__tests__/utils/projectFilter.test.ts` with:

```typescript
import { describe, it, expect } from 'vitest';
import { createVirtualAIMaster, isAIMasterProject } from '@/utils/projectFilter';
import type { ProjectListItem } from '@shared/models';

const makeProject = (overrides: Partial<ProjectListItem> = {}): ProjectListItem => ({
  id: 'test-id',
  name: 'test-name',
  displayName: 'Test Project',
  path: '/home/user/project',
  type: 'local',
  created_at: '2026-01-01T00:00:00.000Z',
  sessions: [],
  sessionMeta: { hasMore: false, totalCount: 0 },
  ...overrides,
});

describe('createVirtualAIMaster', () => {
  it('returns null when path is null', () => {
    expect(createVirtualAIMaster(null)).toBeNull();
  });

  it('creates virtual entry with correct properties', () => {
    const result = createVirtualAIMaster('/data/ccui-data/ai-master');
    expect(result).not.toBeNull();
    expect(result!.displayName).toBe('AI Master');
    expect(result!.path).toBe('/data/ccui-data/ai-master');
    expect(result!.isVirtual).toBe(true);
    expect(result!.sessions).toEqual([]);
  });

  it('generates id from path', () => {
    const result = createVirtualAIMaster('/data/ccui-data/ai-master');
    expect(result!.id).toBe('data-ccui-data-ai-master');
  });
});

describe('isAIMasterProject', () => {
  it('returns false when currentAIMasterPath is null', () => {
    const project = makeProject({ path: '/data/ccui-data/ai-master' });
    expect(isAIMasterProject(project, null)).toBe(false);
  });

  it('returns true for exact path match', () => {
    const project = makeProject({ path: '/data/ccui-data/ai-master' });
    expect(isAIMasterProject(project, '/data/ccui-data/ai-master')).toBe(true);
  });

  it('returns false for non-matching path', () => {
    const project = makeProject({ path: '/home/user/my-project' });
    expect(isAIMasterProject(project, '/data/ccui-data/ai-master')).toBe(false);
  });

  it('returns false for substring match (not exact)', () => {
    const project = makeProject({ path: '/data/ccui-data/ai-master-extra' });
    expect(isAIMasterProject(project, '/data/ccui-data/ai-master')).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests**

Run: `npx vitest run src/__tests__/utils/projectFilter.test.ts`
Expected: All tests PASS.

- [ ] **Step 3: Commit**

```bash
git add src/__tests__/utils/projectFilter.test.ts
git commit -m "test: update projectFilter tests for new simplified API"
```

---

### Task 8: Run full quality checks

**Files:** None (verification only)

- [ ] **Step 1: Run typecheck + lint + format**

Run: `npm run check`
Expected: PASS — all checks green.

- [ ] **Step 2: Run full test suite**

Run: `npx vitest run`
Expected: All tests pass. If any test imports the old `createProjectFilter` API, update it to use `createVirtualAIMaster` / `isAIMasterProject`.

- [ ] **Step 3: Fix any failures found in Step 1 or 2**

Address each failure individually — do not batch fixes.

- [ ] **Step 4: Final commit (if any fixes applied)**

```bash
git add -A
git commit -m "fix: address lint/test issues from AI Master identity fix"
```
