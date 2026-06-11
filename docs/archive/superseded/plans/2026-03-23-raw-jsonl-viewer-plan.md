---
kind: plan
status: done
owner: dingfei
created: 2026-03-24
updated: 2026-03-24
archived_from: docs/plans/2026-03-23-raw-jsonl-viewer-plan.md
---

# Raw JSONL Viewer Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a "Raw" view mode to the Outline panel that shows original JSONL file entries with filtering, folding, and structural navigation (parentUuid/logicalParentUuid jumping).

**Architecture:** New backend API endpoint (`/outline/raw`) reads JSONL files without filtering metadata entries, returns all entries with summaries and pre-computed parent indexes. Frontend adds a third tab "Raw" to `SessionOutlinePanel` with a new `RawJsonlView` component tree for rendering filterable, collapsible entry cards with clickable UUID links.

**Tech Stack:** Express route handler, Node.js readline streaming, React components, TailwindCSS, Zod schemas

**Design doc:** `docs/plans/2026-03-23-raw-jsonl-viewer-design.md`

---

## Task 1: Add shared types for Raw Outline API

**Files:**

- Modify: `shared/models/api/messages.ts` (after line 256, after `OutlineForestResponse`)

**Step 1: Add Zod schemas and types**

Add at end of file (after `OutlineForestResponse`):

