# Session Changed Files — Design Spec

**Date**: 2026-04-19
**Status**: Draft

## Problem

When a Claude Code session modifies files, there's no way to see at a glance what files were touched. Users want a "git status"-like view per session: which files were added or modified during that session.

## Data Source

Claude Code's file checkpoint system records `file-history-snapshot` entries in the session JSONL transcript. Each entry contains:

```json
{
  "type": "file-history-snapshot",
  "messageId": "<uuid>",
  "snapshot": {
    "messageId": "<uuid>",
    "trackedFileBackups": {
      "/absolute/path/to/file.ts": {
        "backupFileName": "hash@v1", // null = file did not exist before session (added)
        "version": 1,
        "backupTime": "2026-04-16T03:33:05.195Z"
      }
    },
    "timestamp": "2026-04-16T02:46:13.015Z"
  },
  "isSnapshotUpdate": false
}
```

Backup files are stored at `~/.claude/file-history/{sessionId}/{hash}@v{version}`.

**Key rules:**

- `backupFileName === null` → file was **added** (did not exist before the session)
- `backupFileName !== null` → file was **modified** (existed before, backup contains original content)
- Multiple snapshots may reference the same file with increasing version numbers
- Not all sessions have checkpoint data (e.g., some SDK sessions). Graceful degradation: show empty state.

## Scope

**In scope:**

- Backend API to extract changed files from JSONL `file-history-snapshot` entries
- Frontend "Files" view mode in the existing right-side `SessionOutlinePanel`
- Works for both active (running) and historical (completed) sessions

**Out of scope (future):**

- Diff display (backup vs current file content)
- File restore/revert operations
- Git-based fallback for sessions without checkpoint data

## Backend

### New API Endpoint

```
GET /api/internal/projects/:projectName/sessions/:sessionId/outline/changed-files
```

**Response:**

```typescript
interface ChangedFileEntry {
  path: string; // Absolute file path
  relativePath: string; // Relative to project root (for display)
  status: 'added' | 'modified';
  firstSeenAt: string; // ISO timestamp — first snapshot that tracked this file
  latestVersion: number; // Highest version number seen across all snapshots
}

interface ChangedFilesResponse {
  files: ChangedFileEntry[];
  totalFiles: number;
}
```

### Implementation

**Location:** New function in `server/projects/` (e.g., `changed-files.ts`), route handler in `server/routes/internal/projects.ts`.

**Logic:**

1. Resolve session ID (reuse existing `resolveToProviderSessionId`)
2. Read the session JSONL file(s) — reuse existing JSONL reading infrastructure from `discovery.ts`
3. Filter entries where `type === 'file-history-snapshot'`
4. Aggregate all `trackedFileBackups` across all snapshot entries into a deduplicated map keyed by file path
5. For each file: determine `status` (`backupFileName === null` on v1 → `added`, else `modified`), record `firstSeenAt` and `latestVersion`
6. Compute `relativePath` by stripping the project root prefix
7. Sort files by `relativePath` alphabetically
8. Return response

**Edge cases:**

- No `file-history-snapshot` entries found → return `{ files: [], totalFiles: 0 }`
- Session JSONL not found → 404
- File path outside project root → `relativePath` falls back to full `path`

## Frontend

### View Mode Addition

Add a fourth view mode `'files'` to `SessionOutlinePanel`, alongside existing `'linear' | 'tree' | 'raw'`:

```
[ L ] [ T ] [ R ] [ F ]
```

The `F` button uses a file-diff icon (e.g., `FileCode` or `FileDiff` from lucide-react).

### Panel Content

**Header area:**

- Summary line: `3 files changed (2 modified, 1 added)`

**File list:**
Each row displays:

- File type icon (based on extension, e.g., `.ts` → TypeScript icon; fallback to generic file icon)
- `relativePath` — truncated with ellipsis if too long, full path in tooltip
- Status badge: `M` (yellow/amber) for modified, `A` (green) for added
- Timestamp of first modification (relative, e.g., "2m ago" or "14:33")

**Empty state:**

- When `files.length === 0` and data was fetched successfully: "No file changes tracked for this session"
- Subtitle: "File tracking requires Claude Code CLI with checkpointing enabled"

### Data Hook

Extend `useSessionOutline.ts` (or create a new `useChangedFiles.ts` hook):

```typescript
function useChangedFiles(sessionId: string | null) → {
  data: ChangedFilesResponse | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}
```

**Refresh strategy:** Same as other outline modes — debounce 500ms on message count change. Fetch on first switch to `'files'` mode (lazy, like raw mode).

### Component Structure

```
SessionOutlinePanel
  └─ (viewMode === 'files')
       └─ ChangedFilesList
            ├─ ChangedFilesSummary    (header with counts)
            └─ ChangedFileRow[]       (individual file entries)
```

New components in `src/features/chat/components/OutlineFiles/`:

- `ChangedFilesList.tsx` — main container
- `ChangedFileRow.tsx` — single file row
- `index.ts` — barrel export

## Data Flow

```
SessionOutlinePanel (viewMode === 'files')
  → useChangedFiles(sessionId)
    → GET /api/internal/.../outline/changed-files
      → readSessionJsonl() → filter file-history-snapshot → aggregate
    ← ChangedFilesResponse
  → <ChangedFilesList files={data.files} />
```

## Testing

- **Backend:** Unit test for the aggregation logic — given a set of `file-history-snapshot` entries, verify correct `ChangedFilesResponse` output. Cover: no snapshots, single file added, single file modified, multiple files across multiple snapshots, file path outside project root.
- **Frontend:** Manual verification — open a session that has checkpoint data, switch to Files tab, verify file list matches expected changes.
