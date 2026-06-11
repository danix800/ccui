---
kind: plan
status: done
owner: dingfei
created: 2026-04-09
updated: 2026-04-09
archived_from: docs/plans/2026-04-09-knowledge-human-feedback-plan.md
---

# Knowledge Human Feedback & Citation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enable human feedback on knowledge entries referenced in sessions, with injection visibility, inline tool-call ratings, and `#` mention in chat input.

**Architecture:** Three independent feature tracks built on two new DB tables (`session_knowledge_refs`, `knowledge_feedback`). Backend changes propagate injection tracking through the existing `buildKnowledgeBlock` → `core.ts` pipeline. Frontend adds a session-top card, tool-result badges, and `#` mention autocomplete.

**Tech Stack:** SQLite (better-sqlite3), Express routes, Python MCP server (httpx), React 18, Tailwind CSS, lucide-react, i18next.

**Design doc:** `docs/plans/2026-04-09-knowledge-human-feedback-design.md`

---

## Phase 1: Backend Data Layer

### Task 1: Add `session_knowledge_refs` and `knowledge_feedback` tables

**Files:**

- Modify: `server/database/knowledge.ts` (after line ~548, table creation section)

**Step 1: Add table creation SQL**

In the `initKnowledgeDb` function (or wherever tables are created), add after the existing `knowledge_entries` and FTS table creation:

```typescript
// session_knowledge_refs — tracks which entries are associated with a session
db.exec(`
  CREATE TABLE IF NOT EXISTS session_knowledge_refs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    ref_type TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(session_id, entry_id, ref_type)
  );
  CREATE INDEX IF NOT EXISTS idx_skr_session ON session_knowledge_refs(session_id);
  CREATE INDEX IF NOT EXISTS idx_skr_entry ON session_knowledge_refs(entry_id);

  CREATE TABLE IF NOT EXISTS knowledge_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    rating TEXT NOT NULL,
    ref_type TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(entry_id, session_id)
  );
  CREATE INDEX IF NOT EXISTS idx_kf_entry ON knowledge_feedback(entry_id);
`);
```

**Step 2: Add low-level CRUD methods for refs**

Add to the `knowledgeDb` object (same file):

```typescript
// ── Session Knowledge Refs ──────────────────────────────────────────
addSessionRef: (sessionId: string, entryId: string, refType: string): void => {
  db.prepare(`
    INSERT OR IGNORE INTO session_knowledge_refs (session_id, entry_id, ref_type)
    VALUES (?, ?, ?)
  `).run(sessionId, entryId, refType);
},

getSessionRefs: (sessionId: string): Array<{ entryId: string; refType: string; createdAt: string }> => {
  return db.prepare(`
    SELECT entry_id as entryId, ref_type as refType, created_at as createdAt
    FROM session_knowledge_refs
    WHERE session_id = ?
    ORDER BY created_at ASC
  `).all(sessionId) as Array<{ entryId: string; refType: string; createdAt: string }>;
},

// ── Knowledge Feedback ──────────────────────────────────────────────
upsertFeedback: (entryId: string, sessionId: string, rating: string, refType: string): void => {
  db.prepare(`
    INSERT INTO knowledge_feedback (entry_id, session_id, rating, ref_type)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(entry_id, session_id) DO UPDATE SET
      rating = excluded.rating,
      ref_type = excluded.ref_type,
      created_at = datetime('now')
  `).run(entryId, sessionId, rating, refType);
},

getFeedback: (entryId: string, sessionId: string): { rating: string; refType: string } | null => {
  return (db.prepare(`
    SELECT rating, ref_type as refType FROM knowledge_feedback
    WHERE entry_id = ? AND session_id = ?
  `).get(entryId, sessionId) as { rating: string; refType: string } | undefined) ?? null;
},

getFeedbacksByEntry: (entryId: string): Array<{ sessionId: string; rating: string; refType: string; createdAt: string }> => {
  return db.prepare(`
    SELECT session_id as sessionId, rating, ref_type as refType, created_at as createdAt
    FROM knowledge_feedback WHERE entry_id = ? ORDER BY created_at DESC
  `).all(entryId) as Array<{ sessionId: string; rating: string; refType: string; createdAt: string }>;
},

getFeedbacksForSession: (sessionId: string): Array<{ entryId: string; rating: string; refType: string }> => {
  return db.prepare(`
    SELECT entry_id as entryId, rating, ref_type as refType
    FROM knowledge_feedback WHERE session_id = ?
  `).all(sessionId) as Array<{ entryId: string; rating: string; refType: string }>;
},
```

**Step 3: Run the server to verify tables are created**

Run: `cd server && npm run dev` (or however the dev server starts)
Expected: Server starts without errors, tables created in SQLite.

**Step 4: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: add session_knowledge_refs and knowledge_feedback tables"
```

---

### Task 2: Add repository methods for refs and feedback

**Files:**

- Modify: `server/repositories/knowledge.ts` (after `reinforce()` method at line ~136)

**Step 1: Add ref tracking methods**

```typescript
// ── Session Knowledge Refs ──────────────────────────────────────────

addSessionRefs(sessionId: string, entryIds: string[], refType: string): void {
  for (const entryId of entryIds) {
    knowledgeDb.addSessionRef(sessionId, entryId, refType);
  }
}