```typescript
// ============================================================================
// RAW JSONL OUTLINE DTOs (Phase 3 — Raw message debugging view)
// ============================================================================

export const RawJsonlFileSchema = z.object({
  id: z.string(),
  label: z.string(),
  entryCount: z.number(),
});
export type RawJsonlFile = z.infer<typeof RawJsonlFileSchema>;

export const RawOutlineEntrySchema = z.object({
  globalIndex: z.number(),
  type: z.string(),
  subtype: z.string().optional(),
  role: z.string().optional(),
  uuid: z.string().optional(),
  parentUuid: z.string().nullable().optional(),
  logicalParentUuid: z.string().optional(),
  timestamp: z.string().optional(),
  summary: z.string(),
  raw: z.record(z.unknown()),
  parentIndex: z.number().optional(),
  logicalParentIndex: z.number().optional(),
});
export type RawOutlineEntry = z.infer<typeof RawOutlineEntrySchema>;

export const RawOutlineResponseSchema = z.object({
  entries: z.array(RawOutlineEntrySchema),
  total: z.number(),
  totalUnfiltered: z.number(),
  hasMore: z.boolean(),
  files: z.array(RawJsonlFileSchema),
  currentFile: z.string(),
  availableTypes: z.array(z.string()),
});
export type RawOutlineResponse = z.infer<typeof RawOutlineResponseSchema>;
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS (no new errors from these additions)

**Step 3: Commit**

```bash
git add shared/models/api/messages.ts
git commit -m "feat(types): add Raw JSONL Outline DTOs for raw message viewer"
```

---

## Task 2: Add backend `getSessionRawEntries()` function

**Files:**

- Modify: `server/projects/claude-sessions.ts` (add new function before the export block at line ~1114)

**Step 1: Implement `getSessionRawEntries`**

Add before the `export {` block (around line 1114):

```typescript
/**
 * Get raw JSONL entries for debugging view — reads ALL entries including
 * metadata types (result, progress, queue-operation, etc.) that are normally
 * filtered out by outline/tree builders.
 */
async function getSessionRawEntries(
  projectName: string,
  sessionId: string,
  options: {
    file?: string; // 'main' | 'agent-{agentId}'
    types?: string[]; // filter by entry type
    offset?: number;
    limit?: number;
  } = {}
): Promise<import('@shared/models/api/messages').RawOutlineResponse> {
  const { file = 'main', types, offset = 0, limit = 200 } = options;

  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  // Discover all available files (main + agent sidechains)
  const files: Array<{ id: string; label: string; filePaths: string[] }> = [];

  try {
    const dirFiles = await fs.readdir(projectDir);

    // Main JSONL files
    const mainJsonlFiles = dirFiles.filter((f) => f.endsWith('.jsonl') && !f.startsWith('agent-'));
    if (mainJsonlFiles.length > 0) {
      files.push({
        id: 'main',
        label: 'Main Session',
        filePaths: mainJsonlFiles.map((f) => path.join(projectDir, f)),
      });
    }

    // Old format agent files: agent-{id}.jsonl in project dir
    const oldAgentFiles = dirFiles.filter((f) => f.endsWith('.jsonl') && f.startsWith('agent-'));
    for (const af of oldAgentFiles) {
      const agentId = af.replace('agent-', '').replace('.jsonl', '');
      files.push({
        id: `agent-${agentId}`,
        label: `Agent: ${agentId.substring(0, 8)}`,
        filePaths: [path.join(projectDir, af)],
      });
    }

    // New format: {sessionId}/subagents/agent-{id}.jsonl
    const subagentsDir = path.join(projectDir, sessionId, 'subagents');
    try {
      const subFiles = await fs.readdir(subagentsDir);
      for (const sf of subFiles) {
        if (sf.startsWith('agent-') && sf.endsWith('.jsonl')) {
          const agentId = sf.replace('agent-', '').replace('.jsonl', '');
          const existingFile = files.find((f) => f.id === `agent-${agentId}`);
          if (existingFile) {
            existingFile.filePaths.push(path.join(subagentsDir, sf));
          } else {
            files.push({
              id: `agent-${agentId}`,
              label: `Agent: ${agentId.substring(0, 8)}`,
              filePaths: [path.join(subagentsDir, sf)],
            });
          }
        }
      }
    } catch {
      // subagents dir may not exist
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`Error reading raw entries for session ${sessionId}:`, error);
    }
    return {
      entries: [],
      total: 0,
      totalUnfiltered: 0,
      hasMore: false,
      files: [],
      currentFile: file,
      availableTypes: [],
    };
  }

  // Find the selected file
  const selectedFile = files.find((f) => f.id === file);
  if (!selectedFile) {
    return {
      entries: [],
      total: 0,
      totalUnfiltered: 0,
      hasMore: false,
      files: files.map((f) => ({ id: f.id, label: f.label, entryCount: 0 })),
      currentFile: file,
      availableTypes: [],
    };
  }

  // Read all entries from the selected file(s)
  interface RawEntry {
    globalIndex: number;
    raw: Record<string, unknown>;
    type: string;
    subtype?: string;
    role?: string;
    uuid?: string;
    parentUuid?: string | null;
    logicalParentUuid?: string;
    timestamp?: string;
  }

  const allEntries: RawEntry[] = [];
  let globalIdx = 0;

  for (const filePath of selectedFile.filePaths) {
    try {
      const fileStream = fsSync.createReadStream(filePath);
      const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

      for await (const line of rl) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line) as Record<string, unknown>;
          // For main file, filter by sessionId
          if (file === 'main' && entry.sessionId && entry.sessionId !== sessionId) {
            globalIdx++;
            continue;
          }
          const msg = entry.message as { role?: string; content?: unknown } | undefined;
          allEntries.push({
            globalIndex: globalIdx,
            raw: entry,
            type: (entry.type as string) || 'unknown',
            subtype: entry.subtype as string | undefined,
            role: msg?.role as string | undefined,
            uuid: entry.uuid as string | undefined,
            parentUuid: entry.parentUuid as string | null | undefined,
            logicalParentUuid: entry.logicalParentUuid as string | undefined,
            timestamp: entry.timestamp as string | undefined,
          });
        } catch {
          // Skip malformed lines
        }
        globalIdx++;
      }
    } catch {
      // Skip unreadable files
    }
  }

  // Build uuid → globalIndex lookup for parent jumping
  const uuidToIndex = new Map<string, number>();
  for (const entry of allEntries) {
    if (entry.uuid) {
      uuidToIndex.set(entry.uuid, entry.globalIndex);
    }
  }

  // Collect available types
  const typeSet = new Set<string>();
  for (const entry of allEntries) {
    typeSet.add(entry.type);
  }
  const availableTypes = Array.from(typeSet).sort();

  // Apply type filter
  const filtered =
    types && types.length > 0 ? allEntries.filter((e) => types.includes(e.type)) : allEntries;

  // Paginate
  const paged = filtered.slice(offset, offset + limit);

  // Build response entries with summaries and parent indexes
  const responseEntries = paged.map((entry) => ({
    globalIndex: entry.globalIndex,
    type: entry.type,
    subtype: entry.subtype,
    role: entry.role,
    uuid: entry.uuid,
    parentUuid: entry.parentUuid,
    logicalParentUuid: entry.logicalParentUuid,
    timestamp: entry.timestamp,
    summary: extractRawSummary(entry.raw),
    raw: entry.raw,
    parentIndex: entry.parentUuid ? uuidToIndex.get(entry.parentUuid) : undefined,
    logicalParentIndex: entry.logicalParentUuid
      ? uuidToIndex.get(entry.logicalParentUuid)
      : undefined,
  }));

  // Build file list with counts
  const fileCounts = new Map<string, number>();
  // We only know counts for the currently loaded file accurately
  // For others, we'd need to parse them too — store 0 as placeholder
  fileCounts.set(file, allEntries.length);

  const fileList = files.map((f) => ({
    id: f.id,
    label: f.label,
    entryCount: f.id === file ? allEntries.length : -1, // -1 = unknown
  }));

  return {
    entries: responseEntries,
    total: filtered.length,
    totalUnfiltered: allEntries.length,
    hasMore: offset + limit < filtered.length,
    files: fileList,
    currentFile: file,
    availableTypes,
  };
}

/**
 * Extract a short summary string from a raw JSONL entry for display in the
 * collapsed card header.
 */
