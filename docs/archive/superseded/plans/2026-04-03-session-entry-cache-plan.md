---
kind: plan
status: done
owner: dingfei
created: 2026-04-04
updated: 2026-04-04
archived_from: docs/plans/2026-04-03-session-entry-cache-plan.md
---

# Session Entry Cache — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Eliminate redundant JSONL file reads by introducing a server-side cache singleton that all session data consumers read from.

**Architecture:** A `SessionEntryCache` singleton stores raw parsed JSONL entries in memory, keyed by `(projectName, sessionId)`. Active sessions append entries from the WebSocket SDK stream (zero I/O). Inactive sessions lazy-load from JSONL with byte-offset incremental reads. TTL eviction clears idle sessions after 5 minutes. Frontend outline polling is replaced by convertedMessages-driven API calls that hit the cache instantly.

**Tech Stack:** Node.js, TypeScript, `fs.createReadStream` with `start` option for byte-offset reads

**Design doc:** `docs/plans/2026-04-03-session-entry-cache-design.md`

---

### Task 1: Create SessionEntryCache singleton

**Files:**

- Create: `server/services/session-entry-cache.ts`

**Step 1: Create the cache module with core data structures**

```typescript
// server/services/session-entry-cache.ts
import fsSync, { promises as fs } from 'fs';
import readline from 'readline';

/**
 * Raw JSONL entry — stored as-is from JSON.parse, all fields preserved.
 * Consumers do their own filtering/transformation.
 */
export type RawEntry = Record<string, unknown> & {
  sessionId?: string;
  timestamp?: string;
};

interface CachedSession {
  entries: RawEntry[];
  mainFileOffset: number;
  agentFileOffsets: Map<string, number>;
  lastAccess: number;
  refreshPromise: Promise<void> | null;
}

const TTL_MS = 5 * 60 * 1000; // 5 minutes idle eviction
const EVICTION_INTERVAL_MS = 60 * 1000; // check every 60 seconds

class SessionEntryCache {
  private cache = new Map<string, CachedSession>();
  private evictionTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.evictionTimer = setInterval(() => this.evictStale(), EVICTION_INTERVAL_MS);
  }

  private makeKey(projectName: string, sessionId: string, agentId?: string): string {
    return agentId ? `${projectName}::${sessionId}::${agentId}` : `${projectName}::${sessionId}`;
  }

  private getOrCreate(key: string): CachedSession {
    let cached = this.cache.get(key);
    if (!cached) {
      cached = {
        entries: [],
        mainFileOffset: 0,
        agentFileOffsets: new Map(),
        lastAccess: Date.now(),
        refreshPromise: null,
      };
      this.cache.set(key, cached);
    }
    cached.lastAccess = Date.now();
    return cached;
  }

  /**
   * Get all entries for a session. Lazy-loads from JSONL if not cached.
   * @param projectDir - Resolved directory path (e.g. ~/.claude/projects/{projectName})
   * @param sessionId - Provider session ID
   */
  async getEntries(
    projectDir: string,
    projectName: string,
    sessionId: string
  ): Promise<RawEntry[]> {
    const key = this.makeKey(projectName, sessionId);
    const cached = this.getOrCreate(key);

    if (cached.entries.length === 0 && cached.mainFileOffset === 0) {
      // Cold load: read entire JSONL
      await this.loadFromDisk(cached, projectDir, sessionId);
    } else {
      // Warm: incremental refresh
      await this.refreshFromDisk(cached, projectDir, sessionId);
    }

    return cached.entries;
  }

  /**
   * Get agent sidechain entries. Lazy-loads from agent JSONL if not cached.
   */
  async getAgentEntries(
    projectDir: string,
    projectName: string,
    sessionId: string,
    agentId: string,
    agentFilePath: string
  ): Promise<RawEntry[]> {
    const key = this.makeKey(projectName, sessionId, agentId);
    const cached = this.getOrCreate(key);

    if (cached.entries.length === 0 && cached.mainFileOffset === 0) {
      await this.loadSingleFile(cached, agentFilePath, sessionId, false);
    } else {
      await this.refreshSingleFile(cached, agentFilePath);
    }

    return cached.entries;
  }

  /**
   * Append an entry from the WebSocket SDK stream (active sessions).
   * No disk I/O — pure in-memory append.
   */
  appendFromStream(projectName: string, sessionId: string, entry: RawEntry): void {
    const key = this.makeKey(projectName, sessionId);
    const cached = this.getOrCreate(key);
    cached.entries.push(entry);
  }

  /**
   * Append an agent sidechain entry from sidechain-poller stream.
   */
  appendAgentFromStream(
    projectName: string,
    sessionId: string,
    agentId: string,
    entry: RawEntry
  ): void {
    const key = this.makeKey(projectName, sessionId, agentId);
    const cached = this.getOrCreate(key);
    cached.entries.push(entry);
  }

  /**
   * Evict sessions idle longer than TTL.
   */
  evictStale(): void {
    const now = Date.now();
    for (const [key, cached] of this.cache) {
      if (now - cached.lastAccess > TTL_MS) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Clear all cached data (for testing or shutdown).
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * Stop the eviction timer (for graceful shutdown).
   */
  destroy(): void {
    if (this.evictionTimer) {
      clearInterval(this.evictionTimer);
      this.evictionTimer = null;
    }
    this.cache.clear();
  }

  // ---- Internal disk I/O methods ----

  private async loadFromDisk(
    cached: CachedSession,
    projectDir: string,
    sessionId: string
  ): Promise<void> {
    // Dedup concurrent calls
    if (cached.refreshPromise) {
      await cached.refreshPromise;
      return;
    }

    cached.refreshPromise = (async () => {
      try {
        const files = await fs.readdir(projectDir);
        const mainJsonlFiles = files.filter(
          (file) => file.endsWith('.jsonl') && !file.startsWith('agent-')
        );

        let totalBytesRead = 0;

        for (const file of mainJsonlFiles) {
          const filePath = `${projectDir}/${file}`;
          const stat = await fs.stat(filePath);
          totalBytesRead += stat.size;

          await this.readAndAppend(cached, filePath, sessionId, true);
        }

        cached.mainFileOffset = totalBytesRead;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error(`[SessionEntryCache] Error loading ${sessionId}:`, error);
        }
      } finally {
        cached.refreshPromise = null;
      }
    })();

    await cached.refreshPromise;
  }

  private async refreshFromDisk(
    cached: CachedSession,
    projectDir: string,
    sessionId: string
  ): Promise<void> {
    if (cached.refreshPromise) {
      await cached.refreshPromise;
      return;
    }

    cached.refreshPromise = (async () => {
      try {
        const files = await fs.readdir(projectDir);
        const mainJsonlFiles = files.filter(
          (file) => file.endsWith('.jsonl') && !file.startsWith('agent-')
        );

        let totalFileSize = 0;
        for (const file of mainJsonlFiles) {
          const stat = await fs.stat(`${projectDir}/${file}`);
          totalFileSize += stat.size;
        }

        if (totalFileSize <= cached.mainFileOffset) {
          // No new data
          return;
        }

        // Read new data from each file starting at accumulated offset
        // For simplicity with multiple files, re-read any file that could have new data
        let bytesAccumulated = 0;
        for (const file of mainJsonlFiles) {
          const filePath = `${projectDir}/${file}`;
          const stat = await fs.stat(filePath);
          const fileEnd = bytesAccumulated + stat.size;

          if (fileEnd > cached.mainFileOffset) {
            const startByte = Math.max(0, cached.mainFileOffset - bytesAccumulated);
            await this.readAndAppendFromOffset(cached, filePath, sessionId, startByte);
          }

          bytesAccumulated = fileEnd;
        }

        cached.mainFileOffset = totalFileSize;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error(`[SessionEntryCache] Error refreshing ${sessionId}:`, error);
        }
      } finally {
        cached.refreshPromise = null;
      }
    })();

    await cached.refreshPromise;
  }

  private async loadSingleFile(
    cached: CachedSession,
    filePath: string,
    sessionId: string | null,
    filterBySessionId: boolean
  ): Promise<void> {
    try {
      const stat = await fs.stat(filePath);
      await this.readAndAppend(cached, filePath, sessionId, filterBySessionId);
      cached.mainFileOffset = stat.size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error(`[SessionEntryCache] Error loading file ${filePath}:`, error);
      }
    }
  }

  private async refreshSingleFile(cached: CachedSession, filePath: string): Promise<void> {
    try {
      const stat = await fs.stat(filePath);
      if (stat.size <= cached.mainFileOffset) return;

      await this.readAndAppendFromOffset(cached, filePath, null, cached.mainFileOffset);
      cached.mainFileOffset = stat.size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error(`[SessionEntryCache] Error refreshing file ${filePath}:`, error);
      }
    }
  }

  private async readAndAppend(
    cached: CachedSession,
    filePath: string,
    sessionId: string | null,
    filterBySessionId: boolean
  ): Promise<void> {
    const fileStream = fsSync.createReadStream(filePath);
    const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

    for await (const line of rl) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line) as RawEntry;
        if (!filterBySessionId || entry.sessionId === sessionId) {
          cached.entries.push(entry);
        }
      } catch {
        // Skip malformed lines
      }
    }
  }

  private async readAndAppendFromOffset(
    cached: CachedSession,
    filePath: string,
    sessionId: string | null,
    startByte: number
  ): Promise<void> {
    const fileStream = fsSync.createReadStream(filePath, { start: startByte });
    const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

    let isFirstLine = startByte > 0;
    for await (const line of rl) {
      // Skip first partial line when reading from offset
      if (isFirstLine) {
        isFirstLine = false;
        // Only skip if we started mid-file (the first line might be partial)
        if (startByte > 0) continue;
      }
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line) as RawEntry;
        if (!sessionId || entry.sessionId === sessionId) {
          cached.entries.push(entry);
        }
      } catch {
        // Skip malformed lines (including partial first line)
      }
    }
  }
}

// Singleton instance
export const sessionEntryCache = new SessionEntryCache();
```

