---
kind: plan
status: done
owner: dingfei
created: 2026-04-13
updated: 2026-04-13
archived_from: docs/plans/2026-04-13-knowledge-reseed-plan.md
---

# Knowledge Reseed Button Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a Reseed button to the knowledge panel that clears only `source_type='seed'` entries and re-imports from `seed-knowledge.json`, leaving user-created entries intact.

**Architecture:** Three-layer change — DB method → repository method → HTTP route on the backend; hook function → toolbar button + simple confirmation modal on the frontend. Mirrors the existing `clearAll` pattern throughout.

**Tech Stack:** TypeScript, Express, better-sqlite3, React, lucide-react, TailwindCSS

---

### Task 1: DB layer — `deleteSeedEntries()`

**Files:**

- Modify: `server/database/knowledge.ts` — add method after `clearAll` (around line 424)

**Step 1: Add the method**

In `server/database/knowledge.ts`, locate the `clearAll` method (line 424) and add `deleteSeedEntries` after it:

```ts
deleteSeedEntries: (): number => {
  const result = db
    .prepare("DELETE FROM knowledge_entries WHERE source_type = 'seed'")
    .run() as { changes: number };
  return result.changes;
},
```

**Step 2: Verify TypeScript compiles**

```bash
npm run typecheck
```

Expected: no new errors.

**Step 3: Commit**

```bash
git add server/database/knowledge.ts
git commit -m "feat: add deleteSeedEntries() to knowledge DB layer"
```

---

### Task 2: Repository layer — `reseed()`

**Files:**

- Modify: `server/repositories/knowledge.ts` — add method after `clearAll()` (around line 619)

**Step 1: Add the method**

Locate `clearAll()` in `server/repositories/knowledge.ts` and add `reseed()` after it:

```ts
reseed(): { deleted: number; seeded: number } {
  const deleted = knowledgeDb.deleteSeedEntries();
  log.info('Knowledge: cleared seed entries for reseed', { deleted });
  const seeded = this.importSeeds();
  return { deleted, seeded };
}
```

**Step 2: Verify TypeScript compiles**

```bash
npm run typecheck
```

Expected: no new errors.

**Step 3: Commit**

```bash
git add server/repositories/knowledge.ts
git commit -m "feat: add reseed() to knowledge repository"
```

---

### Task 3: Route — `POST /knowledge/reseed`

**Files:**

- Modify: `server/routes/internal/knowledge.ts` — add route before the `DELETE /knowledge/all` block (around line 385)

**Step 1: Add the route**

Find the comment `// DELETE /api/internal/knowledge/all` (line ~385) and insert the reseed route above it:

```ts
// ============================================================================
// POST /api/internal/knowledge/reseed — clear seed entries and re-import
// ============================================================================
router.post('/knowledge/reseed', localhostOnly, (_req: Request, res: Response): void => {
  try {
    const result = knowledgeRepo.reseed();
    log.info('Knowledge: reseed completed', result);
    res.json({ success: true, ...result });
  } catch (error) {
    log.error('Knowledge: reseed error', { err: error });
    res.status(500).json({ error: (error as Error).message });
  }
});
```

**Step 2: Run full check**

```bash
npm run check
```

Expected: zero errors.

**Step 3: Quick manual smoke test**

Start the dev server (`npm run dev:start`) and run:

```bash
curl -s -X POST http://localhost:<port>/api/internal/knowledge/reseed \
  -H "Authorization: Bearer <token>" | jq .
```

Expected response: `{ "success": true, "deleted": N, "seeded": M }`

**Step 4: Commit**

```bash
git add server/routes/internal/knowledge.ts
git commit -m "feat: add POST /knowledge/reseed route"
```

---

### Task 4: Hook — `reseed()` in `useKnowledge`

**Files:**

- Modify: `src/hooks/useKnowledge.ts`

**Step 1: Add return type declaration**

Find the hook's return type interface (around line 87, where `clearAll` is declared):

```ts
clearAll: () => Promise<{ deleted: Record<string, number>; seeded: number } | null>;
```

Add below it:

```ts
reseed: () => Promise<{ deleted: number; seeded: number } | null>;
```

**Step 2: Add the implementation**

Find `const clearAll = useCallback(...)` (around line 253) and add `reseed` after it, following the same pattern:

```ts
const reseed = useCallback(async (): Promise<{
  deleted: number;
  seeded: number;
} | null> => {
  try {
    const res = await authenticatedFetch(`${API_BASE}/knowledge/reseed`, {
      method: 'POST',
    });
    const data = await res.json();
    if (data.success) {
      await refresh();
      return { deleted: data.deleted, seeded: data.seeded };
    }
    return null;
  } catch (error) {
    log.error('Failed to reseed knowledge', { err: error });
    return null;
  }
}, [refresh]);
```