function extractRawSummary(raw: Record<string, unknown>): string {
  const msg = raw.message as { role?: string; content?: unknown } | undefined;
  if (!msg?.content) {
    // Non-message entry — show key fields
    const keys = Object.keys(raw)
      .filter((k) => k !== 'message')
      .slice(0, 5);
    const parts = keys.map((k) => {
      const v = raw[k];
      if (typeof v === 'string') return `${k}: "${v.substring(0, 40)}"`;
      if (typeof v === 'number' || typeof v === 'boolean') return `${k}: ${v}`;
      return k;
    });
    return parts.join(', ').substring(0, 120);
  }

  const content = msg.content;
  if (typeof content === 'string') {
    return content.substring(0, 120);
  }

  if (Array.isArray(content)) {
    for (const block of content) {
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string') {
        return (b.text as string).substring(0, 120);
      }
      if (b.type === 'tool_use') {
        return `[tool_use] ${b.name || 'unknown'}`;
      }
      if (b.type === 'tool_result') {
        return `[tool_result] ${typeof b.content === 'string' ? (b.content as string).substring(0, 80) : 'object'}`;
      }
      if (b.type === 'thinking') {
        return `[thinking] ${typeof b.thinking === 'string' ? (b.thinking as string).substring(0, 80) : '...'}`;
      }
    }
  }

  return '(empty)';
}
```

**Step 2: Add to exports**

Add `getSessionRawEntries` to the `export { ... }` block at line ~1114.

**Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/projects/claude-sessions.ts
git commit -m "feat(backend): add getSessionRawEntries for raw JSONL viewer"
```

---

## Task 3: Add API route for `/outline/raw`

**Files:**

- Modify: `server/routes/internal/projects.ts` (add route after the `/outline/tree` route, around line 125)

**Step 1: Import the new function**

Update the import at line 11 to include `getSessionRawEntries`:

```typescript
import {
  getSessionOutline,
  getSessionOutlineTree,
  getSessionRawEntries,
} from '@server/projects/claude-sessions';
```

**Step 2: Add the route handler**

Add after the `/outline/tree` route (after line 125):

```typescript
// Get raw JSONL entries (debugging view)
router.get(
  '/projects/:projectName/sessions/:sessionId/outline/raw',
  localhostOnly,
  async (req: Request, res: Response) => {
    try {
      const { projectName, sessionId: rawSessionId } = req.params;
      const sessionId = await resolveToProviderSessionId(rawSessionId);
      const file = (req.query.file as string) || 'main';
      const types = req.query.types ? (req.query.types as string).split(',') : undefined;
      const offset = parseInt(req.query.offset as string) || 0;
      const limit = parseInt(req.query.limit as string) || 200;
      const result = await getSessionRawEntries(projectName, sessionId, {
        file,
        types,
        offset,
        limit,
      });
      res.json(result);
    } catch (error) {
      console.error('Error fetching raw JSONL entries:', error);
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/routes/internal/projects.ts
git commit -m "feat(api): add /outline/raw route for raw JSONL debugging view"
```

---

## Task 4: Add frontend API helper

**Files:**

- Modify: `src/utils/api.ts` (add after `sessionOutlineTree` method, around line 153)

**Step 1: Add `sessionOutlineRaw` method**

```typescript
  sessionOutlineRaw: (
    projectName: string,
    sessionId: string,
    options: { file?: string; types?: string[]; offset?: number; limit?: number } = {}
  ): Promise<Response> => {
    const params = new URLSearchParams();
    if (options.file) params.set('file', options.file);
    if (options.types && options.types.length > 0) params.set('types', options.types.join(','));
    if (options.offset) params.set('offset', String(options.offset));
    if (options.limit) params.set('limit', String(options.limit));
    return authenticatedFetch(
      `/api/projects/${projectName}/sessions/${sessionId}/outline/raw?${params.toString()}`
    );
  },
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/utils/api.ts
git commit -m "feat(api): add sessionOutlineRaw frontend API helper"
```

---

## Task 5: Create `RawJsonViewer` component (JSON syntax coloring)

**Files:**

- Create: `src/features/chat/components/OutlineRaw/RawJsonViewer.tsx`

**Step 1: Implement the component**