**Step 2: Verify the module compiles**

Run: `npx tsc --noEmit server/services/session-entry-cache.ts` (or `npm run typecheck`)
Expected: No type errors from this file

**Step 3: Commit**

```bash
git add server/services/session-entry-cache.ts
git commit -m "feat: add SessionEntryCache singleton for JSONL caching"
```

---

### Task 2: Integrate cache with message-loop (active session append)

**Files:**

- Modify: `server/claude-sdk/message-loop.ts:1-15` (imports), `server/claude-sdk/message-loop.ts:395-405` (append after sendTransformedMessage)

**Step 1: Add cache import**

Add to the imports at the top of `message-loop.ts`:

```typescript
import { sessionEntryCache } from '@server/services/session-entry-cache';
```

**Step 2: Append to cache after sendTransformedMessage**

In the `processMessage()` function, right after the `sendTransformedMessage()` call (~line 401-405), add cache append:

```typescript
// Send transformed message
sendTransformedMessage(ws as { send?: (data: unknown) => void }, message, currentSessionId || null);

// Append raw entry to cache for instant reads by outline/messages consumers
if (currentSessionId && options.cwd) {
  const projectName = path.basename(options.cwd).replace(/\//g, '-');
  // The raw SDK message is the same structure as a JSONL entry
  const rawEntry = message as Record<string, unknown>;
  if (rawEntry && typeof rawEntry === 'object') {
    sessionEntryCache.appendFromStream(projectName, currentSessionId, rawEntry);
  }
}
```

