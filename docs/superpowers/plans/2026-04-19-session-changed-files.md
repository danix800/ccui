# Session Changed Files — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show which files a session modified, extracted from JSONL `file-history-snapshot` entries, in the right-side outline panel.

**Architecture:** New backend function reads cached JSONL entries, filters `file-history-snapshot` type, aggregates `trackedFileBackups` into a deduplicated file list. New API endpoint exposes this. Frontend adds a `'files'` view mode tab to `SessionOutlinePanel` with a lazy-fetched file list.

**Tech Stack:** Express route + `sessionEntryCache` (existing) for backend; React + TailwindCSS for frontend; Zod schema in shared layer.

**Spec:** `docs/superpowers/specs/2026-04-19-session-changed-files-design.md`

---

## File Map

| Action | File                                                              | Responsibility                                                                  |
| ------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Create | `server/projects/changed-files.ts`                                | Aggregation logic: parse file-history-snapshot entries → `ChangedFilesResponse` |
| Create | `shared/models/api/changed-files.ts`                              | Zod schemas + TypeScript types for API response                                 |
| Modify | `server/projects/index.ts`                                        | Re-export `getSessionChangedFiles`                                              |
| Modify | `server/routes/internal/projects.ts:195`                          | Add `GET .../outline/changed-files` route                                       |
| Modify | `src/utils/api.ts:170`                                            | Add `sessionChangedFiles()` fetch function                                      |
| Create | `src/features/chat/components/OutlineFiles/ChangedFileRow.tsx`    | Single file row component                                                       |
| Create | `src/features/chat/components/OutlineFiles/ChangedFilesList.tsx`  | Main container with summary header + file rows                                  |
| Create | `src/features/chat/components/OutlineFiles/index.ts`              | Barrel export                                                                   |
| Modify | `src/features/chat/hooks/useSessionOutline.ts`                    | Add `changedFiles` state + fetch logic                                          |
| Modify | `src/features/chat/components/SessionOutlinePanel.tsx:32,658-691` | Add `'files'` to `OutlineViewMode`, add `F` button, render `ChangedFilesList`   |

---

### Task 1: Shared Types (Zod Schemas)

**Files:**

- Create: `shared/models/api/changed-files.ts`

- [ ] **Step 1: Create the Zod schema file**

```typescript
// shared/models/api/changed-files.ts
import { z } from 'zod';

export const ChangedFileEntrySchema = z.object({
  path: z.string(),
  relativePath: z.string(),
  status: z.enum(['added', 'modified']),
  firstSeenAt: z.string(),
  latestVersion: z.number(),
});

export type ChangedFileEntry = z.infer<typeof ChangedFileEntrySchema>;

export const ChangedFilesResponseSchema = z.object({
  files: z.array(ChangedFileEntrySchema),
  totalFiles: z.number(),
});

export type ChangedFilesResponse = z.infer<typeof ChangedFilesResponseSchema>;
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors related to `shared/models/api/changed-files.ts`

- [ ] **Step 3: Commit**

```bash
git add shared/models/api/changed-files.ts
git commit -m "feat(changed-files): add Zod schemas for changed files API"
```

---

### Task 2: Backend Aggregation Logic

**Files:**

- Create: `server/projects/changed-files.ts`
- Modify: `server/projects/index.ts`

- [ ] **Step 1: Create the aggregation function**

```typescript
// server/projects/changed-files.ts
import os from 'os';
import path from 'path';

import { sessionEntryCache } from '@server/services/session-entry-cache';
import { extractProjectDirectory } from '@server/projects/discovery';
import { createLogger } from '@server/utils/logger';

import type { ChangedFilesResponse, ChangedFileEntry } from '@shared/models/api/changed-files';

const log = createLogger(import.meta.url);

interface TrackedFileBackup {
  backupFileName: string | null;
  version: number;
  backupTime: string;
}

interface FileHistorySnapshot {
  messageId: string;
  trackedFileBackups: Record<string, TrackedFileBackup>;
  timestamp: string;
}