```tsx
import React, { useMemo, useState } from 'react';

interface RawJsonViewerProps {
  data: Record<string, unknown>;
  onUuidClick?: (uuid: string) => void;
  highlightKeys?: Set<string>; // keys that should be clickable (uuid, parentUuid, etc.)
}

const CLICKABLE_KEYS = new Set(['uuid', 'parentUuid', 'logicalParentUuid']);

/**
 * Renders a JSON object with basic syntax coloring and clickable UUID links.
 * Pure CSS coloring — no external library.
 */
const RawJsonViewerInner: React.FC<RawJsonViewerProps> = ({ data, onUuidClick }) => {
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());

  const togglePath = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const lines = useMemo(() => {
    return renderValue(data, '', 0, expandedPaths, togglePath, onUuidClick);
  }, [data, expandedPaths, onUuidClick]);

  return (
    <pre className="text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-all p-2 bg-gray-50 dark:bg-gray-950 rounded border border-gray-200 dark:border-gray-800 overflow-x-auto max-h-[400px] overflow-y-auto">
      {lines}
    </pre>
  );
};

function renderValue(
  value: unknown,
  currentKey: string,
  indent: number,
  expandedPaths: Set<string>,
  togglePath: (path: string) => void,
  onUuidClick?: (uuid: string) => void
): React.ReactNode[] {
  const spaces = '  '.repeat(indent);
  const elements: React.ReactNode[] = [];

  if (value === null) {
    elements.push(<span className="text-purple-600 dark:text-purple-400">null</span>);
    return elements;
  }

  if (typeof value === 'boolean') {
    elements.push(<span className="text-purple-600 dark:text-purple-400">{String(value)}</span>);
    return elements;
  }

  if (typeof value === 'number') {
    elements.push(<span className="text-orange-600 dark:text-orange-400">{value}</span>);
    return elements;
  }

  if (typeof value === 'string') {
    const isClickable = CLICKABLE_KEYS.has(currentKey) && onUuidClick;
    const truncated = value.length > 500;
    const displayValue = truncated ? value.substring(0, 500) + '...' : value;

    if (isClickable) {
      elements.push(
        <span
          className="text-green-600 dark:text-green-400 underline cursor-pointer hover:text-green-800 dark:hover:text-green-300"
          onClick={(e) => {
            e.stopPropagation();
            onUuidClick!(value);
          }}
          title={`Jump to ${value}`}
        >
          &quot;{displayValue}&quot;
        </span>
      );
    } else {
      elements.push(
        <span className="text-green-600 dark:text-green-400">&quot;{displayValue}&quot;</span>
      );
    }

    if (truncated) {
      elements.push(<span className="text-gray-400 text-[10px] ml-1">({value.length} chars)</span>);
    }
    return elements;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      elements.push(<span className="text-gray-500">[]</span>);
      return elements;
    }

    const path = `${currentKey}-arr`;
    const isExpanded = expandedPaths.has(path) || indent < 2; // auto-expand top 2 levels

    elements.push(
      <span
        className="text-gray-500 cursor-pointer hover:text-gray-700 dark:hover:text-gray-300"
        onClick={() => togglePath(path)}
      >
        [{isExpanded ? '' : `...${value.length} items`}
      </span>
    );

    if (isExpanded) {
      elements.push('\n');
      for (let i = 0; i < value.length; i++) {
        elements.push(spaces + '  ');
        elements.push(
          ...renderValue(
            value[i],
            `${currentKey}[${i}]`,
            indent + 1,
            expandedPaths,
            togglePath,
            onUuidClick
          )
        );
        if (i < value.length - 1) elements.push(',');
        elements.push('\n');
      }
      elements.push(spaces);
    }

    elements.push(<span className="text-gray-500">]</span>);
    return elements;
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);

    if (keys.length === 0) {
      elements.push(<span className="text-gray-500">{'{}'}</span>);
      return elements;
    }

    const path = currentKey || 'root';
    const isExpanded = expandedPaths.has(path) || indent < 2;

    elements.push(
      <span
        className="text-gray-500 cursor-pointer hover:text-gray-700 dark:hover:text-gray-300"
        onClick={() => togglePath(path)}
      >
        {'{'}
        {isExpanded ? '' : `...${keys.length} keys`}
      </span>
    );

    if (isExpanded) {
      elements.push('\n');
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        elements.push(spaces + '  ');
        elements.push(<span className="text-sky-700 dark:text-sky-400">&quot;{k}&quot;</span>);
        elements.push(<span className="text-gray-500">: </span>);
        elements.push(
          ...renderValue(obj[k], k, indent + 1, expandedPaths, togglePath, onUuidClick)
        );
        if (i < keys.length - 1) elements.push(',');
        elements.push('\n');
      }
      elements.push(spaces);
    }

    elements.push(<span className="text-gray-500">{'}'}</span>);
    return elements;
  }

  elements.push(<span className="text-gray-400">{String(value)}</span>);
  return elements;
}

export const RawJsonViewer = React.memo(RawJsonViewerInner);
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/features/chat/components/OutlineRaw/RawJsonViewer.tsx
git commit -m "feat(ui): add RawJsonViewer component with CSS syntax coloring"
```

---

## Task 6: Create `RawFilterBar` component

**Files:**

- Create: `src/features/chat/components/OutlineRaw/RawFilterBar.tsx`

**Step 1: Implement the component**

```tsx
import React from 'react';

interface RawFilterBarProps {
  availableTypes: string[];
  activeTypes: Set<string>;
  onToggleType: (type: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
}

/** Color classes by type category */
function getTypeColor(type: string): string {
  switch (type) {
    case 'user':
      return 'bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700';
    case 'assistant':
      return 'bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-300 border-green-300 dark:border-green-700';
    case 'system':
      return 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-700';
    default:
      return 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-600';
  }
}

const RawFilterBarInner: React.FC<RawFilterBarProps> = ({
  availableTypes,
  activeTypes,
  onToggleType,
  onSelectAll,
  onClearAll,
}) => {
  const allSelected = activeTypes.size === availableTypes.length;

  return (
    <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-gray-200 dark:border-gray-700">
      <button
        onClick={allSelected ? onClearAll : onSelectAll}
        className="text-[10px] px-1.5 py-0.5 rounded border border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        {allSelected ? 'None' : 'All'}
      </button>
      {availableTypes.map((type) => {
        const isActive = activeTypes.has(type);
        return (
          <button
            key={type}
            onClick={() => onToggleType(type)}
            className={`text-[10px] px-1.5 py-0.5 rounded border transition-opacity ${
              isActive
                ? getTypeColor(type)
                : 'bg-gray-50 dark:bg-gray-900 text-gray-400 dark:text-gray-600 border-gray-200 dark:border-gray-800 opacity-50'
            }`}
          >
            {type}
          </button>
        );
      })}
    </div>
  );
};

export const RawFilterBar = React.memo(RawFilterBarInner);
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/features/chat/components/OutlineRaw/RawFilterBar.tsx
git commit -m "feat(ui): add RawFilterBar type filter chips component"
```