Note: The `projectName` derivation needs to match how JSONL directories are named. Check `getSession*()` callers to confirm the convention. The `options.cwd` gives us the project working directory — we need to derive the project name used in `~/.claude/projects/{projectName}/`. This may need adjustment — look at how `processMessage` receives the project context.

**Important**: The `projectName` used as cache key must match exactly what `getSessionOutline()` etc. receive as their `projectName` parameter. Verify this by checking what value the route handler passes to those functions (`server/routes/internal/projects.ts` line 163: `req.params.projectName`). This is the encoded directory name under `~/.claude/projects/`.

To get this right, derive the projectName from `options.cwd` in the same way as `claude-sessions.ts`. Or — simpler — store the projectName in session management when the session is created, and retrieve it here. Check `addSession()` / `getSession()` in `session-management.ts` for what data is already tracked.

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/claude-sdk/message-loop.ts
git commit -m "feat: append SDK stream entries to SessionEntryCache"
```

---

### Task 3: Integrate cache with sidechain-poller (agent entry append)

**Files:**

- Modify: `server/claude-sdk/sidechain-poller.ts:1-10` (imports), `server/claude-sdk/sidechain-poller.ts:178-182` (append after ws.send)

**Step 1: Add cache import**

```typescript
import { sessionEntryCache } from '@server/services/session-entry-cache';
```

**Step 2: Append agent entry to cache after forwarding**

After the `agent.writer.send?.(...)` call at line ~178, add:

```typescript
agent.writer.send?.({
  type: 'claude-response',
  data: syntheticMessage,
  sessionId: agent.sessionId,
});