getSessionRefsWithEntries(sessionId: string): Array<{
  entry: KnowledgeEntry;
  refType: string;
  feedback: string | null;
}> {
  const refs = knowledgeDb.getSessionRefs(sessionId);
  const feedbacks = knowledgeDb.getFeedbacksForSession(sessionId);
  const feedbackMap = new Map(feedbacks.map(f => [f.entryId, f.rating]));

  return refs
    .map(ref => {
      const entry = knowledgeDb.getById(ref.entryId);
      if (!entry) return null;
      return {
        entry,
        refType: ref.refType,
        feedback: feedbackMap.get(ref.entryId) ?? null,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
}
```

**Step 2: Add feedback methods with confidence adjustment**

```typescript
// ── Knowledge Feedback ──────────────────────────────────────────────

private static RATING_DELTAS: Record<string, number> = {
  good: 0.1,
  neutral: 0,
  poor: -0.15,
};

submitFeedback(
  entryId: string,
  sessionId: string,
  rating: 'good' | 'neutral' | 'poor',
  refType: string
): { success: boolean; confidence: number } {
  // Reverse old rating delta if exists
  const existing = knowledgeDb.getFeedback(entryId, sessionId);
  if (existing) {
    const oldDelta = KnowledgeRepository.RATING_DELTAS[existing.rating] ?? 0;
    if (oldDelta !== 0) {
      knowledgeDb.reinforceConfidence(entryId, -oldDelta, 0.95);
    }
  }

  // Apply new rating delta
  const newDelta = KnowledgeRepository.RATING_DELTAS[rating] ?? 0;
  if (newDelta !== 0) {
    knowledgeDb.reinforceConfidence(entryId, newDelta, 0.95);
  }

  // Clamp confidence to floor 0.1
  const entry = knowledgeDb.getById(entryId);
  if (entry && entry.confidence < 0.1) {
    knowledgeDb.update(entryId, { confidence: 0.1 });
  }

  // Save feedback
  knowledgeDb.upsertFeedback(entryId, sessionId, rating, refType);

  const updated = knowledgeDb.getById(entryId);
  return { success: !!updated, confidence: updated?.confidence ?? 0 };
}

getEntryFeedback(entryId: string): {
  feedbacks: Array<{ sessionId: string; rating: string; refType: string; createdAt: string }>;
  summary: { good: number; neutral: number; poor: number };
} {
  const feedbacks = knowledgeDb.getFeedbacksByEntry(entryId);
  const summary = { good: 0, neutral: 0, poor: 0 };
  for (const f of feedbacks) {
    if (f.rating in summary) summary[f.rating as keyof typeof summary]++;
  }
  return { feedbacks, summary };
}
```

**Step 3: Commit**

```bash
git add server/repositories/knowledge.ts
git commit -m "feat: add repository methods for session refs and feedback"
```

---

### Task 3: Add API routes for feedback and session-refs

**Files:**

- Modify: `server/routes/internal/knowledge.ts` (after reinforce route at line ~216)

**Step 1: Add `POST /knowledge/:id/feedback` route**

```typescript
// ============================================================================
// POST /api/internal/knowledge/:id/feedback — submit human feedback
// ============================================================================
router.post(
  '/knowledge/:id/feedback',
  localhostOnly,
  express.json(),
  (req: Request, res: Response): void => {
    try {
      const { sessionId, rating, refType } = req.body as {
        sessionId?: string;
        rating?: string;
        refType?: string;
      };

      if (!sessionId || !rating || !refType) {
        res.status(400).json({ error: 'sessionId, rating, and refType are required' });
        return;
      }

      if (!['good', 'neutral', 'poor'].includes(rating)) {
        res.status(400).json({ error: 'rating must be good, neutral, or poor' });
        return;
      }

      const result = knowledgeRepo.submitFeedback(
        req.params.id,
        sessionId,
        rating as 'good' | 'neutral' | 'poor',
        refType
      );

      if (!result.success) {
        res.status(404).json({ error: 'Entry not found' });
        return;
      }

      res.json({ success: true, confidence: result.confidence, rating });
    } catch (error) {
      log.error('Knowledge: feedback error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 2: Add `GET /knowledge/:id/feedback` route**

```typescript
// ============================================================================
// GET /api/internal/knowledge/:id/feedback — get feedback history
// ============================================================================
router.get('/knowledge/:id/feedback', localhostOnly, (req: Request, res: Response): void => {
  try {
    const result = knowledgeRepo.getEntryFeedback(req.params.id);
    res.json({ success: true, ...result });
  } catch (error) {
    log.error('Knowledge: get feedback error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

**Step 3: Add `GET /knowledge/session-refs/:sessionId` route**

```typescript
// ============================================================================
// GET /api/internal/knowledge/session-refs/:sessionId — get session knowledge refs
// ============================================================================
router.get(
  '/knowledge/session-refs/:sessionId',
  localhostOnly,
  (req: Request, res: Response): void => {
    try {
      const refs = knowledgeRepo.getSessionRefsWithEntries(req.params.sessionId);
      res.json({ success: true, refs });
    } catch (error) {
      log.error('Knowledge: session refs error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 4: Add `POST /knowledge/session-refs` route (for MCP server to write refs)**

```typescript
// ============================================================================
// POST /api/internal/knowledge/session-refs — batch add session refs
// ============================================================================
router.post(
  '/knowledge/session-refs',
  localhostOnly,
  express.json(),
  (req: Request, res: Response): void => {
    try {
      const { sessionId, entryIds, refType } = req.body as {
        sessionId?: string;
        entryIds?: string[];
        refType?: string;
      };

      if (!sessionId || !entryIds || !refType) {
        res.status(400).json({ error: 'sessionId, entryIds, and refType are required' });
        return;
      }

      knowledgeRepo.addSessionRefs(sessionId, entryIds, refType);
      res.json({ success: true, count: entryIds.length });
    } catch (error) {
      log.error('Knowledge: add session refs error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 5: Test with curl**

```bash
# Test feedback submission
curl -X POST http://localhost:3000/api/internal/knowledge/<entry-id>/feedback \
  -H 'Content-Type: application/json' \
  -d '{"sessionId":"test-session","rating":"good","refType":"injection"}'

# Test session refs
curl http://localhost:3000/api/internal/knowledge/session-refs/test-session
```

**Step 6: Commit**

```bash
git add server/routes/internal/knowledge.ts
git commit -m "feat: add API routes for knowledge feedback and session refs"
```

---

## Phase 2: Injection Tracking

### Task 4: Modify `buildKnowledgeBlock` to return entry IDs

**Files:**

- Modify: `server/utils/knowledge-injection.ts` (lines 204-309)

**Step 1: Change return type and add interface**

At the top of the file (after imports), add the interface:

```typescript
export interface KnowledgeBlockResult {
  block: string;
  injectedEntryIds: string[];
}
```

Change the function signature (line 204):

```typescript
// Before
export async function buildKnowledgeBlock(...): Promise<string>

// After
export async function buildKnowledgeBlock(
  projectPath: string,
  agentType: 'claude' | 'codex' | 'opencode' | 'cursor' = 'claude',
  taskContext?: string,
  options?: BuildKnowledgeBlockOptions
): Promise<KnowledgeBlockResult>
```

**Step 2: Change the return statements**

Line ~294 (empty case):

```typescript
// Before
if (limited.length === 0) return '';
// After
if (limited.length === 0) return { block: '', injectedEntryIds: [] };
```

Line ~309 (normal return):

```typescript
// Before
return formatKnowledgeForContext(limited, agentType, undefined, totalCount);
// After
return {
  block: formatKnowledgeForContext(limited, agentType, undefined, totalCount),
  injectedEntryIds: limited.map((e) => e.id),
};
```

**Step 3: Update `buildKnowledgeInjectionForMessage` to use new return type**

In the same file, around line 330:

```typescript
// Before
const knowledgeBlock = await buildKnowledgeBlock(projectPath, agentType, message, { useLLMSelection });
if (knowledgeBlock) {

// After
const { block: knowledgeBlock } = await buildKnowledgeBlock(projectPath, agentType, message, { useLLMSelection });
if (knowledgeBlock) {
```

**Step 4: Commit**

```bash
git add server/utils/knowledge-injection.ts
git commit -m "refactor: buildKnowledgeBlock returns entry IDs alongside block"
```

---

### Task 5: Write injection refs in `core.ts`

**Files:**

- Modify: `server/claude-sdk/core.ts` (lines 278-295)

**Step 1: Import knowledge repository**

Add import at the top of the file:

```typescript
import knowledgeRepo from '@server/repositories/knowledge';
```

**Step 2: Update the injection section to track refs**

Replace the existing block (lines 278-295):

```typescript
// Inject knowledge store entries into session context
if (options.cwd && !sessionId) {
  try {
    const useLLMSelection = process.env.KNOWLEDGE_LLM_SELECTION === 'true';
    const { block: knowledgeBlock, injectedEntryIds } = await buildKnowledgeBlock(
      options.cwd,
      'claude',
      command,
      { useLLMSelection }
    );
    if (knowledgeBlock) {
      const existingAppend =
        (sdkOptions.systemPrompt as { append?: string } | undefined)?.append ?? '';
      (sdkOptions.systemPrompt as { append?: string }).append = existingAppend + knowledgeBlock;
      log.info('Knowledge injection: appended shared knowledge to system prompt', {
        entryCount: injectedEntryIds.length,
      });

      // Track which entries were injected into this session
      if (injectedEntryIds.length > 0 && appSessionId) {
        try {
          knowledgeRepo.addSessionRefs(appSessionId, injectedEntryIds, 'injection');
        } catch (refErr) {
          log.warn('Failed to track injection refs', { err: refErr });
        }
      }
    }
  } catch (err) {
    log.warn('Knowledge injection failed, continuing without', { err });
  }
}
```

Note: `appSessionId` should be available in the function scope. Check how it's passed — if it's part of `options`, destructure it. If not available, use the `sessionId` parameter or add it to the function signature.

**Step 3: Verify the `appSessionId` is accessible**

Search `core.ts` for how `appSessionId` is obtained. It may be passed as part of the options or derived from other parameters. Adjust the code accordingly.

**Step 4: Commit**

```bash
git add server/claude-sdk/core.ts
git commit -m "feat: track injected knowledge entry IDs per session"
```

---

### Task 6: Update MCP server to write refs on tool calls

**Files:**

- Modify: `mcp-server/server.py` (lines 1819-1900 for query, 2037-2071 for reinforce)

**Step 1: Add helper function for writing session refs**

Add near the top of the file (after imports):

```python
async def _write_session_refs(session_id: str, entry_ids: list[str], ref_type: str) -> None:
    """Write session knowledge refs to the backend."""
    if not session_id or not entry_ids:
        return
    try:
        async with httpx.AsyncClient() as client:
            await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/knowledge/session-refs",
                headers=get_headers(),
                json={
                    "sessionId": session_id,
                    "entryIds": entry_ids,
                    "refType": ref_type,
                },
                timeout=10.0,
            )
    except Exception:
        pass  # Best-effort, don't block tool response
```

**Step 2: Update `query_knowledge` to write refs**

After the successful response handling in `query_knowledge` (around line 1870-1890), extract entry IDs from results and call `_write_session_refs`:

```python
# After parsing the response data
if response.status_code == 200:
    data = response.json()
    entries = data.get("entries", [])

    # Track refs (best-effort)
    entry_ids = [e.get("id") for e in entries if e.get("id")]
    if entry_ids:
        session_id = os.environ.get("SESSION_ID", "")
        await _write_session_refs(session_id, entry_ids, "tool_query")

    # ... existing formatting ...
```

Note: Determine how `session_id` is available. Check if there's an env var like `SESSION_ID` or `APP_SESSION_ID` set when the MCP server is launched. If not, check the MCP context or the startup arguments. This needs investigation during implementation.

**Step 3: Update `reinforce_knowledge` similarly**

After successful reinforcement, write a ref:

```python
if response.status_code == 200:
    data = response.json()
    session_id = os.environ.get("SESSION_ID", "")
    await _write_session_refs(session_id, [entry_id], "tool_reinforce")
    return f"Reinforced entry {entry_id}. New confidence: {data.get('confidence', 'unknown')}"
```

**Step 4: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat: MCP tools write session knowledge refs on query/reinforce"
```

---

## Phase 3: Frontend — Session Top Injection Card

### Task 7: Create `useKnowledgeFeedback` hook

**Files:**

- Create: `src/hooks/useKnowledgeFeedback.ts`

**Step 1: Implement the hook**

```typescript
import { useCallback, useState } from 'react';

import { useAuthenticatedFetch } from '@/hooks/useAuthenticatedFetch';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';

export interface SessionKnowledgeRef {
  entry: KnowledgeEntry;
  refType: string;
  feedback: 'good' | 'neutral' | 'poor' | null;
}

interface UseKnowledgeFeedbackReturn {
  refs: SessionKnowledgeRef[];
  feedbacks: Record<string, 'good' | 'poor'>;
  loading: boolean;
  feedbackLoading: Record<string, boolean>;
  fetchSessionRefs: (sessionId: string) => Promise<void>;
  submitFeedback: (
    entryId: string,
    rating: 'good' | 'poor' | null,
    refType: string,
    sessionId: string
  ) => Promise<void>;
}

export function useKnowledgeFeedback(): UseKnowledgeFeedbackReturn {
  const authenticatedFetch = useAuthenticatedFetch();
  const [refs, setRefs] = useState<SessionKnowledgeRef[]>([]);
  const [feedbacks, setFeedbacks] = useState<Record<string, 'good' | 'poor'>>({});
  const [loading, setLoading] = useState(false);
  const [feedbackLoading, setFeedbackLoading] = useState<Record<string, boolean>>({});

  const fetchSessionRefs = useCallback(
    async (sessionId: string) => {
      setLoading(true);
      try {
        const res = await authenticatedFetch(`/api/internal/knowledge/session-refs/${sessionId}`);
        if (res.ok) {
          const data = await res.json();
          const fetchedRefs = (data.refs ?? []) as SessionKnowledgeRef[];
          setRefs(fetchedRefs);
          // Build feedbacks map from existing ratings
          const fb: Record<string, 'good' | 'poor'> = {};
          for (const ref of fetchedRefs) {
            if (ref.feedback === 'good' || ref.feedback === 'poor') {
              fb[ref.entry.id] = ref.feedback;
            }
          }
          setFeedbacks(fb);
        }
      } finally {
        setLoading(false);
      }
    },
    [authenticatedFetch]
  );

  const submitFeedback = useCallback(
    async (entryId: string, rating: 'good' | 'poor' | null, refType: string, sessionId: string) => {
      // Optimistic update
      setFeedbacks((prev) => {
        const next = { ...prev };
        if (rating === null) {
          delete next[entryId];
        } else {
          next[entryId] = rating;
        }
        return next;
      });

      setFeedbackLoading((prev) => ({ ...prev, [entryId]: true }));
      try {
        const actualRating = rating ?? 'neutral';
        const res = await authenticatedFetch(`/api/internal/knowledge/${entryId}/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, rating: actualRating, refType }),
        });
        if (res.ok) {
          const data = await res.json();
          // Update confidence in refs
          setRefs((prev) =>
            prev.map((r) =>
              r.entry.id === entryId
                ? {
                    ...r,
                    entry: { ...r.entry, confidence: data.confidence },
                    feedback: actualRating,
                  }
                : r
            )
          );
        }
      } finally {
        setFeedbackLoading((prev) => ({ ...prev, [entryId]: false }));
      }
    },
    [authenticatedFetch]
  );

  return { refs, feedbacks, loading, feedbackLoading, fetchSessionRefs, submitFeedback };
}
```

**Step 2: Commit**

```bash
git add src/hooks/useKnowledgeFeedback.ts
git commit -m "feat: add useKnowledgeFeedback hook for session refs and ratings"
```

---

### Task 8: Create `KnowledgeInjectionCard` component

**Files:**

- Create: `src/features/chat/components/KnowledgeInjectionCard.tsx`

**Step 1: Implement the component**

```typescript
import { BookOpen, ChevronDown, ChevronUp, ThumbsDown, ThumbsUp } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';

const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

interface KnowledgeInjectionCardProps {
  entries: KnowledgeEntry[];
  feedbacks: Record<string, 'good' | 'poor'>;
  feedbackLoading: Record<string, boolean>;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}

const INITIAL_SHOW = 3;

export const KnowledgeInjectionCard: React.FC<KnowledgeInjectionCardProps> = ({
  entries,
  feedbacks,
  feedbackLoading,
  onFeedback,
}) => {
  const { t } = useTranslation('chat');
  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  if (entries.length === 0) return null;

  const ratedCount = Object.keys(feedbacks).length;
  const visibleEntries = expanded ? entries : entries.slice(0, INITIAL_SHOW);
  const hasMore = entries.length > INITIAL_SHOW;

  if (collapsed) {
    return (
      <div className="mx-4 mb-2">
        <button
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
        >
          <BookOpen className="w-4 h-4" />
          <span>
            {t('memory.injection.collapsedSummary', {
              total: entries.length,
              rated: ratedCount,
            })}
          </span>
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div className="mx-4 mb-3">
      <div className="border border-blue-200 dark:border-blue-800 rounded-lg bg-blue-50/50 dark:bg-blue-950/30 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-blue-200/50 dark:border-blue-800/50">
          <div className="flex items-center gap-2 text-sm font-medium text-blue-700 dark:text-blue-300">
            <BookOpen className="w-4 h-4" />
            {t('memory.injection.title', { count: entries.length })}
          </div>
          <button
            onClick={() => setCollapsed(true)}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>

        {/* Entries */}
        <div className="divide-y divide-blue-100 dark:divide-blue-900/50">
          {visibleEntries.map((entry) => (
            <InjectionEntryRow
              key={entry.id}
              entry={entry}
              feedback={feedbacks[entry.id] ?? null}
              loading={feedbackLoading[entry.id] ?? false}
              onFeedback={onFeedback}
            />
          ))}
        </div>

        {/* Show more */}
        {hasMore && !expanded && (
          <button
            onClick={() => setExpanded(true)}
            className="w-full px-3 py-1.5 text-xs text-blue-600 dark:text-blue-400 hover:bg-blue-100/50 dark:hover:bg-blue-900/30 transition-colors"
          >
            {t('memory.injection.showMore', { count: entries.length - INITIAL_SHOW })}
          </button>
        )}
      </div>
    </div>
  );
};

const InjectionEntryRow: React.FC<{
  entry: KnowledgeEntry;
  feedback: 'good' | 'poor' | null;
  loading: boolean;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}> = ({ entry, feedback, loading, onFeedback }) => {
  const handleFeedback = (rating: 'good' | 'poor') => {
    if (loading) return;
    onFeedback(entry.id, feedback === rating ? null : rating);
  };

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-sm">
      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}>
        {entry.category}
      </span>
      <span className="flex-1 truncate text-gray-700 dark:text-gray-300">
        {entry.content.slice(0, 60)}{entry.content.length > 60 ? '...' : ''}
      </span>
      <span className="text-xs text-gray-400 tabular-nums w-8 text-right">
        {entry.confidence.toFixed(2)}
      </span>
      <div className="flex gap-1">
        <button
          onClick={() => handleFeedback('good')}
          disabled={loading}
          className={`p-0.5 rounded transition-colors ${
            feedback === 'good'
              ? 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/40'
              : 'text-gray-300 hover:text-green-500 dark:text-gray-600 dark:hover:text-green-400'
          }`}
        >
          <ThumbsUp className="w-3 h-3" />
        </button>
        <button
          onClick={() => handleFeedback('poor')}
          disabled={loading}
          className={`p-0.5 rounded transition-colors ${
            feedback === 'poor'
              ? 'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/40'
              : 'text-gray-300 hover:text-red-500 dark:text-gray-600 dark:hover:text-red-400'
          }`}
        >
          <ThumbsDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
```

**Step 2: Commit**

```bash
git add src/features/chat/components/KnowledgeInjectionCard.tsx
git commit -m "feat: add KnowledgeInjectionCard component for session top"
```

---

### Task 9: Integrate injection card into ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx` (around line 1410)

**Step 1: Import and use the hook and card**

Add imports:

```typescript
import { KnowledgeInjectionCard } from './KnowledgeInjectionCard';
import { useKnowledgeFeedback } from '@/hooks/useKnowledgeFeedback';
```

In the component body, add the hook:

```typescript
const {
  refs: knowledgeRefs,
  feedbacks: knowledgeFeedbacks,
  feedbackLoading,
  fetchSessionRefs,
  submitFeedback: submitKnowledgeFeedback,
} = useKnowledgeFeedback();
```

Add an effect to fetch refs when session changes:

```typescript
useEffect(() => {
  if (currentSessionId) {
    fetchSessionRefs(currentSessionId);
  }
}, [currentSessionId, fetchSessionRefs]);
```

**Step 2: Render the card before the message list**

In the `itemContent` callback (line ~1410), add before the existing return:

```typescript
itemContent={(index, message) => {
  const prevMessage = index > 0 ? visibleMessages[index - 1] : null;

  return (
    <>
      {/* Show injection card before first message */}
      {index === 0 && injectionEntries.length > 0 && (
        <KnowledgeInjectionCard
          entries={injectionEntries}
          feedbacks={knowledgeFeedbacks}
          feedbackLoading={feedbackLoading}
          onFeedback={(entryId, rating) =>
            submitKnowledgeFeedback(entryId, rating, 'injection', currentSessionId!)
          }
        />
      )}
      {/* ... existing message rendering ... */}
    </>
  );
}}
```

Where `injectionEntries` is derived:

```typescript
const injectionEntries = useMemo(
  () => knowledgeRefs.filter((r) => r.refType === 'injection').map((r) => r.entry),
  [knowledgeRefs]
);
```

**Step 3: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat: integrate KnowledgeInjectionCard into chat message list"
```

---

## Phase 4: Frontend — Tool Call Inline Feedback

### Task 10: Create `KnowledgeRefBadge` and integrate into MessageComponent

**Files:**

- Create: `src/features/chat/components/KnowledgeRefBadge.tsx`
- Modify: `src/features/chat/components/MessageComponent.tsx` (lines 332-458)

**Step 1: Create KnowledgeRefBadge**

A simpler version of the injection card row, designed to render inside tool result areas:

```typescript
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import React from 'react';

const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

interface KnowledgeToolEntry {
  id: string;
  content: string;
  category: string;
  confidence: number;
}

interface KnowledgeRefBadgeProps {
  entries: KnowledgeToolEntry[];
  feedbacks: Record<string, 'good' | 'poor'>;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}

export const KnowledgeRefBadge: React.FC<KnowledgeRefBadgeProps> = ({
  entries,
  feedbacks,
  onFeedback,
}) => {
  if (entries.length === 0) return null;

  return (
    <div className="mt-2 space-y-1 border-t border-gray-200 dark:border-gray-700 pt-2">
      {entries.map((entry) => {
        const fb = feedbacks[entry.id] ?? null;
        return (
          <div key={entry.id} className="flex items-center gap-2 text-xs">
            <span className={`px-1 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}>
              {entry.category}
            </span>
            <span className="flex-1 truncate text-gray-600 dark:text-gray-400">
              {entry.content.slice(0, 50)}
            </span>
            <span className="text-gray-400 tabular-nums">{entry.confidence.toFixed(2)}</span>
            <button
              onClick={() => onFeedback(entry.id, fb === 'good' ? null : 'good')}
              className={`p-0.5 rounded ${fb === 'good' ? 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/40' : 'text-gray-300 hover:text-green-500'}`}
            >
              <ThumbsUp className="w-3 h-3" />
            </button>
            <button
              onClick={() => onFeedback(entry.id, fb === 'poor' ? null : 'poor')}
              className={`p-0.5 rounded ${fb === 'poor' ? 'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/40' : 'text-gray-300 hover:text-red-500'}`}
            >
              <ThumbsDown className="w-3 h-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
```

**Step 2: Add knowledge tool detection in `renderToolContent`**

In `MessageComponent.tsx`, inside `renderToolContent()` (around line 430, before the generic handler), add:

```typescript
// Handle knowledge MCP tools — show entries with feedback buttons
const KNOWLEDGE_TOOLS = [
  'mcp__claude-code-ui__query_knowledge',
  'mcp__claude-code-ui__reinforce_knowledge',
  'mcp__claude-code-ui__list_knowledge',
];

if (KNOWLEDGE_TOOLS.includes(toolName) && toolResult) {
  const entries = parseKnowledgeToolResult(toolResult);
  if (entries.length > 0) {
    return (
      <>
        {renderGenericToolInput(/* existing args */)}
        <KnowledgeRefBadge
          entries={entries}
          feedbacks={knowledgeFeedbacks}
          onFeedback={(entryId, rating) =>
            submitKnowledgeFeedback(entryId, rating, 'tool_query', sessionId)
          }
        />
      </>
    );
  }
}
```

The `parseKnowledgeToolResult` helper extracts entries from the tool result JSON string (handling both search mode `entries` array and single-entry reinforce results).

Note: `knowledgeFeedbacks` and `submitKnowledgeFeedback` need to be passed down as props from ChatInterface → MessageComponent, or accessed via a shared context. The simplest approach is adding them to `MessageComponentProps`.

**Step 3: Commit**

```bash
git add src/features/chat/components/KnowledgeRefBadge.tsx src/features/chat/components/MessageComponent.tsx
git commit -m "feat: add inline knowledge feedback badges for tool call results"
```

---

## Phase 5: Frontend — `#` Knowledge Mention

### Task 11: Create `useKnowledgeMentions` hook

**Files:**

- Create: `src/hooks/useKnowledgeMentions.ts`

**Step 1: Implement the hook (modeled after `useFileMentions.ts`)**

```typescript
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuthenticatedFetch } from '@/hooks/useAuthenticatedFetch';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface UseKnowledgeMentionsReturn {
  showKnowledgeDropdown: boolean;
  filteredEntries: KnowledgeEntry[];
  selectedIndex: number;
  hashPosition: number;
  knowledgeMentions: Array<{ label: string; entryId: string }>;
  knowledgeMentionRegex: RegExp | null;
  knowledgeMentionSet: Set<string>;
  setShowKnowledgeDropdown: (v: boolean) => void;
  setSelectedIndex: (v: number) => void;
  addMention: (entry: KnowledgeEntry) => string; // returns formatted mention text
}

export function useKnowledgeMentions(
  input: string,
  cursorPosition: number
): UseKnowledgeMentionsReturn {
  const authenticatedFetch = useAuthenticatedFetch();
  const [showKnowledgeDropdown, setShowKnowledgeDropdown] = useState(false);
  const [filteredEntries, setFilteredEntries] = useState<KnowledgeEntry[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [hashPosition, setHashPosition] = useState(-1);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  // Detect # and search
  useEffect(() => {
    const textBeforeCursor = input.slice(0, cursorPosition);
    const lastHash = textBeforeCursor.lastIndexOf('#');

    if (lastHash !== -1) {
      const textAfterHash = textBeforeCursor.slice(lastHash + 1);
      // Must have at least 1 char after # and no spaces
      if (textAfterHash.length >= 1 && !textAfterHash.includes(' ')) {
        setHashPosition(lastHash);

        // Debounce API call
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
          try {
            const res = await authenticatedFetch(
              `/api/internal/knowledge?q=${encodeURIComponent(textAfterHash)}&limit=8`
            );
            if (res.ok) {
              const data = await res.json();
              setFilteredEntries(data.entries ?? []);
              setShowKnowledgeDropdown(true);
              setSelectedIndex(-1);
            }
          } catch {
            setShowKnowledgeDropdown(false);
          }
        }, 300);
        return;
      }
    }

    setShowKnowledgeDropdown(false);
    setHashPosition(-1);
  }, [input, cursorPosition, authenticatedFetch]);

  // Extract existing mentions from input
  const knowledgeMentions = useMemo(() => {
    const regex = /#\[([^\]]*)\]\(([a-f0-9-]+)\)/g;
    const mentions: Array<{ label: string; entryId: string }> = [];
    let match;
    while ((match = regex.exec(input)) !== null) {
      mentions.push({ label: match[1], entryId: match[2] });
    }
    return mentions;
  }, [input]);

  const knowledgeMentionRegex = useMemo(() => {
    if (knowledgeMentions.length === 0) return null;
    return /(#\[[^\]]*\]\([a-f0-9-]+\))/g;
  }, [knowledgeMentions]);

  const knowledgeMentionSet = useMemo(
    () => new Set(knowledgeMentions.map((m) => `#[${m.label}](${m.entryId})`)),
    [knowledgeMentions]
  );

  const addMention = useCallback((entry: KnowledgeEntry): string => {
    const label = entry.content.slice(0, 20) + (entry.content.length > 20 ? '...' : '');
    return `#[${label}](${entry.id})`;
  }, []);

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return {
    showKnowledgeDropdown,
    filteredEntries,
    selectedIndex,
    hashPosition,
    knowledgeMentions,
    knowledgeMentionRegex,
    knowledgeMentionSet,
    setShowKnowledgeDropdown,
    setSelectedIndex,
    addMention,
  };
}
```

**Step 2: Commit**

```bash
git add src/hooks/useKnowledgeMentions.ts
git commit -m "feat: add useKnowledgeMentions hook with # detection and search"
```

---

### Task 12: Integrate `#` mentions into ChatInput and TextareaWithHighlight

**Files:**

- Modify: `src/features/chat/components/ChatInput/index.tsx` (line ~394 and handleSubmit)
- Modify: `src/features/chat/components/ChatInput/TextareaWithHighlight.tsx` (line ~26)

**Step 1: Add hook to ChatInput**

After the `useFileMentions` call (line 394):

```typescript
const {
  showKnowledgeDropdown,
  filteredEntries: knowledgeEntries,
  selectedIndex: knowledgeSelectedIndex,
  hashPosition,
  knowledgeMentions,
  knowledgeMentionRegex,
  knowledgeMentionSet,
  setShowKnowledgeDropdown,
  setSelectedIndex: setKnowledgeSelectedIndex,
  addMention,
} = useKnowledgeMentions(input, cursorPosition);
```

**Step 2: Add knowledge dropdown component rendering**

Near where the file dropdown is rendered, add the knowledge dropdown:

```typescript
{showKnowledgeDropdown && knowledgeEntries.length > 0 && (
  <KnowledgeDropdown
    entries={knowledgeEntries}
    selectedIndex={knowledgeSelectedIndex}
    onSelect={(entry) => {
      const mention = addMention(entry);
      const before = input.slice(0, hashPosition);
      const afterCursor = input.slice(cursorPosition);
      setInput(before + mention + ' ' + afterCursor);
      setShowKnowledgeDropdown(false);
    }}
  />
)}
```

Create a simple `KnowledgeDropdown` component inline or as a separate file — a small dropdown list rendering category badge + content preview + confidence for each entry.

**Step 3: Handle keyboard navigation**

In the `onKeyDown` handler, when `showKnowledgeDropdown` is true, handle ArrowUp/ArrowDown/Enter/Escape similarly to the file dropdown.

**Step 4: Update handleSubmit to process `#` mentions**

In `handleSubmit` (line ~446), before sending the message, extract knowledge mentions and append context:

```typescript
// Process knowledge mentions
if (knowledgeMentions.length > 0) {
  const entryIds = knowledgeMentions.map((m) => m.entryId);
  // Append referenced knowledge context to message
  const refBlock = knowledgeMentions.map((m) => `- ${m.label}`).join('\n');
  const messageWithRefs = `${trimmedInput}\n\n<referenced-knowledge>\n${refBlock}\n</referenced-knowledge>`;
  // Use messageWithRefs instead of trimmedInput for submission

  // Write session refs (best-effort)
  authenticatedFetch('/api/internal/knowledge/session-refs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: currentSessionId,
      entryIds,
      refType: 'mention',
    }),
  }).catch(() => {});
}
```

**Step 5: Update TextareaWithHighlight to render knowledge mentions**

Modify `renderInputWithMentions` (line 26) to accept knowledge mention regex/set and render them with green highlight:

```typescript
function renderInputWithMentions(
  text: string,
  fileMentionRegex: RegExp | null | undefined,
  fileMentionSet: Set<string> | undefined,
  knowledgeMentionRegex?: RegExp | null,
  knowledgeMentionSet?: Set<string>
): React.ReactNode {
  if (!text) return '';

  // Combine both regexes
  const combinedRegex = buildCombinedRegex(fileMentionRegex, knowledgeMentionRegex);
  if (!combinedRegex) return text;

  const parts = text.split(combinedRegex);
  return parts.map((part, index) => {
    // Check file mention (blue)
    const isFileMention = fileMentionSet?.has(part) ?? false;
    // Check knowledge mention (green)
    const isKnowledgeMention = knowledgeMentionSet?.has(part) ?? false;

    if (isFileMention) {
      return (
        <span key={index} className="bg-blue-200/70 dark:bg-blue-300/40 px-0.5 rounded-md box-decoration-clone text-transparent">
          {part}
        </span>
      );
    }
    if (isKnowledgeMention) {
      return (
        <span key={index} className="bg-green-200/70 dark:bg-green-300/40 px-0.5 rounded-md box-decoration-clone text-transparent">
          {part}
        </span>
      );
    }
    return <span key={index}>{part}</span>;
  });
}
```

**Step 6: Commit**

```bash
git add src/features/chat/components/ChatInput/index.tsx \
       src/features/chat/components/ChatInput/TextareaWithHighlight.tsx
git commit -m "feat: integrate # knowledge mentions into chat input with green highlighting"
```

---

## Phase 6: i18n

### Task 13: Add i18n keys for injection card and feedback

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/zh-CN/chat.json`

**Step 1: Add English keys**

In the `memory` section:

```json
"injection": {
  "title": "{{count}} knowledge entries injected",
  "collapsedSummary": "{{total}} entries · {{rated}} rated",
  "showMore": "Show {{count}} more",
  "feedbackGood": "Helpful",
  "feedbackPoor": "Not helpful"
},
"feedback": {
  "ratingGood": "Helpful",
  "ratingNeutral": "Neutral",
  "ratingPoor": "Not helpful"
}
```

**Step 2: Add Chinese keys**

```json
"injection": {
  "title": "本次会话注入了 {{count}} 条知识",
  "collapsedSummary": "{{total}} 条知识 · 已评价 {{rated}} 条",
  "showMore": "展开更多 ({{count}} 条)",
  "feedbackGood": "有帮助",
  "feedbackPoor": "没帮助"
},
"feedback": {
  "ratingGood": "有帮助",
  "ratingNeutral": "一般",
  "ratingPoor": "没帮助"
}
```

**Step 3: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: add i18n keys for knowledge injection card and feedback"
```

---

## Summary

| Phase                 | Tasks       | Scope                                                            |
| --------------------- | ----------- | ---------------------------------------------------------------- |
| 1. Backend Data Layer | Tasks 1-3   | DB tables, repository methods, API routes                        |
| 2. Injection Tracking | Tasks 4-6   | buildKnowledgeBlock refactor, core.ts integration, MCP server    |
| 3. Session Top Card   | Tasks 7-9   | useKnowledgeFeedback hook, KnowledgeInjectionCard, ChatInterface |
| 4. Tool Call Feedback | Task 10     | KnowledgeRefBadge, MessageComponent                              |
| 5. `#` Mention        | Tasks 11-12 | useKnowledgeMentions hook, ChatInput, TextareaWithHighlight      |
| 6. i18n               | Task 13     | en + zh-CN translation keys                                      |

Total: 13 tasks, 6 new files, 9 modified files.