---

## Task 7: Create `RawEntryCard` component

**Files:**

- Create: `src/features/chat/components/OutlineRaw/RawEntryCard.tsx`

**Step 1: Implement the component**

```tsx
import React from 'react';

import { RawJsonViewer } from '@/features/chat/components/OutlineRaw/RawJsonViewer';

import type { RawOutlineEntry } from '@shared/models/api/messages';

interface RawEntryCardProps {
  entry: RawOutlineEntry;
  isExpanded: boolean;
  isHighlighted: boolean;
  onToggleExpand: () => void;
  onJumpToIndex: (globalIndex: number) => void;
  onSwitchFile?: (fileId: string) => void;
}

function formatTime(timestamp?: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function getTypeBadgeClass(type: string): string {
  switch (type) {
    case 'user':
      return 'text-blue-600 dark:text-blue-400';
    case 'assistant':
      return 'text-green-600 dark:text-green-400';
    case 'system':
      return 'text-purple-600 dark:text-purple-400';
    default:
      return 'text-gray-500 dark:text-gray-400';
  }
}

const RawEntryCardInner: React.FC<RawEntryCardProps> = ({
  entry,
  isExpanded,
  isHighlighted,
  onToggleExpand,
  onJumpToIndex,
}) => {
  const handleUuidClick = (uuid: string) => {
    // Try to find index for this uuid in the entry's pre-computed fields
    if (uuid === entry.parentUuid && entry.parentIndex != null) {
      onJumpToIndex(entry.parentIndex);
    } else if (uuid === entry.logicalParentUuid && entry.logicalParentIndex != null) {
      onJumpToIndex(entry.logicalParentIndex);
    }
  };

  return (
    <div
      data-raw-index={entry.globalIndex}
      className={`border-b border-gray-100 dark:border-gray-800 transition-colors ${
        isHighlighted ? 'bg-yellow-50 dark:bg-yellow-900/20 animate-pulse-once' : ''
      }`}
    >
      {/* Summary line (always visible) */}
      <button
        onClick={onToggleExpand}
        className="w-full text-left px-2 py-1 hover:bg-gray-50 dark:hover:bg-gray-800/50 flex items-center gap-1.5 min-w-0"
      >
        <span className="text-[10px] text-gray-400 dark:text-gray-600 tabular-nums flex-shrink-0 w-8 text-right">
          #{entry.globalIndex}
        </span>
        <span className={`text-[11px] font-medium flex-shrink-0 ${getTypeBadgeClass(entry.type)}`}>
          {entry.type}
        </span>
        {entry.subtype && (
          <span className="text-[10px] px-1 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex-shrink-0">
            {entry.subtype}
          </span>
        )}
        {entry.uuid && (
          <span className="text-[10px] text-gray-400 dark:text-gray-600 flex-shrink-0 font-mono">
            {entry.uuid.substring(0, 8)}..
          </span>
        )}
        <span className="text-[11px] text-gray-500 dark:text-gray-400 truncate min-w-0 flex-1">
          {entry.summary}
        </span>
        <span className="text-[10px] text-gray-400 dark:text-gray-500 flex-shrink-0 tabular-nums">
          {formatTime(entry.timestamp)}
        </span>
        <span className="text-[10px] text-gray-300 dark:text-gray-700 flex-shrink-0">
          {isExpanded ? '▼' : '▶'}
        </span>
      </button>

      {/* Expanded detail */}
      {isExpanded && (
        <div className="px-2 pb-2">
          {/* Metadata links */}
          {(entry.parentUuid || entry.logicalParentUuid) && (
            <div className="flex flex-wrap gap-2 mb-1 text-[10px]">
              {entry.parentUuid && entry.parentIndex != null && (
                <button
                  onClick={() => onJumpToIndex(entry.parentIndex!)}
                  className="text-blue-500 hover:text-blue-700 dark:hover:text-blue-300 underline"
                >
                  ↑ parent #{entry.parentIndex}
                </button>
              )}
              {entry.logicalParentUuid && entry.logicalParentIndex != null && (
                <button
                  onClick={() => onJumpToIndex(entry.logicalParentIndex!)}
                  className="text-amber-500 hover:text-amber-700 dark:hover:text-amber-300 underline"
                >
                  ↑ logicalParent #{entry.logicalParentIndex}
                </button>
              )}
            </div>
          )}
          <RawJsonViewer data={entry.raw} onUuidClick={handleUuidClick} />
        </div>
      )}
    </div>
  );
};

export const RawEntryCard = React.memo(RawEntryCardInner);
```

**Step 2: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 3: Commit**