// Append to agent cache for instant reads
// projectName derivation: same approach as Task 2
sessionEntryCache.appendAgentFromStream(
  projectName, // derive same way as Task 2
  agent.sessionId,
  agentId,
  entry as Record<string, unknown>
);
```

Note: Same `projectName` derivation concern as Task 2. The sidechain-poller already has `agent.sessionId` and `agentId`. The project context may need to be passed through from where `registerActiveAgent()` is called.

**Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/claude-sdk/sidechain-poller.ts
git commit -m "feat: append sidechain entries to SessionEntryCache"
```

---

### Task 4: Refactor getSessionOutline to read from cache

**Files:**

- Modify: `server/projects/claude-sessions.ts:893-947` (replace JSONL read block with cache call)

**Step 1: Add cache import**

```typescript
import { sessionEntryCache } from '@server/services/session-entry-cache';
```

**Step 2: Replace JSONL reading block with cache call**

In `getSessionOutline()`, replace the entire JSONL reading block (lines ~898-946) with:

```typescript
async function getSessionOutline(
  projectName: string,
  sessionId: string,
  detail: OutlineDetail = 'user_only',
  sinceIndex?: number
): Promise<OutlineResponseDto> {
  const projectDir = path.join(os.homedir(), '.claude', 'projects', projectName);

  let allEntries: Array<{ entry: ClaudeProviderSessionEntry; idx: number }>;

  try {
    const rawEntries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
    // Convert to the existing format with index
    allEntries = [];
    let globalIdx = 0;
    for (const raw of rawEntries) {
      if (raw.sessionId === sessionId) {
        allEntries.push({ entry: raw as ClaudeProviderSessionEntry, idx: globalIdx });
        globalIdx++;
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`Error reading outline for session ${sessionId}:`, error);
    }
    return {
      entries: [],
      totalMessages: 0,
      totalUserMessages: 0,
      sessionId,
      detail,
    };
  }

  // --- Everything below this point stays exactly the same ---
  // Sort by timestamp
  allEntries.sort(/* ... existing sort ... */);
  // ... rest of the function unchanged
```

The key change: replace `fsSync.createReadStream` + `readline` loop with `sessionEntryCache.getEntries()`. The rest of the function (sorting, candidate building, detail filtering, truncation) stays identical.

**Step 3: Run typecheck and lint**

Run: `npm run check`
Expected: PASS

**Step 4: Commit**

```bash
git add server/projects/claude-sessions.ts
git commit -m "refactor: getSessionOutline reads from SessionEntryCache"
```

---

### Task 5: Refactor getSessionOutlineTree to read from cache

**Files:**

- Modify: `server/projects/claude-sessions.ts:1099-1157` (replace JSONL read block)

**Step 1: Replace JSONL reading block**

Same pattern as Task 4 — replace the `readdir` + `createReadStream` + `readline` loop with:

```typescript
const rawEntries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
let globalIdx = 0;
for (const raw of rawEntries) {
  if (!raw.sessionId || raw.sessionId === sessionId) {
    allEntries.push({ ...raw, globalIndex: globalIdx } as Record<string, unknown> & {
      globalIndex: number;
    });
    globalIdx++;
  }
}
```

