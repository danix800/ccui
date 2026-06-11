---
kind: plan
status: done
owner: dingfei
created: 2026-04-09
updated: 2026-04-09
archived_from: docs/plans/2026-04-09-session-turn-review-plan.md
---

# Session Turn Review Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add human review (good/poor + reason) for each session turn, stored in a new table, exposed via REST API + MCP tool for Secretary/Archaeologist agents.

**Architecture:** New `session_turn_reviews` SQLite table with UPSERT semantics. REST routes on the sessions router. MCP tool `get_turn_reviews` in server.py. Frontend detects turn boundaries via `session.status` event (`!isProcessing`), marks messages with `turnEndIndex`, and renders `TurnReviewCard` inline in the Virtuoso message list.

**Tech Stack:** SQLite, Express, Python MCP (FastMCP/httpx), React, Tailwind CSS, i18next

---

### Task 1: Create `session_turn_reviews` table

**Files:**

- Modify: `server/database/connection.ts:574` (after `knowledge_feedback` table creation)

**Step 1: Add table creation SQL**

In `server/database/connection.ts`, after the `knowledge_feedback` index creation (line 573), add:

```typescript
// session_turn_reviews — human review of each session turn
db.exec(`
        CREATE TABLE IF NOT EXISTS session_turn_reviews (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          turn_index INTEGER NOT NULL,
          rating TEXT NOT NULL,
          reason TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(session_id, turn_index)
        );
        CREATE INDEX IF NOT EXISTS idx_str_session ON session_turn_reviews(session_id);
      `);
```

**Step 2: Verify server starts without errors**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npm run build:server 2>&1 | tail -5`
Expected: Build succeeds

**Step 3: Commit**

```bash
git add server/database/connection.ts
git commit -m "feat: add session_turn_reviews table for human turn review"
```

---

### Task 2: Add repository methods

**Files:**

- Create: `server/repositories/turn-reviews.ts`

**Step 1: Create the repository file**

```typescript
import { getDb } from '../database/connection.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('turn-reviews');

export interface TurnReview {
  id: number;
  sessionId: string;
  turnIndex: number;
  rating: 'good' | 'poor';
  reason: string | null;
  createdAt: string;
}

/**
 * Upsert a turn review. Same session+turn overwrites.
 */
export function upsertTurnReview(
  sessionId: string,
  turnIndex: number,
  rating: 'good' | 'poor',
  reason?: string | null
): TurnReview {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO session_turn_reviews (session_id, turn_index, rating, reason)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(session_id, turn_index) DO UPDATE SET
      rating = excluded.rating,
      reason = excluded.reason,
      created_at = CURRENT_TIMESTAMP
  `);
  stmt.run(sessionId, turnIndex, rating, reason ?? null);

  const row = db
    .prepare(`SELECT * FROM session_turn_reviews WHERE session_id = ? AND turn_index = ?`)
    .get(sessionId, turnIndex) as Record<string, unknown>;

  return mapRow(row);
}

/**
 * Get all reviews for a session, ordered by turn_index.
 */
export function getReviewsBySession(sessionId: string): TurnReview[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM session_turn_reviews WHERE session_id = ? ORDER BY turn_index ASC`)
    .all(sessionId) as Record<string, unknown>[];

  return rows.map(mapRow);
}

function mapRow(row: Record<string, unknown>): TurnReview {
  return {
    id: row.id as number,
    sessionId: row.session_id as string,
    turnIndex: row.turn_index as number,
    rating: row.rating as 'good' | 'poor',
    reason: (row.reason as string) ?? null,
    createdAt: row.created_at as string,
  };
}
```

**Step 2: Verify it compiles**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit 2>&1 | head -10`
Expected: No errors from this file

**Step 3: Commit**

```bash
git add server/repositories/turn-reviews.ts
git commit -m "feat: add turn-reviews repository with upsert and query"
```

---

### Task 3: Add REST API routes

**Files:**

- Modify: `server/routes/internal/sessions.ts:886` (after `/sessions/:sessionId/summary` route, before `/sessions/:sessionId/abort`)

**Step 1: Add import at top of file**

```typescript
import { upsertTurnReview, getReviewsBySession } from '../../repositories/turn-reviews.js';
```

**Step 2: Add POST and GET routes**

Insert after the summary route (after line 886), before the abort route:

```typescript
// ============================================================================
// Turn Reviews — human review of session turn results
// ============================================================================

router.post(
  '/sessions/:sessionId/turn-reviews',
  localhostOnly,
  express.json(),
  (req: Request, res: Response): void => {
    try {
      const { sessionId } = req.params;
      const { turnIndex, rating, reason } = req.body as {
        turnIndex?: number;
        rating?: string;
        reason?: string;
      };

      if (turnIndex === undefined || turnIndex === null) {
        res.status(400).json({ error: 'turnIndex is required' });
        return;
      }
      if (!rating || !['good', 'poor'].includes(rating)) {
        res.status(400).json({ error: 'rating must be good or poor' });
        return;
      }

      const review = upsertTurnReview(sessionId, turnIndex, rating as 'good' | 'poor', reason);
      res.status(201).json({ success: true, review });
    } catch (error) {
      log.error('Turn review: submit error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);

router.get(
  '/sessions/:sessionId/turn-reviews',
  localhostOnly,
  (req: Request, res: Response): void => {
    try {
      const { sessionId } = req.params;
      const reviews = getReviewsBySession(sessionId);
      res.json({ reviews });
    } catch (error) {
      log.error('Turn review: get error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 3: Verify build**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npm run build:server 2>&1 | tail -5`
Expected: Build succeeds

**Step 4: Commit**

```bash
git add server/routes/internal/sessions.ts
git commit -m "feat: add turn review REST API (POST + GET)"
```

---

### Task 4: Add MCP tool `get_turn_reviews`

**Files:**

- Modify: `mcp-server/server.py` (after `reinforce_knowledge` tool, around line 2095)

**Step 1: Add the MCP tool**

Insert after the `reinforce_knowledge` tool function:

```python
@mcp.tool()
async def get_turn_reviews(session_id: str) -> str:
    """Get human turn-by-turn reviews for a session.

    Returns quality ratings (good/poor) with optional reasoning for each turn.
    Use this to check quality signals before extracting knowledge from a session.
    Turns rated 'poor' should be skipped or have lower extraction confidence.
    Turns rated 'good' are worth deeper knowledge extraction.
    turn_index -1 means the overall session rating.

    Args:
        session_id: The session ID to get reviews for
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions/{session_id}/turn-reviews",
                headers=get_headers(),
                timeout=30.0,
            )

            if response.status_code == 200:
                reviews = response.json().get("reviews", [])
                if not reviews:
                    return f"No turn reviews found for session {session_id}."
                lines = []
                for r in reviews:
                    idx = r.get("turnIndex", 0)
                    label = f"Turn {idx}" if idx >= 0 else "Overall"
                    reason = f" — {r['reason']}" if r.get("reason") else ""
                    lines.append(f"- [{r['rating'].upper()}] {label}{reason}")
                return "\n".join(lines)
            else:
                return f"Error: HTTP {response.status_code} — {response.text[:200]}"
    except Exception as e:
        return f"Error: {str(e)}"
```

**Step 2: Verify syntax**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && python3 -c "import ast; ast.parse(open('mcp-server/server.py').read()); print('OK')"`
Expected: `OK`

**Step 3: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat: add get_turn_reviews MCP tool for agent consumption"
```

---

### Task 5: Create `useTurnReviews` hook

**Files:**

- Create: `src/hooks/useTurnReviews.ts`

**Step 1: Create the hook**

```typescript
import { useCallback, useEffect, useState } from 'react';

export interface TurnReview {
  turnIndex: number;
  rating: 'good' | 'poor';
  reason: string | null;
  createdAt: string;
}

export function useTurnReviews(sessionId: string | null) {
  const [reviews, setReviews] = useState<Map<number, TurnReview>>(new Map());
  const [loading, setLoading] = useState(false);

  // Load existing reviews when session changes
  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    fetch(`/api/internal/sessions/${sessionId}/turn-reviews`)
      .then((r) => r.json())
      .then((data) => {
        const map = new Map<number, TurnReview>();
        for (const r of data.reviews ?? []) {
          map.set(r.turnIndex, r);
        }
        setReviews(map);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [sessionId]);

  const submitReview = useCallback(
    async (turnIndex: number, rating: 'good' | 'poor', reason?: string) => {
      if (!sessionId) return;

      // Optimistic update
      setReviews((prev) => {
        const next = new Map(prev);
        next.set(turnIndex, {
          turnIndex,
          rating,
          reason: reason ?? null,
          createdAt: new Date().toISOString(),
        });
        return next;
      });

      try {
        await fetch(`/api/internal/sessions/${sessionId}/turn-reviews`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ turnIndex, rating, reason }),
        });
      } catch {
        // Revert on failure
        setReviews((prev) => {
          const next = new Map(prev);
          next.delete(turnIndex);
          return next;
        });
      }
    },
    [sessionId]
  );

  const getReview = useCallback(
    (turnIndex: number): TurnReview | undefined => reviews.get(turnIndex),
    [reviews]
  );

  return { reviews, loading, submitReview, getReview };
}
```