```bash
git add src/features/chat/components/OutlineRaw/RawEntryCard.tsx
git commit -m "feat(ui): add RawEntryCard collapsible entry component"
```

---

## Task 8: Create `RawJsonlView` main container component

**Files:**

- Create: `src/features/chat/components/OutlineRaw/RawJsonlView.tsx`
- Create: `src/features/chat/components/OutlineRaw/index.ts`

**Step 1: Implement `RawJsonlView`**

```tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { RawEntryCard } from '@/features/chat/components/OutlineRaw/RawEntryCard';
import { RawFilterBar } from '@/features/chat/components/OutlineRaw/RawFilterBar';

import type {
  RawJsonlFile,
  RawOutlineEntry,
  RawOutlineResponse,
} from '@shared/models/api/messages';

interface RawJsonlViewProps {
  data: RawOutlineResponse | null;
  isLoading: boolean;
  onFetch: (options: { file?: string; types?: string[]; offset?: number; limit?: number }) => void;
  onLoadMore?: () => void;
}

const RawJsonlViewInner: React.FC<RawJsonlViewProps> = ({
  data,
  isLoading,
  onFetch,
  onLoadMore,
}) => {
  const [expandedIndices, setExpandedIndices] = useState<Set<number>>(new Set());
  const [highlightedIndex, setHighlightedIndex] = useState<number | null>(null);
  const [activeTypes, setActiveTypes] = useState<Set<string>>(new Set());
  const [currentFile, setCurrentFile] = useState<string>('main');
  const scrollRef = useRef<HTMLDivElement>(null);

  // Initialize activeTypes from available types
  useEffect(() => {
    if (data?.availableTypes && activeTypes.size === 0) {
      setActiveTypes(new Set(data.availableTypes));
    }
  }, [data?.availableTypes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset state when file changes
  useEffect(() => {
    setExpandedIndices(new Set());
    setHighlightedIndex(null);
  }, [currentFile]);

  const handleToggleExpand = useCallback((index: number) => {
    setExpandedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }, []);

  const handleToggleType = useCallback((type: string) => {
    setActiveTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    if (data?.availableTypes) {
      setActiveTypes(new Set(data.availableTypes));
    }
  }, [data?.availableTypes]);

  const handleClearAll = useCallback(() => {
    setActiveTypes(new Set());
  }, []);

  const handleFileChange = useCallback(
    (fileId: string) => {
      setCurrentFile(fileId);
      setActiveTypes(new Set()); // Reset — will re-init from new data
      onFetch({ file: fileId });
    },
    [onFetch]
  );

  const handleJumpToIndex = useCallback(
    (targetIndex: number) => {
      // Check if target is in currently loaded entries
      const targetEntry = data?.entries.find((e) => e.globalIndex === targetIndex);
      if (targetEntry) {
        // Expand the target and highlight it
        setExpandedIndices((prev) => new Set(prev).add(targetIndex));
        setHighlightedIndex(targetIndex);

        // Clear highlight after animation
        setTimeout(() => setHighlightedIndex(null), 2000);

        // Scroll to target
        requestAnimationFrame(() => {
          const el = scrollRef.current?.querySelector(`[data-raw-index="${targetIndex}"]`);
          if (el) {
            el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }
        });
      } else {
        // Target not loaded — need to fetch the page containing it
        // For now, refetch with offset that includes the target
        const pageSize = 200;
        const targetOffset = Math.max(0, targetIndex - Math.floor(pageSize / 2));
        onFetch({
          file: currentFile,
          types:
            activeTypes.size === data?.availableTypes?.length ? undefined : Array.from(activeTypes),
          offset: targetOffset,
          limit: pageSize,
        });
        // After fetch completes, highlight will be handled by the effect below
        setHighlightedIndex(targetIndex);
      }
    },
    [data, currentFile, activeTypes, onFetch]
  );

  // After data loads, scroll to highlighted index if set
  useEffect(() => {
    if (highlightedIndex != null && data?.entries.some((e) => e.globalIndex === highlightedIndex)) {
      requestAnimationFrame(() => {
        const el = scrollRef.current?.querySelector(`[data-raw-index="${highlightedIndex}"]`);
        if (el) {
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      });
      setTimeout(() => setHighlightedIndex(null), 2000);
    }
  }, [data?.entries, highlightedIndex]);

  // Infinite scroll — load more when near bottom
  const handleScroll = useCallback(() => {
    if (!scrollRef.current || !data?.hasMore || isLoading) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    if (scrollHeight - scrollTop - clientHeight < 200) {
      onLoadMore?.();
    }
  }, [data?.hasMore, isLoading, onLoadMore]);

  // Client-side filter entries by active types
  const filteredEntries = data?.entries.filter((e) => activeTypes.has(e.type)) ?? [];

  return (
    <div className="flex flex-col h-full">
      {/* File selector */}
      {data && data.files.length > 1 && (
        <div className="px-2 py-1 border-b border-gray-200 dark:border-gray-700">
          <select
            value={currentFile}
            onChange={(e) => handleFileChange(e.target.value)}
            className="text-[11px] w-full bg-transparent border border-gray-300 dark:border-gray-600 rounded px-1.5 py-0.5 text-gray-700 dark:text-gray-300"
          >
            {data.files.map((f: RawJsonlFile) => (
              <option key={f.id} value={f.id}>
                {f.label} {f.entryCount >= 0 ? `(${f.entryCount})` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Type filter */}
      {data && data.availableTypes.length > 0 && (
        <RawFilterBar
          availableTypes={data.availableTypes}
          activeTypes={activeTypes}
          onToggleType={handleToggleType}
          onSelectAll={handleSelectAll}
          onClearAll={handleClearAll}
        />
      )}

      {/* Stats bar */}
      {data && (
        <div className="px-2 py-0.5 text-[10px] text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          {filteredEntries.length} / {data.totalUnfiltered} entries
          {data.hasMore && ' (scroll for more)'}
        </div>
      )}

      {/* Entry list */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto" onScroll={handleScroll}>
        {isLoading && !data ? (
          <div className="p-4 text-center text-sm text-gray-400">Loading raw entries...</div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-4 text-center text-sm text-gray-400">
            {data && data.totalUnfiltered > 0 ? 'No entries match filters' : 'No entries'}
          </div>
        ) : (
          filteredEntries.map((entry: RawOutlineEntry) => (
            <RawEntryCard
              key={entry.globalIndex}
              entry={entry}
              isExpanded={expandedIndices.has(entry.globalIndex)}
              isHighlighted={highlightedIndex === entry.globalIndex}
              onToggleExpand={() => handleToggleExpand(entry.globalIndex)}
              onJumpToIndex={handleJumpToIndex}
            />
          ))
        )}
        {isLoading && data && (
          <div className="p-2 text-center text-[11px] text-gray-400">Loading more...</div>
        )}
      </div>
    </div>
  );
};

export const RawJsonlView = React.memo(RawJsonlViewInner);
```