**Step 2: Run check**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add server/projects/claude-sessions.ts
git commit -m "refactor: getSessionOutlineTree reads from SessionEntryCache"
```

---

### Task 6: Refactor getSessionMessages to read from cache

**Files:**

- Modify: `server/projects/claude-sessions.ts:447-493` (replace main JSONL read block)

This is the most complex consumer because it also reads agent-\*.jsonl files and the new-format subagents directory.

**Step 1: Replace main JSONL read with cache**

Replace lines ~472-493 (the main JSONL loop) with:

```typescript
const rawEntries = await sessionEntryCache.getEntries(projectDir, projectName, sessionId);
const messages: ClaudeProviderSessionEntry[] = rawEntries
  .filter((e) => e.sessionId === sessionId)
  .map((e) => e as ClaudeProviderSessionEntry);
```

**Step 2: Replace agent JSONL reads with cache**

For agent files (both old and new format), replace each `createReadStream` + `readline` loop with cache calls:

```typescript
// For each agent file to process:
const agentEntries = await sessionEntryCache.getAgentEntries(
  projectDir,
  projectName,
  sessionId,
  agentId,
  filePath
);
// Mark as sidechain
for (const entry of agentEntries) {
  (entry as ClaudeProviderSessionEntry).isSidechain = true;
  (entry as ClaudeProviderSessionEntry).agentId = agentId;
  messages.push(entry as ClaudeProviderSessionEntry);
}
```

**Step 3: Run check**

Run: `npm run check`
Expected: PASS

**Step 4: Commit**

```bash
git add server/projects/claude-sessions.ts
git commit -m "refactor: getSessionMessages reads from SessionEntryCache"
```

---

### Task 7: Refactor getSessionRawEntries to read from cache

**Files:**

- Modify: `server/projects/claude-sessions.ts:1214-1272` (replace JSONL read)

**Step 1: Replace readJsonlFileRaw with cache**

Similar pattern — replace the `createReadStream` + `readline` loop in `readJsonlFileRaw()` with cache reads.

For raw entries, consumers want ALL entries (not filtered by sessionId), so the cache call may need a "no-filter" mode, or we can keep `readJsonlFileRaw` for this specific use case since it's the debugging view and low frequency.

**Decision**: If the raw viewer needs entries from ALL sessions in a JSONL file (not just one sessionId), it doesn't fit the per-sessionId cache model. In that case, keep `readJsonlFileRaw` as-is for now. The raw viewer is a debugging tool with manual usage — not a hot path.

**Step 2: Commit (if changes made)**

```bash
git commit -m "refactor: getSessionRawEntries uses cache where applicable"
```

---

### Task 8: Remove frontend outline polling

**Files:**

- Modify: `src/features/chat/hooks/useSessionOutline.ts` — Remove all polling logic
- Modify: `src/utils/api.ts` — Remove `sinceIndex` parameter
- Modify: `shared/models/api/messages.ts` — Remove `lastIndex` field
- Modify: `server/routes/internal/projects.ts` — Remove `sinceIndex` query param parsing
- Modify: `server/projects/claude-sessions.ts` — Remove `sinceIndex` parameter from `getSessionOutline`

**Step 1: Remove sinceIndex from backend**

In `getSessionOutline()`, remove the `sinceIndex` parameter and the filtering logic:

```typescript
// Remove: sinceIndex?: number parameter
// Remove: if (sinceIndex !== undefined) { entries = entries.filter(...) }
// Remove: lastIndex computation and return field
```

**Step 2: Remove sinceIndex from route handler**

In `server/routes/internal/projects.ts`, remove the `sinceIndex` query param parsing (lines ~165-168).

**Step 3: Remove sinceIndex from frontend API**

In `src/utils/api.ts`, remove the `sinceIndex` parameter from `sessionOutline()`.

**Step 4: Remove lastIndex from DTO**

In `shared/models/api/messages.ts`, remove `lastIndex` from `OutlineResponseDtoSchema`.

**Step 5: Replace polling with convertedMessages-driven refresh in useSessionOutline**

Remove all polling refs and intervals. Replace the linear mode useEffect with:

```typescript
useEffect(() => {
  if (!enabled || !projectName || !sessionId) {
    setEntries([]);
    return;
  }

  let cancelled = false;

  async function fetchOutline() {
    setIsLoading(true);
    try {
      const res = await api.sessionOutline(projectName, sessionId!, detail);
      if (cancelled) return;
      if (!res.ok) {
        console.error('[outline] Failed to fetch outline:', res.status);
        setEntries([]);
        return;
      }
      const raw = await res.json();
      const parsed = OutlineResponseDtoSchema.safeParse(raw);
      if (!parsed.success) {
        console.error('[outline] Invalid response:', parsed.error);
        setEntries([]);
        return;
      }

      rawEntriesRef.current = parsed.data.entries;
      const remapped = enrichOutlineEntries(parsed.data.entries, convertedRef.current);
      if (!cancelled) {
        setEntries(remapped);
      }
    } catch (err) {
      if (!cancelled) {
        console.error('[outline] Failed to fetch outline:', err);
        setEntries([]);
      }
    } finally {
      if (!cancelled) {
        setIsLoading(false);
      }
    }
  }

  fetchOutline();
  return () => {
    cancelled = true;
  };
}, [enabled, projectName, sessionId, detail]);
```

**Step 6: Add convertedMessages.length-driven re-fetch**

Update the existing re-remap effect (line ~152-157) to also re-fetch when new messages arrive:

```typescript
// Re-fetch outline when new messages arrive (convertedMessages.length changes)
const prevMessageCountRef = useRef(0);

