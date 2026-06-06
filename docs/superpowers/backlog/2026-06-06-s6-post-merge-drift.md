# S6 Post-Merge Drift Items

**Source:** S6 Triage Inbox feature work on `feature/s6-triage-inbox` @ `7c8fa5af`
**Recorded:** 2026-06-06
**Memory references:** global mem `5f11209c` (drift), `407966c9` (plan overrides)

This file consolidates discrepancies discovered during the S6 PGE cycle that were NOT
addressed by the shipped code. They are tracked here so a post-merge cleanup pass can
work through them without re-deriving the analysis.

---

## D1 — Spec/code name drift: `InboxNotificationFrame` vs `InboxWsFrame`

- **Spec location:** `docs/superpowers/specs/2026-06-05-s6-triage-inbox-design.md` §6 line 341
  names the WS union type `InboxNotificationFrame`.
- **Plan & shipped code:** plan §4.6 line 164 and `src/types/inbox.ts:54` use `InboxWsFrame`.
- **Authority:** plan/code is authoritative; spec is stale.
- **Fix:** one-line spec edit renaming `InboxNotificationFrame` → `InboxWsFrame`.
- **Severity:** low (cosmetic doc drift; no runtime impact).
- **Evidence:** durably recorded in mem entries `378e68e6`, `4594d0b4`, `b8ab1bb5`.

## D2 — devDeps env-leak: `NODE_ENV=production` in sub-worktrees

- **Symptom:** Sub-worktrees created via `new_generator` inherit `NODE_ENV=production` from
  the parent shell, causing `npm install` to skip devDeps. Generators land in worktrees
  with no `node_modules` and cannot run tests until `../../node_modules` is symlinked.
- **Workarounds applied:** Multiple G3–G7 Generators manually symlinked or re-ran
  `NODE_ENV=development npm install` inside their sub-worktrees.
- **Fix options:**
  1. Automate the symlink in `F-I2-2` (sub-worktree creation step), OR
  2. Wrap sub-worktree init with explicit `NODE_ENV=development npm install`.
- **Severity:** medium (workflow friction across every parallel Generator; not a code defect).
- **Scope:** harness infrastructure — needs its own FL, not part of S6 cleanup.

## D3 — ts-jest ESM hoisting pattern

- **Pattern:** Backend tests under `server/__tests__/` must mock ESM modules via
  `jest.unstable_mockModule(...)` + top-level `await import(...)`, because the
  `default-esm` preset does not hoist `jest.mock`.
- **Status:** followed correctly throughout G2–G3 backend work. No code change required.
- **Action:** pattern record only. Revisit if backend ever moves off ts-jest.

## D4 — vitest vs jest divergence

- **Layout:** frontend uses `vitest + happy-dom + RTL`; backend uses `ts-jest` ESM.
- **Incidents:** early Generators occasionally mixed jest-style code into vitest files
  (and vice-versa); caught by `npm run check` lint rules during PGE.
- **Status:** the divide is intentional. Pattern record only — no action.

---

## Retrieval

Post-merge cleanup session can pull this plus the 8-overrides record via:

```
mem_query(tags=['s6', 'cleanup'])
```

The two memory entries together (`5f11209c` drift + `407966c9` plan-vs-code overrides)
give the cleanup planner the complete picture.

## Action summary

| Item | Action                                  | Scope            |
| ---- | --------------------------------------- | ---------------- |
| D1   | one-line spec rename                    | S6 doc commit    |
| D2   | automate sub-worktree env / symlink fix | harness infra FL |
| D3   | none (pattern record)                   | —                |
| D4   | none (pattern record)                   | —                |