**Step 2: Create index.ts barrel export**

```typescript
export { RawJsonlView } from '@/features/chat/components/OutlineRaw/RawJsonlView';
export { RawEntryCard } from '@/features/chat/components/OutlineRaw/RawEntryCard';
export { RawFilterBar } from '@/features/chat/components/OutlineRaw/RawFilterBar';
export { RawJsonViewer } from '@/features/chat/components/OutlineRaw/RawJsonViewer';
```

**Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add src/features/chat/components/OutlineRaw/
git commit -m "feat(ui): add RawJsonlView main container with file selector and scroll loading"
```

---

## Task 9: Add raw mode to `useSessionOutline` hook

**Files:**

- Modify: `src/features/chat/hooks/useSessionOutline.ts`

**Step 1: Add raw state and fetch logic**

Add imports at top:

```typescript
import type { RawOutlineResponse } from '@shared/models/api/messages';
```

Add after the tree mode section (after `returnToActiveBranch` around line 195), before the `return`:

```typescript
// ======== Raw mode (JSONL debugging view) ========
const [rawData, setRawData] = useState<RawOutlineResponse | null>(null);
const [isRawLoading, setIsRawLoading] = useState(false);
const rawOffsetRef = useRef(0);
const rawFileRef = useRef('main');
const rawTypesRef = useRef<string[] | undefined>(undefined);

const fetchRawEntries = useCallback(
  async (options: { file?: string; types?: string[]; offset?: number; limit?: number } = {}) => {
    if (!projectName || !sessionId) return;

    const file = options.file ?? rawFileRef.current;
    const types = options.types ?? rawTypesRef.current;
    const offset = options.offset ?? 0;
    const limit = options.limit ?? 200;

    rawFileRef.current = file;
    rawTypesRef.current = types;
    rawOffsetRef.current = offset;

    setIsRawLoading(true);
    try {
      const res = await api.sessionOutlineRaw(projectName, sessionId, {
        file,
        types,
        offset,
        limit,
      });
      if (!res.ok) {
        console.error('[outline-raw] Failed to fetch raw entries:', res.status);
        setRawData(null);
        return;
      }
      const data = (await res.json()) as RawOutlineResponse;
      if (offset > 0 && rawData) {
        // Append to existing entries (load more)
        setRawData({
          ...data,
          entries: [...rawData.entries, ...data.entries],
        });
      } else {
        setRawData(data);
      }
    } catch (err) {
      console.error('[outline-raw] Failed to fetch raw entries:', err);
      setRawData(null);
    } finally {
      setIsRawLoading(false);
    }
  },
  [projectName, sessionId, rawData]
);

const loadMoreRawEntries = useCallback(() => {
  if (!rawData?.hasMore || isRawLoading) return;
  const nextOffset = rawOffsetRef.current + 200;
  fetchRawEntries({ offset: nextOffset, limit: 200 });
}, [rawData?.hasMore, isRawLoading, fetchRawEntries]);
```

**Step 2: Add raw fields to the return object**

Add to the return block:

```typescript
    // Raw mode
    rawData,
    isRawLoading,
    fetchRawEntries,
    loadMoreRawEntries,
```

**Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add src/features/chat/hooks/useSessionOutline.ts
git commit -m "feat(hook): add raw mode state and fetch logic to useSessionOutline"
```

---

## Task 10: Integrate Raw tab into `SessionOutlinePanel`