useEffect(() => {
  if (!enabled || !projectName || !sessionId) return;
  if (convertedMessages.length === prevMessageCountRef.current) return;
  prevMessageCountRef.current = convertedMessages.length;

  // Skip initial render (the main useEffect handles first fetch)
  if (convertedMessages.length === 0) return;

  // Debounce: don't re-fetch if we just loaded
  const timer = setTimeout(async () => {
    try {
      const res = await api.sessionOutline(projectName, sessionId, detail);
      if (!res.ok) return;
      const raw = await res.json();
      const parsed = OutlineResponseDtoSchema.safeParse(raw);
      if (!parsed.success) return;

      rawEntriesRef.current = parsed.data.entries;
      const remapped = enrichOutlineEntries(parsed.data.entries, convertedMessages);
      setEntries(remapped);
    } catch {
      // Silently ignore refresh errors
    }
  }, 500); // 500ms debounce

  return () => clearTimeout(timer);
}, [convertedMessages.length, enabled, projectName, sessionId, detail]);
```

**Step 7: Remove tree mode polling**

Same approach for tree mode — remove the `treePollingRef` interval and replace with `convertedMessages.length`-driven re-fetch with debounce.

**Step 8: Run full check**

Run: `npm run check`
Expected: PASS with zero errors

**Step 9: Commit**

```bash
git add src/features/chat/hooks/useSessionOutline.ts src/utils/api.ts shared/models/api/messages.ts server/routes/internal/projects.ts server/projects/claude-sessions.ts
git commit -m "refactor: replace outline polling with cache-backed convertedMessages-driven refresh"
```

---

### Task 9: Manual verification

**Step 1: Start the dev server**

```bash
npm run dev
```

**Step 2: Test active session outline**

1. Open the UI, create a new session
2. Open the outline panel (L/T/R buttons)
3. Send a message — verify outline updates after the response arrives (within ~1 second)
4. Switch detail levels — verify entries update correctly
5. Switch between linear (L) and tree (T) modes

**Step 3: Test inactive session outline**

1. Open a historical session (not running)
2. Open outline — verify it loads correctly
3. Switch sessions — verify outline updates to new session's data

**Step 4: Test memory eviction**

1. Open a session's outline
2. Wait 6 minutes without interacting
3. Open the same session again — should load from JSONL (slightly slower first load)

**Step 5: Run quality checks**

```bash
npm run check
```

Expected: PASS

**Step 6: Final commit (if any fixes needed)**

```bash
git commit -m "fix: address issues found during manual verification"
```

---

### Task Summary

| Task | Description                        | Estimated Size     |
| ---- | ---------------------------------- | ------------------ |
| 1    | Create SessionEntryCache singleton | Large (new module) |
| 2    | Integrate with message-loop        | Small              |
| 3    | Integrate with sidechain-poller    | Small              |
| 4    | Refactor getSessionOutline         | Medium             |
| 5    | Refactor getSessionOutlineTree     | Medium             |
| 6    | Refactor getSessionMessages        | Medium-Large       |
| 7    | Refactor getSessionRawEntries      | Small (may skip)   |
| 8    | Remove frontend polling            | Large              |
| 9    | Manual verification                | Manual testing     |