interface FileHistoryEntry {
  type: 'file-history-snapshot';
  messageId: string;
  snapshot: FileHistorySnapshot;
  isSnapshotUpdate: boolean;
}

/**
 * Extract changed files from a session's JSONL file-history-snapshot entries.
 * Aggregates all trackedFileBackups across all snapshots into a deduplicated file list.
 */
export async function getSessionChangedFiles(
  projectName: string,
  sessionId: string
): Promise<ChangedFilesResponse> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  let rawEntries;
  try {
    rawEntries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { files: [], totalFiles: 0 };
    }
    throw error;
  }

  // Filter file-history-snapshot entries
  const snapshotEntries = rawEntries.filter(
    (e) => e.type === 'file-history-snapshot'
  ) as unknown as FileHistoryEntry[];

  if (snapshotEntries.length === 0) {
    return { files: [], totalFiles: 0 };
  }

  // Aggregate: deduplicate by file path, track first seen time and max version
  const fileMap = new Map<
    string,
    { status: 'added' | 'modified'; firstSeenAt: string; latestVersion: number }
  >();

  for (const entry of snapshotEntries) {
    const backups = entry.snapshot?.trackedFileBackups;
    if (!backups) continue;

    for (const [filePath, backup] of Object.entries(backups)) {
      const existing = fileMap.get(filePath);
      if (!existing) {
        fileMap.set(filePath, {
          status: backup.backupFileName === null ? 'added' : 'modified',
          firstSeenAt: backup.backupTime || entry.snapshot.timestamp,
          latestVersion: backup.version,
        });
      } else {
        // Update latestVersion if higher
        if (backup.version > existing.latestVersion) {
          existing.latestVersion = backup.version;
        }
      }
    }
  }

  // Resolve project directory for relative paths
  let projectRoot: string;
  try {
    projectRoot = await extractProjectDirectory(projectName);
  } catch {
    projectRoot = '';
  }

  // Build response, sorted alphabetically by relativePath
  const files: ChangedFileEntry[] = Array.from(fileMap.entries())
    .map(([filePath, info]) => ({
      path: filePath,
      relativePath:
        projectRoot && filePath.startsWith(projectRoot)
          ? filePath.slice(projectRoot.length + 1) // +1 for trailing /
          : filePath,
      status: info.status,
      firstSeenAt: info.firstSeenAt,
      latestVersion: info.latestVersion,
    }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  log.debug('getSessionChangedFiles', { sessionId, totalFiles: files.length });

  return { files, totalFiles: files.length };
}
```

- [ ] **Step 2: Add export to barrel file**

In `server/projects/index.ts`, add to the Claude sessions section:

```typescript
// Changed files
export { getSessionChangedFiles } from '@server/projects/changed-files';
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add server/projects/changed-files.ts server/projects/index.ts
git commit -m "feat(changed-files): add backend aggregation for file-history-snapshot entries"
```

---

### Task 3: API Route

**Files:**

- Modify: `server/routes/internal/projects.ts`

- [ ] **Step 1: Add the route handler**

Insert after the existing `outline/raw` route (around line 220), before the delete session route:

```typescript
// Get session changed files (from file-history-snapshot entries)
router.get(
  '/projects/:projectName/sessions/:sessionId/outline/changed-files',
  localhostOnly,
  async (req: Request, res: Response) => {
    try {
      const { projectName, sessionId: rawSessionId } = req.params;
      const sessionId = await resolveToProviderSessionId(rawSessionId);
      const result = await getSessionChangedFiles(projectName, sessionId);
      res.json(result);
    } catch (error) {
      log.error('Error fetching session changed files:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

Add import at the top of the file (alongside existing imports from `@server/projects/`):

```typescript
import { getSessionChangedFiles } from '@server/projects/changed-files';
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors

- [ ] **Step 3: Manual test — start dev server and hit the endpoint**

Run: `npm run dev:start` (if not already running)

Then test with a session known to have file-history-snapshot data:

```bash
curl -s http://localhost:<port>/api/internal/projects/<projectName>/sessions/<sessionId>/outline/changed-files | python3 -m json.tool
```

Expected: JSON with `files` array and `totalFiles` count. If the session has no checkpoint data, expect `{ "files": [], "totalFiles": 0 }`.

- [ ] **Step 4: Commit**

```bash
git add server/routes/internal/projects.ts
git commit -m "feat(changed-files): add GET outline/changed-files API endpoint"
```

---

### Task 4: Frontend API Function

**Files:**

- Modify: `src/utils/api.ts`

- [ ] **Step 1: Add the fetch function**

Insert after the `sessionOutlineRaw` function (around line 172):

```typescript
  sessionChangedFiles: (
    projectPath: string,
    sessionId: string
  ): Promise<Response> => {
    return authenticatedFetch(
      `/api/projects/${pathToProjectName(projectPath)}/sessions/${sessionId}/outline/changed-files`
    );
  },
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/utils/api.ts
git commit -m "feat(changed-files): add frontend API function for changed files"
```

---

### Task 5: Frontend Components — ChangedFileRow and ChangedFilesList

**Files:**

- Create: `src/features/chat/components/OutlineFiles/ChangedFileRow.tsx`
- Create: `src/features/chat/components/OutlineFiles/ChangedFilesList.tsx`
- Create: `src/features/chat/components/OutlineFiles/index.ts`

- [ ] **Step 1: Create ChangedFileRow component**

```tsx
// src/features/chat/components/OutlineFiles/ChangedFileRow.tsx
import React from 'react';

import type { ChangedFileEntry } from '@shared/models/api/changed-files';

function fileExtension(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot >= 0 ? filePath.slice(dot + 1) : '';
}

function formatRelativeTime(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(isoString).toLocaleDateString();
}

interface ChangedFileRowProps {
  file: ChangedFileEntry;
}

const ChangedFileRow: React.FC<ChangedFileRowProps> = ({ file }) => {
  const ext = fileExtension(file.relativePath);
  const fileName = file.relativePath.split('/').pop() || file.relativePath;
  const dirPath = file.relativePath.includes('/')
    ? file.relativePath.slice(0, file.relativePath.lastIndexOf('/'))
    : '';

  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800/50 group text-xs"
      title={file.path}
    >
      {/* File icon area */}
      <span className="text-gray-400 dark:text-gray-500 flex-shrink-0 w-4 text-center font-mono text-[10px]">
        {ext ? `.${ext}` : ''}
      </span>

      {/* File path */}
      <div className="flex-1 min-w-0 truncate">
        <span className="text-gray-800 dark:text-gray-200">{fileName}</span>
        {dirPath && <span className="text-gray-400 dark:text-gray-500 ml-1">{dirPath}/</span>}
      </div>

      {/* Status badge */}
      <span
        className={`flex-shrink-0 text-[10px] font-mono font-semibold px-1 rounded ${
          file.status === 'added'
            ? 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30'
            : 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30'
        }`}
      >
        {file.status === 'added' ? 'A' : 'M'}
      </span>

      {/* Timestamp */}
      <span className="flex-shrink-0 text-[10px] text-gray-400 dark:text-gray-500 tabular-nums hidden group-hover:inline">
        {formatRelativeTime(file.firstSeenAt)}
      </span>
    </div>
  );
};

export default ChangedFileRow;
```

- [ ] **Step 2: Create ChangedFilesList component**

```tsx
// src/features/chat/components/OutlineFiles/ChangedFilesList.tsx
import React from 'react';
import { useTranslation } from 'react-i18next';

import ChangedFileRow from './ChangedFileRow';

import type { ChangedFilesResponse } from '@shared/models/api/changed-files';

interface ChangedFilesListProps {
  data: ChangedFilesResponse | null;
  isLoading: boolean;
}

const ChangedFilesList: React.FC<ChangedFilesListProps> = ({ data, isLoading }) => {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8 text-xs text-gray-400 dark:text-gray-500">
        Loading...
      </div>
    );
  }

  if (!data || data.files.length === 0) {
    return (
      <div className="px-3 py-6 text-center">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          No file changes tracked for this session
        </p>
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
          File tracking requires Claude Code CLI with checkpointing enabled
        </p>
      </div>
    );
  }

  const addedCount = data.files.filter((f) => f.status === 'added').length;
  const modifiedCount = data.files.filter((f) => f.status === 'modified').length;

  return (
    <div className="flex flex-col overflow-hidden h-full">
      {/* Summary */}
      <div className="px-3 py-1.5 text-[11px] text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
        {data.totalFiles} file{data.totalFiles !== 1 ? 's' : ''} changed
        <span className="ml-1">
          (
          {modifiedCount > 0 && (
            <span className="text-amber-600 dark:text-amber-400">{modifiedCount} modified</span>
          )}
          {modifiedCount > 0 && addedCount > 0 && ', '}
          {addedCount > 0 && (
            <span className="text-green-600 dark:text-green-400">{addedCount} added</span>
          )}
          )
        </span>
      </div>

      {/* File list */}
      <div className="flex-1 overflow-y-auto">
        {data.files.map((file) => (
          <ChangedFileRow key={file.path} file={file} />
        ))}
      </div>
    </div>
  );
};

export default ChangedFilesList;
```

- [ ] **Step 3: Create barrel export**

```typescript
// src/features/chat/components/OutlineFiles/index.ts
export { default as ChangedFilesList } from './ChangedFilesList';
export { default as ChangedFileRow } from './ChangedFileRow';
```

- [ ] **Step 4: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/features/chat/components/OutlineFiles/
git commit -m "feat(changed-files): add ChangedFilesList and ChangedFileRow components"
```

---

### Task 6: Hook — Add Changed Files Fetch to useSessionOutline

**Files:**

- Modify: `src/features/chat/hooks/useSessionOutline.ts`

- [ ] **Step 1: Add changed files state and fetch logic**

At the top of `useSessionOutline.ts`, add import:

```typescript
import { ChangedFilesResponseSchema } from '@shared/models/api/changed-files';
import type { ChangedFilesResponse } from '@shared/models/api/changed-files';
```

Inside the `useSessionOutline` function, after the existing raw-mode state (around where tree/raw data states are), add:

```typescript
// ======== Files mode (changed files) ========
const [changedFilesData, setChangedFilesData] = useState<ChangedFilesResponse | null>(null);
const [isChangedFilesLoading, setIsChangedFilesLoading] = useState(false);
const changedFilesFetchedRef = useRef(false);

const fetchChangedFiles = useCallback(async () => {
  if (!sessionId || !projectName) return;
  setIsChangedFilesLoading(true);
  try {
    const res = await api.sessionChangedFiles(projectName, sessionId);
    if (!res.ok) {
      log.error('failed to fetch changed files', { status: res.status });
      setChangedFilesData(null);
      return;
    }
    const raw = await res.json();
    const parsed = ChangedFilesResponseSchema.safeParse(raw);
    if (!parsed.success) {
      log.error('invalid changed files response', { err: parsed.error });
      setChangedFilesData(null);
      return;
    }
    setChangedFilesData(parsed.data);
  } catch (err) {
    log.error('failed to fetch changed files', { err });
    setChangedFilesData(null);
  } finally {
    setIsChangedFilesLoading(false);
  }
}, [sessionId, projectName]);
```

Add the changed files data to the returned object:

```typescript
return {
  // ... existing returns ...
  changedFilesData,
  isChangedFilesLoading,
  fetchChangedFiles,
  changedFilesFetchedRef,
};
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/features/chat/hooks/useSessionOutline.ts
git commit -m "feat(changed-files): add changed files fetch logic to useSessionOutline"
```

---

### Task 7: Wire Up — SessionOutlinePanel + ChatInterface

**Files:**

- Modify: `src/features/chat/components/SessionOutlinePanel.tsx`
- Modify: `src/features/chat/components/ChatInterface.tsx`

- [ ] **Step 1: Update SessionOutlinePanel**

**1a.** Add import at top:

```typescript
import { ChangedFilesList } from '@/features/chat/components/OutlineFiles';
import type { ChangedFilesResponse } from '@shared/models/api/changed-files';
```

**1b.** Update `OutlineViewMode` type (line 32):

```typescript
type OutlineViewMode = 'linear' | 'tree' | 'raw' | 'files';
```

**1c.** Add new props to `SessionOutlinePanelProps` interface:

```typescript
  // Files mode props
  changedFilesData?: ChangedFilesResponse | null;
  isChangedFilesLoading?: boolean;
  onFetchChangedFiles?: () => void;
```

**1d.** Destructure new props in the component function:

```typescript
  changedFilesData,
  isChangedFilesLoading,
  onFetchChangedFiles,
```

**1e.** Add lazy-fetch effect for files mode (alongside existing raw mode lazy-fetch, around line 630):

```typescript
// Auto-fetch changed files on first switch to files mode
const changedFilesFetchedRef = useRef(false);
useEffect(() => {
  if (viewMode === 'files' && !changedFilesFetchedRef.current && onFetchChangedFiles) {
    changedFilesFetchedRef.current = true;
    onFetchChangedFiles();
  }
}, [viewMode, onFetchChangedFiles]);
```

**1f.** Add `F` button in the view mode toggle group (after the `R` button, around line 691):

```tsx
<button
  onClick={() => setViewMode('files')}
  className={`text-[10px] px-1.5 py-0.5 ${
    viewMode === 'files'
      ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
      : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
  }`}
  title="Changed Files"
>
  F
</button>
```

**1g.** Add files view rendering in the content area (alongside existing `viewMode === 'raw'` conditional rendering):

```tsx
{
  viewMode === 'files' && (
    <ChangedFilesList data={changedFilesData ?? null} isLoading={isChangedFilesLoading ?? false} />
  );
}
```

**1h.** Reset `changedFilesFetchedRef` when session changes (alongside existing `rawFetchedRef` reset, around line 470):

```typescript
changedFilesFetchedRef.current = false;
```

- [ ] **Step 2: Update ChatInterface to pass new props**

In `ChatInterface.tsx`, destructure the new values from `useSessionOutline` (around line 659 area):

```typescript
  const {
    // ... existing destructured values ...
    changedFilesData,
    isChangedFilesLoading,
    fetchChangedFiles,
  } = useSessionOutline({ ... });
```

Pass them to `SessionOutlinePanel` (around line 2311):

```tsx
changedFilesData = { changedFilesData };
isChangedFilesLoading = { isChangedFilesLoading };
onFetchChangedFiles = { fetchChangedFiles };
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit --pretty 2>&1 | head -20`
Expected: No errors

- [ ] **Step 4: Run full quality check**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format)

- [ ] **Step 5: Commit**

```bash
git add src/features/chat/components/SessionOutlinePanel.tsx src/features/chat/components/ChatInterface.tsx
git commit -m "feat(changed-files): wire up Files tab in SessionOutlinePanel"
```

---

### Task 8: Manual End-to-End Test

- [ ] **Step 1: Start dev server**

Run: `npm run dev:start` (if not already running)

- [ ] **Step 2: Open a session with checkpoint data in the browser**

Navigate to the UI, open a Claude Code CLI session that has file-history-snapshot data (e.g., session `46de0bd5-c9d6-44e8-a6bb-a7cebe36e453` from the earlier investigation).

- [ ] **Step 3: Open the right-side outline panel, click the `F` tab**

Verify:

- The `F` button appears in the `[ L ] [ T ] [ R ] [ F ]` toggle bar
- Clicking `F` shows the changed files list
- Summary line shows correct count and status breakdown
- File rows show relative paths, status badges (`A` green / `M` amber)
- Hovering a file row shows the full path as tooltip and the relative timestamp

- [ ] **Step 4: Test empty state**

Open a session without checkpoint data. Click `F` tab.

Verify:

- Shows "No file changes tracked for this session" empty state

- [ ] **Step 5: Test with active session**

Start a new CLI session that modifies files. While it's running, open it in the UI and switch to `F` tab.

Verify:

- Files appear as the session makes changes (after debounce refresh)
- Switching between tabs (`L` → `F` → `L`) works without errors