**Files:**

- Modify: `src/features/chat/components/SessionOutlinePanel.tsx`

**Step 1: Update ViewMode type and add Raw tab button**

Change line 19:

```typescript
type OutlineViewMode = 'linear' | 'tree' | 'raw';
```

Add import at top:

```typescript
import { RawJsonlView } from '@/features/chat/components/OutlineRaw';
```

Add new props to `SessionOutlinePanelProps` interface:

```typescript
  // Raw mode props
  rawData?: import('@shared/models/api/messages').RawOutlineResponse | null;
  isRawLoading?: boolean;
  onFetchRaw?: (options: { file?: string; types?: string[]; offset?: number; limit?: number }) => void;
  onLoadMoreRaw?: () => void;
```

**Step 2: Add Raw button to the view mode toggle**

After the Tree button (around line 231), add:

```tsx
<button
  onClick={() => setViewMode('raw')}
  className={`text-[10px] px-1.5 py-0.5 ${
    viewMode === 'raw'
      ? 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
      : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
  }`}
>
  Raw
</button>
```

**Step 3: Trigger raw data fetch when switching to raw mode**

Add an effect that fetches raw data on first switch:

```typescript
// Fetch raw data when switching to raw mode for the first time
useEffect(() => {
  if (viewMode === 'raw' && !rawData && !isRawLoading && onFetchRaw) {
    onFetchRaw({});
  }
}, [viewMode, rawData, isRawLoading, onFetchRaw]);
```

**Step 4: Add Raw view rendering branch**

In the content area (the `ref={listRef}` div), update the conditional rendering to handle three modes. Change from `{viewMode === 'tree' ? (...) : (...)}` to:

```tsx
        {viewMode === 'raw' ? (
          <RawJsonlView
            data={rawData ?? null}
            isLoading={isRawLoading ?? false}
            onFetch={onFetchRaw ?? (() => {})}
            onLoadMore={onLoadMoreRaw}
          />
        ) : viewMode === 'tree' ? (
          // ... existing tree view code unchanged ...
        ) : (
          // ... existing linear view code unchanged ...
        )}
```

**Step 5: Hide detail selector and branch selector when in raw mode**

Update the conditionals for branch selector (line ~234) and detail selector (line ~247) to also check `viewMode !== 'raw'`.

**Step 6: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 7: Commit**

```bash
git add src/features/chat/components/SessionOutlinePanel.tsx
git commit -m "feat(ui): integrate Raw tab into SessionOutlinePanel"
```

---

## Task 11: Wire up raw mode props in ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

**Step 1: Destructure raw fields from useSessionOutline**

In the `useSessionOutline` destructuring (around line 515), add:

```typescript
    rawData: outlineRawData,
    isRawLoading: isOutlineRawLoading,
    fetchRawEntries: outlineFetchRaw,
    loadMoreRawEntries: outlineLoadMoreRaw,
```

**Step 2: Pass raw props to SessionOutlinePanel**

In the `<SessionOutlinePanel>` JSX (around line 1755), add:

```tsx
rawData = { outlineRawData };
isRawLoading = { isOutlineRawLoading };
onFetchRaw = { outlineFetchRaw };
onLoadMoreRaw = { outlineLoadMoreRaw };
```

**Step 3: Verify typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat(ui): wire raw mode props from hook to SessionOutlinePanel"
```

---

## Task 12: Add highlight flash animation + final checks

**Files:**

- Modify: `src/index.css` (or appropriate global CSS file — check where TailwindCSS config is)

**Step 1: Add the `animate-pulse-once` animation**

Check if the project uses `tailwind.config.*` for custom animations. If so, add there. Otherwise add to global CSS:

```css
@keyframes pulse-once {
  0% {
    background-color: rgb(254 249 195);
  }
  100% {
    background-color: transparent;
  }
}
.animate-pulse-once {
  animation: pulse-once 2s ease-out;
}
@media (prefers-color-scheme: dark) {
  @keyframes pulse-once {
    0% {
      background-color: rgba(161, 98, 7, 0.2);
    }
    100% {
      background-color: transparent;
    }
  }
}
```

**Step 2: Run full quality check**

Run: `npm run check`
Expected: PASS (typecheck + lint + format)

**Step 3: Fix any lint/format issues found**

Run: `npm run lint:fix && npm run format`

**Step 4: Commit**

```bash
git add -A
git commit -m "feat(ui): add highlight flash animation for raw entry jump targets"
```

---

## Task 13: Manual smoke test

**Step 1: Start dev server**

Run: `npm run dev:start`

**Step 2: Test raw view**

1. Open a session that has messages
2. Open the Outline panel (toggle visibility)
3. Click the "Raw" tab
4. Verify entries load with type badges, timestamps, summaries
5. Click an entry to expand — verify JSON with syntax coloring shows
6. Click a `parentUuid` link — verify it jumps to the parent entry
7. Toggle type filter chips — verify entries filter correctly
8. If subagent files exist, verify file selector appears and switching works

**Step 3: Final commit if any fixes needed**

```bash
git add -A
git commit -m "fix: address smoke test findings for raw JSONL viewer"
```