**Step 2: Verify it compiles**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit 2>&1 | grep useTurnReviews`
Expected: No errors

**Step 3: Commit**

```bash
git add src/hooks/useTurnReviews.ts
git commit -m "feat: add useTurnReviews hook with optimistic updates"
```

---

### Task 6: Create `TurnReviewCard` component

**Files:**

- Create: `src/features/chat/components/TurnReviewCard.tsx`

**Step 1: Create the component**

```tsx
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { TurnReview } from '@/hooks/useTurnReviews';

interface TurnReviewCardProps {
  turnIndex: number;
  review?: TurnReview;
  onSubmit: (turnIndex: number, rating: 'good' | 'poor', reason?: string) => void;
}

export const TurnReviewCard: React.FC<TurnReviewCardProps> = ({ turnIndex, review, onSubmit }) => {
  const { t } = useTranslation('chat');
  const [expanded, setExpanded] = useState(false);
  const [reason, setReason] = useState(review?.reason ?? '');

  const isSession = turnIndex === -1;
  const label = isSession
    ? t('turnReview.sessionComplete', 'Session complete')
    : t('turnReview.turnComplete', {
        index: turnIndex + 1,
        defaultValue: `Turn ${turnIndex + 1} complete`,
      });

  const handleRate = (rating: 'good' | 'poor') => {
    if (review?.rating === rating) return;
    onSubmit(turnIndex, rating, reason || undefined);
    setExpanded(true);
  };

  const handleSubmitReason = () => {
    if (review) {
      onSubmit(turnIndex, review.rating, reason || undefined);
    }
    setExpanded(false);
  };

  return (
    <div className="mx-0 sm:mx-4 my-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 text-xs">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-gray-500 dark:text-gray-400">
          {label}
          {review && (
            <span className="ml-2 text-gray-400">✓ {t('turnReview.submitted', 'Reviewed')}</span>
          )}
        </span>
        <button
          onClick={() => handleRate('good')}
          className={`p-1 rounded transition-colors ${
            review?.rating === 'good'
              ? 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/40'
              : 'text-gray-300 hover:text-green-500'
          }`}
          title={t('turnReview.good', 'Good')}
        >
          <ThumbsUp className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => handleRate('poor')}
          className={`p-1 rounded transition-colors ${
            review?.rating === 'poor'
              ? 'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/40'
              : 'text-gray-300 hover:text-red-500'
          }`}
          title={t('turnReview.poor', 'Poor')}
        >
          <ThumbsDown className="w-3.5 h-3.5" />
        </button>
      </div>
      {expanded && review && (
        <div className="mt-1.5 flex gap-2">
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('turnReview.reasonPlaceholder', 'Reason (optional)...')}
            className="flex-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-xs text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-500"
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmitReason();
              if (e.key === 'Escape') setExpanded(false);
            }}
          />
          <button
            onClick={handleSubmitReason}
            className="px-2 py-1 rounded bg-blue-500 text-white text-xs hover:bg-blue-600"
          >
            {t('turnReview.submit', 'Submit')}
          </button>
        </div>
      )}
    </div>
  );
};
```

**Step 2: Verify it compiles**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit 2>&1 | grep TurnReviewCard`
Expected: No errors

**Step 3: Commit**

```bash
git add src/features/chat/components/TurnReviewCard.tsx
git commit -m "feat: add TurnReviewCard component for turn-level feedback"
```

---

### Task 7: Integrate turn tracking and TurnReviewCard into ChatInterface

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`
- Modify: message type definition (wherever `AppChatMessage` is defined)

This is the most involved task. Three changes:

**Step 1: Add `turnEndIndex` to `AppChatMessage` type**

Find the `AppChatMessage` interface and add:

```typescript
turnEndIndex?: number;
```

**Step 2: Add imports and hook**

At the imports section of ChatInterface.tsx, add:

```typescript
import { TurnReviewCard } from '@/features/chat/components/TurnReviewCard';
import { useTurnReviews } from '@/hooks/useTurnReviews';
```

Inside the component body, near other hooks, add:

```typescript
const { submitReview: submitTurnReview, getReview: getTurnReview } =
  useTurnReviews(currentSessionId);
