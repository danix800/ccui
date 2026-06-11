---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-13
updated: 2026-04-13
archived_from: docs/knowledge-store/improve/soft-delete-lifecycle.md
---

# Knowledge Entry Soft-Delete & Lifecycle Design

## Problem

Knowledge entries can be hard-deleted (by reseed, user delete, etc.) while still being referenced by active sessions via `session_knowledge_refs`. This causes:

1. **Injection count mutation**: A session starts with 4 injected entries, but after a reseed deletes 3 seed entries, the injection card shows only 1.
2. **Orphaned refs**: `session_knowledge_refs` rows point to non-existent entries. `getSessionRefsWithEntries()` silently filters them out.
3. **No audit trail**: Once hard-deleted, there's no record of what was there or why it was removed.

### Root Cause Timeline (observed)

```
06:14:01  reseed: delete 4 old seed entries, insert 4 new ones
06:14:48  session injection: injects 4 entries (3 are new seeds)
06:29:42  reseed again (server restart): deletes 4 seed entries
          → 3 of the 4 injected entries vanish
          → session_knowledge_refs cascade-deleted
          → frontend shows 1 instead of 4
```

## Design

### Status Lifecycle

Add `deleted` to the existing `KnowledgeStatus` union:

```
active → deprecated    (link_knowledge action='deprecate' / supersede)
active → deleted       (delete_knowledge / reseed replacement)
deprecated → active    (restore — user/agent decision)
deprecated → deleted   (confirm removal)
deleted → [hard delete] (lifecycle cleanup, after grace period + no refs)
```

```mermaid
stateDiagram-v2
    [*] --> active : create / seed
    active --> deprecated : deprecate / supersede
    active --> deleted : delete / reseed
    deprecated --> active : restore
    deprecated --> deleted : confirm removal
    contested --> active : resolve (winner)
    contested --> deprecated : resolve (loser)
    deleted --> [*] : lifecycle hard-delete (grace period + no refs)
```

### Status Semantics

| Status       | Meaning                                      | Injection                   | Default query    | `includeDeprecated` query | Session ref display  | Cleanup           |
| ------------ | -------------------------------------------- | --------------------------- | ---------------- | ------------------------- | -------------------- | ----------------- |
| `active`     | Normal, current knowledge                    | Participates in FTS scoring | Returned         | Returned                  | Normal               | —                 |
| `deprecated` | Outdated / replaced, but has reference value | Excluded                    | Excluded         | Returned                  | Gray / strikethrough | 90 days + no refs |
| `contested`  | Uncertain, possibly contradicted             | Deprioritized (optional)    | Returned, marked | Returned                  | Warning badge        | —                 |
| `deleted`    | Explicitly removed, no reference value       | Excluded                    | Excluded         | Excluded                  | Gray / strikethrough | 30 days + no refs |

### Key Difference: `deprecated` vs `deleted`

- **`deprecated`**: "This knowledge is outdated but historically correct. Keep for reference." Visible via `includeDeprecated=true`.
- **`deleted`**: "This should not exist. Remove it." Not visible even with `includeDeprecated=true`. Only visible via direct ID lookup or admin tools.

## Changes Required

### 1. Database Layer (`server/database/knowledge.ts`)

- Add `'deleted'` to `KnowledgeStatus` type:
  ```typescript
  export type KnowledgeStatus = 'active' | 'deprecated' | 'contested' | 'deleted';
  ```
- `deleteEntry(id)`: Change from `DELETE` to `UPDATE status = 'deleted'`.
- `search()` / `list()`: Exclude `status = 'deleted'` (already exclude `deprecated` unless `includeDeprecated`).
- Add `hardDelete(id)`: Actual `DELETE FROM` for lifecycle cleanup only.

### 2. Reseed Logic (`server/database/knowledge.ts`)

- `deleteSeedEntries()` → rename to `deprecateSeedEntries()`:
  ```sql
  UPDATE knowledge_entries SET status = 'deprecated'
  WHERE source_type = 'seed' AND status = 'active'
  ```
- Remove the cascade `DELETE FROM session_knowledge_refs` — refs stay intact.
- New seed entries get fresh IDs as before.

### 3. Delete API (`server/routes/internal/knowledge.ts`)

- `DELETE /api/internal/knowledge/:id`:
  - Change from hard delete to `status → 'deleted'`.
  - Response unchanged (still 200 with `{ success: true }`).
- `DELETE /api/internal/knowledge/all` (factory reset):
  - Keep as hard delete (it's a nuclear option by design).

### 4. MCP Layer (`mcp-server/server.py`)

- `delete_knowledge` tool: Update docstring to reflect soft-delete behavior.
- Add optional `permanent: bool` parameter for hard delete (admin use only, default `false`).

### 5. Session Refs (`server/repositories/knowledge.ts`)

- `getSessionRefsWithEntries()`:
  - No longer filters out null entries (entries always exist now).
  - Include entry `status` in the returned object so UI can render accordingly.

### 6. Lifecycle Cleanup (`server/jobs/knowledge-cleanup.ts`)

Extend the existing cleanup job with a new phase:

```
Phase: Hard-delete grace period cleanup
  - Find entries WHERE status = 'deleted'
    AND updated_at < NOW() - 30 days
    AND id NOT IN (SELECT entry_id FROM session_knowledge_refs
                   WHERE session_id IN (SELECT session_id FROM app_sessions WHERE status = 'active'))
  - Hard DELETE these entries + their refs/feedback/events

Phase: Deprecated cleanup (existing, adjust)
  - Find entries WHERE status = 'deprecated'
    AND updated_at < NOW() - 90 days
    AND id NOT IN (active session refs)
  - Hard DELETE
```

### 7. Knowledge Injection (`server/utils/knowledge-injection.ts`)

- FTS query already filters by `status != 'deprecated'`. Add `status != 'deleted'` to the filter.
- No other changes needed — injection only picks `active` (and optionally `contested`) entries.

## Migration

No schema migration needed — `status` column already exists as TEXT. The new `'deleted'` value is just a new enum member. Existing entries are unaffected.

## Test Updates

- R-02 style tests: Verify `delete_knowledge` sets `status='deleted'` instead of removing the row.
- Reseed tests: Verify old seeds become `deprecated`, refs are preserved.
- Session ref tests: Verify `getSessionRefsWithEntries` returns deprecated/deleted entries with status.
- Lifecycle tests: Verify hard-delete only happens after grace period + no active refs.