**Step 3: Add to return value**

Find the hook's return object (around line 303) where `clearAll` is returned and add `reseed`:

```ts
reseed,
```

**Step 4: Verify TypeScript compiles**

```bash
npm run typecheck
```

Expected: no new errors.

**Step 5: Commit**

```bash
git add src/hooks/useKnowledge.ts
git commit -m "feat: add reseed() to useKnowledge hook"
```

---

### Task 5: UI — Reseed button + confirmation modal in `FloatingMemory`

**Files:**

- Modify: `src/components/FloatingMemory.tsx`

**Step 1: Add `RefreshCw` to lucide imports**

Find the existing lucide-react import at the top of the file and add `RefreshCw`:

```ts
import {
  // ... existing icons ...
  RefreshCw,
} from 'lucide-react';
```

**Step 2: Add `ReseedModal` component**

Add a new `ReseedModal` component just above `ClearAllModal` (around line 390). It takes a seed count to display in the warning:

```tsx
function ReseedModal({
  onConfirm,
  onCancel,
  seedCount,
}: {
  onConfirm: () => void;
  onCancel: () => void;
  seedCount: number;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999]">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl p-5 max-w-md w-full mx-4">
        <h3 className="text-base font-semibold text-blue-600 dark:text-blue-400 mb-3">
          重置种子知识
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
          将清除所有来源为 seed 的条目（{seedCount}{' '}
          条），并从种子文件重新加载。用户添加的条目不受影响。
        </p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm rounded-md
                       text-gray-600 dark:text-gray-300
                       hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 text-sm rounded-md font-medium
                       bg-blue-600 text-white hover:bg-blue-700"
          >
            确认
          </button>
        </div>
      </div>
    </div>
  );
}
```

**Step 3: Destructure `reseed` from the hook**

Find where `clearAll` is destructured from `useKnowledge` (around line 506):

```ts
clearAll,
```

Add below it:

```ts
reseed,
```

**Step 4: Add state and handler**

Find `const [showClearAllModal, setShowClearAllModal] = useState(false);` (around line 513) and add below it:

```ts
const [showReseedModal, setShowReseedModal] = useState(false);

const handleReseed = useCallback(async () => {
  setShowReseedModal(false);
  const result = await reseed();
  if (result) {
    log.info('Knowledge reseed complete', result);
  }
}, [reseed]);
```

**Step 5: Add the toolbar button**

Find the existing `RotateCcw` clearAll button (around line 790):

```tsx
<button
  onClick={() => setShowClearAllModal(true)}
  className="p-1 rounded transition-colors text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/40 hover:text-orange-600"
  title={t('memory.clearAll.button')}
>
  <RotateCcw size={14} />
</button>
```

Add the reseed button **before** it (to its left):

```tsx
<button
  onClick={() => setShowReseedModal(true)}
  className="p-1 rounded transition-colors text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 hover:text-blue-600"
  title="重置种子知识"
>
  <RefreshCw size={14} />
</button>
```

**Step 6: Add the modal**

Find where `{showClearAllModal && (` is rendered (around line 959) and add the reseed modal alongside it:

```tsx
{
  showReseedModal && (
    <ReseedModal
      onConfirm={handleReseed}
      onCancel={() => setShowReseedModal(false)}
      seedCount={metrics?.inventory?.bySourceType?.['seed'] ?? 0}
    />
  );
}
```

**Step 7: Run full check**

```bash
npm run check
```

Expected: zero errors.

**Step 8: Commit**

```bash
git add src/components/FloatingMemory.tsx
git commit -m "feat: add reseed button and modal to knowledge panel"
```

---

### Task 6: Manual E2E verification

**Step 1: Start dev server**

```bash
npm run dev:start
```

**Step 2: Open knowledge panel in browser**

Navigate to the UI, open the memory/knowledge panel (知识库 tab). Confirm you can see the new `RefreshCw` button in the toolbar.

**Step 3: Click reseed button**

Confirm the modal appears showing the seed count.

**Step 4: Confirm reseed**

Click 确认. Verify:

- Modal closes
- Entry list refreshes
- Seed entries are still present (re-imported)
- Any user-added entries are still present

**Step 5: Verify via DB**

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database('server/database/auth.db');
const rows = db.prepare(\"SELECT source_type, COUNT(*) as n FROM knowledge_entries GROUP BY source_type\").all();
console.log(rows);
"
```

Expected: `seed` entries match seed file count; other source_types unaffected.