const turnIndexRef = useRef(0);
```

**Step 3: Mark turn boundaries**

In the `onSessionNotProcessing` handler (or equivalent — the `!event.isProcessing` code path in `contractEventHandler.ts` line 642), mark the last assistant message with `turnEndIndex` and increment the counter.

Find where `onSessionNotProcessing` is defined or create a new callback:

```typescript
// When a turn completes, mark the last assistant message
const handleTurnComplete = useCallback(() => {
  const currentTurn = turnIndexRef.current;
  setChatMessages((prev) => {
    const msgs = [...prev];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'assistant' && msgs[i].turnEndIndex === undefined) {
        msgs[i] = { ...msgs[i], turnEndIndex: currentTurn };
        break;
      }
    }
    return msgs;
  });
  turnIndexRef.current = currentTurn + 1;
}, []);
```

Wire this into the event handler's `!isProcessing` branch. The exact integration depends on how `contractEventHandler` communicates back — it uses `onSessionNotProcessing` callback (line 646). Pass `handleTurnComplete` as that callback or call it from there.

**Step 4: Render TurnReviewCard in itemContent**

In the `itemContent` callback (line 1433), after the `</div>` wrapping `<MessageComponent>` (line 1516), before the closing `</>` (line 1517), add:

```tsx
{
  message.turnEndIndex !== undefined && (
    <TurnReviewCard
      turnIndex={message.turnEndIndex}
      review={getTurnReview(message.turnEndIndex)}
      onSubmit={submitTurnReview}
    />
  );
}
```

**Step 5: Reset turn index on session change**

When `currentSessionId` changes, reset the turn counter:

```typescript
useEffect(() => {
  turnIndexRef.current = 0;
}, [currentSessionId]);
```

**Step 6: Verify it compiles**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npx tsc --noEmit 2>&1 | head -10`
Expected: No errors

**Step 7: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx src/types/
git commit -m "feat: integrate turn tracking and TurnReviewCard into ChatInterface"
```

---

### Task 8: Add i18n keys

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/zh-CN/chat.json`

**Step 1: Add English keys**

Add to `en/chat.json`:

```json
"turnReview": {
  "turnComplete": "Turn {{index}} complete",
  "sessionComplete": "Session complete",
  "good": "Good",
  "poor": "Poor",
  "reasonPlaceholder": "Reason (optional)...",
  "submit": "Submit",
  "submitted": "Reviewed"
}
```

**Step 2: Add Chinese keys**

Add to `zh-CN/chat.json`:

```json
"turnReview": {
  "turnComplete": "第 {{index}} 轮完成",
  "sessionComplete": "会话完成",
  "good": "好",
  "poor": "差",
  "reasonPlaceholder": "理由（可选）...",
  "submit": "提交",
  "submitted": "已评价"
}
```

**Step 3: Commit**

```bash
git add src/i18n/locales/en/chat.json src/i18n/locales/zh-CN/chat.json
git commit -m "feat: add turn review i18n keys (en + zh-CN)"
```

---

### Task 9: Manual verification

**Step 1: Start dev server and test**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && npm run dev`

**Step 2: Verify the following manually**

1. Open a session and send a message
2. When the turn completes, a TurnReviewCard appears below the last assistant message
3. Click 👍 — card shows reviewed state, reason input expands
4. Type a reason and press Enter — reason is saved
5. Click 👎 — rating switches to poor
6. Send another message — a new TurnReviewCard appears for turn 2
7. Refresh page — previously submitted reviews are loaded and displayed correctly

**Step 3: Test API directly**

```bash
# Submit a review
curl -s -X POST http://localhost:3002/api/internal/sessions/TEST_SESSION/turn-reviews \
  -H "Content-Type: application/json" \
  -d '{"turnIndex": 0, "rating": "good", "reason": "test"}'

# Query reviews
curl -s http://localhost:3002/api/internal/sessions/TEST_SESSION/turn-reviews

# Test MCP tool (via MCP inspector or agent session)
```

Expected: Both return valid JSON with correct data
