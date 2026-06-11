---
kind: plan
status: done
owner: dingfei
created: 2026-04-13
updated: 2026-04-13
archived_from: docs/plans/2026-04-13-knowledge-reseed-design.md
---

# Knowledge Reseed Button — Design

**Date**: 2026-04-13
**Status**: Approved

## Problem

Seed knowledge (`source_type = 'seed'`) lives in `server/data/seed-knowledge.json`. After updating the file, the only way to apply changes is a full factory reset (`clearAll`), which wipes all user-added entries. There is no targeted way to refresh only seed entries.

## Solution

Add a **Reseed** button to the knowledge panel toolbar. It clears only `source_type = 'seed'` entries and re-imports from the seed file, leaving all user-created entries untouched.

## Scope

**Out of scope**: changes to seed file format, upsert/merge semantics, i18n keys beyond what's needed.

---

## Backend Changes

### 1. `server/database/knowledge.ts`

Add `deleteSeedEntries()`:

```ts
deleteSeedEntries(): number {
  const result = db.prepare(
    "DELETE FROM knowledge_entries WHERE source_type = 'seed'"
  ).run();
  return result.changes;
}
```

### 2. `server/repositories/knowledge.ts`

Add `reseed()` method:

```ts
reseed(): { deleted: number; seeded: number } {
  const deleted = knowledgeDb.deleteSeedEntries();
  log.info('Knowledge: cleared seed entries', { deleted });
  const seeded = this.importSeeds();
  return { deleted, seeded };
}
```

### 3. `server/routes/internal/knowledge.ts`

Add route (before the `/:id` catch-all):

```ts
router.post('/knowledge/reseed', localhostOnly, (_req, res) => {
  try {
    const result = knowledgeRepo.reseed();
    log.info('Knowledge: reseed completed', result);
    res.json(result);
  } catch (error) {
    log.error('Knowledge: reseed error', { err: error });
    res.status(500).json({ error: 'Reseed failed' });
  }
});
```

---

## Frontend Changes

### 4. `src/hooks/useKnowledge.ts`

Add `reseed` function alongside existing `clearAll`:

```ts
reseed: () => Promise<{ deleted: number; seeded: number } | null>;
```

Calls `POST /api/internal/knowledge/reseed`, returns result or null on error.

### 5. `src/components/FloatingMemory.tsx`

**Button**: Add reseed button to the right of the existing `+` and `RotateCcw` buttons in the toolbar. Use `RefreshCw` icon (lucide-react), styled similarly to the clearAll button but with a different color (e.g. blue/teal instead of orange).

**Modal**: Simple confirmation modal (no text input required):

- Title: 「重置种子知识」
- Body: 「将清除所有来源为 seed 的条目（N 条），并从种子文件重新加载。用户添加的条目不受影响。」
  (N = count of seed entries, shown dynamically from metrics)
- Buttons: 取消 / 确认

**After confirm**: call `reseed()`, refresh entry list, show brief success feedback (e.g. toast or inline count).

---

## Data Flow

```
Click reseed → modal → confirm
  → POST /api/internal/knowledge/reseed
  → deleteSeedEntries() [DELETE WHERE source_type='seed']
  → importSeeds() [re-read seed-knowledge.json, insert]
  → { deleted: N, seeded: M }
  → refresh entries list
```

---

## No Migration Required

`source_type` column already exists on `knowledge_entries`. The DELETE query is a standard SQL filter — no schema changes needed.
