# Cherry-Pick Generator Commits to Correct Parent Worktree

**Date**: 2026-06-04
**Branch**: `feature/harness-cherry-pick-to-main-fix`
**Status**: Approved (Planner self-approved per parent delegation)

## Problem

`server/harness/sub-worktree.ts::cherryPickToMain` cherry-picks a Generator
sub-worktree's commits into the wrong checkout. Both callers
(`server/harness/routes/harness.ts:1671` on completion submission, and
`harness.ts:2228`/`:2233` on `POST /sub-worktree/finalize`) pass
`mainWorkdir: process.cwd()`. `process.cwd()` is the dev-server process's
current directory, which is **always the main repo** regardless of which
worktree spawned the Generator.

A Generator created from `.worktrees/foo/` produces commits on branch
`g-<sid8>`. On submit_completion the cherry-pick runs **in the main repo's
working directory**, replaying those commits onto whatever HEAD the main
repo points at (typically `main`). The intended target — the
`feature/foo` branch checked out in `.worktrees/foo/` — is never touched.

### Observed Damage

12 commits on `origin/main..main` between 2026-06-04 01:55–12:44 with
authorship traceable to Generators that ran inside child worktrees:

- 4 `session-quick-ref` commits: `41ecbca6 0688a267 05c1d47d 529334e3`
- 4 `pge-notify-deadlock` commits already merged: `b189b189 1765f7f6
b07fde1a b5776470`

The function name `cherryPickToMain` literally encodes the bug into the
API surface.

## Root Cause

1. `createSubWorktree({ mainWorkdir, sessionId })` correctly receives the
   **parent worktree path** as `mainWorkdir` (MCP `new_generator` passes
   `resolved_project_path`, which is the Generator's `project_path` =
   parent worktree). The sub is created at `<parent>/.subs/g-<sid8>/`
   from parent's HEAD.
2. `harnessDb.setSubWorktreeInfo(sessionId, subPath, subBranch)`
   persists subPath + subBranch but **not** the parent worktree path.
3. `cherryPickToMain` is later called with `mainWorkdir: process.cwd()`.
   `process.cwd()` ≠ parent worktree. There is no DB record connecting
   the Generator back to its parent worktree, so even if the caller
   wanted to do the right thing it could not, without re-deriving.

## Design

### Resolution Strategy: A + B Hybrid

- **A (primary)**: New column `parent_worktree_path TEXT DEFAULT NULL`
  on `harness_sessions`. Populated by `createSubWorktree` at the same
  call site as subPath/subBranch.
- **B (fallback)**: For legacy rows where `parent_worktree_path IS
NULL`, derive `path.dirname(path.dirname(subPath))`. This works
  because the layout `<parent>/.subs/g-<sid8>/` is fully under
  `createSubWorktree`'s control and has not changed.

A alone leaves the ~12 already-persisted rows without a parent path.
B alone makes the layout convention invisible. A+B is explicit at the
source and resilient to legacy data; the fallback can be deleted in a
future cleanup once all pre-fix rows have aged out.

### API Reshape

- Rename `cherryPickToMain` → `cherryPickToParentWorktree`.
- Drop `mainWorkdir` from `CherryPickInput` and `RemoveInput`. The
  function looks up the parent worktree from `harness_sessions` itself.
  This removes an entire class of "caller passed the wrong CWD" bugs.
  The locking key changes from `input.mainWorkdir` to the resolved
  parent path (or `sessionId` if parent path is unknown).
- Rename internal `mainWorkdir` variable in `createSubWorktree` →
  `parentWorktreePath` (the param name `mainWorkdir` is misleading;
  this is one of the proximate causes of the bug).

### Caller Updates

In `harness.ts`:

```ts
// before
const cpResult = await cherryPickToMain({
  mainWorkdir: process.cwd(),
  sessionId,
});

// after
const cpResult = await cherryPickToParentWorktree({ sessionId });
```

Same for both `removeSubWorktree` invocations and the `POST
/sub-worktree/finalize` route.

### `createSubWorktree` Signature

Stays `{ mainWorkdir, sessionId }` at the public boundary for now (MCP
posts `mainWorkdir` over HTTP at `harness.ts:2194`) — renaming would
require coordinated changes to `mcp-server/harness_tools.py` and risks
breaking in-flight Generators. Internal variable + persistence get the
correct name (`parentWorktreePath`). The HTTP field rename is out of
scope; a follow-up can clean it up once the MCP server is also redeployed.

### DB Migration

Add to the runtime-migration block in `harness-db.ts:180-191`:

```ts
{ column: 'parent_worktree_path', type: 'TEXT DEFAULT NULL' },
```

`setSubWorktreeInfo` signature gains a third arg `parentWorktreePath`.
`getSubWorktreeInfo` return type gains a `parentWorktreePath` field.
Clearing call (`setSubWorktreeInfo(sessionId, '', '')`) passes `''`
for the new arg too.

### Resolution Helpers

New helper `resolveParentWorktreePath(sessionId)`:

```ts
function resolveParentWorktreePath(sessionId: string): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.parentWorktreePath) return info.parentWorktreePath;
  if (info?.subWorktreePath) {
    // Fallback for pre-fix rows: derive from layout convention
    return path.dirname(path.dirname(info.subWorktreePath));
  }
  return null;
}
```

`doCherryPick` and `removeSubWorktree` use this; if it returns null,
return `{ status: 'empty', reason: 'no sub-worktree info' }`.

## Test Plan

New regression test file:
`server/__tests__/regressions/harness-cherry-pick-target-branch.test.ts`

The existing `harness-sub-worktree-lifecycle.test.ts` covers the happy
path with a single repo where parent === main, so it cannot catch the
bug. The new test must construct a **parent worktree distinct from
process.cwd()** and assert the cherry-pick lands on the parent's
branch, not on `main`.

### Test 1 — Parent worktree ≠ CWD: commits go to parent branch

```text
- Init bare-ish main repo M with branch `main`, one init commit.
- Create worktree W = M/.worktrees/feat on branch `feature/feat`.
- Add one commit on `feature/feat` so its HEAD ≠ main's HEAD.
- Call createSubWorktree({ mainWorkdir: W, sessionId: SID }).
- Make a commit in the sub-worktree.
- Call cherryPickToParentWorktree({ sessionId: SID }).
- Assert: HEAD of `feature/feat` advanced, picks up the sub's file.
- Assert: HEAD of `main` is unchanged.
- Assert: removeSubWorktree({ sessionId: SID }) cleans up.
```

### Test 2 — Legacy row (NULL parent_worktree_path): B-fallback works

```text
- Same setup, but bypass createSubWorktree's parent_worktree_path
  persistence by calling setSubWorktreeInfo with the legacy 2-arg
  signature (or write NULL directly).
- Run cherryPickToParentWorktree.
- Assert: still lands on `feature/feat`, not on `main`.
- This proves path.dirname(path.dirname(subPath)) fallback works.
```

### Test 3 — MCP finalize path uses same resolver

Light-weight: call `cherryPickToParentWorktree` after a simulated
conflict was resolved by hand in the sub. Assert it still picks
remaining commits onto the parent branch. (We don't need to spin up
the actual HTTP route or MCP — both share the same function.)

### Existing test fix-up

`harness-sub-worktree-lifecycle.test.ts` currently calls
`cherryPickToMain({ mainWorkdir, sessionId })`. After rename + signature
change it becomes `cherryPickToParentWorktree({ sessionId })`. The
mainRepo IS the parent in that test, so semantics don't change; the
test continues to validate the happy in-place flow.

## Out of Scope

- HTTP field rename (`mainWorkdir` → `parentWorktreePath` in `POST
/sub-worktree/create`): requires coordinated MCP redeploy. Filed as
  follow-up.
- Backfill script for the 12 already-misrouted commits on `main`: that
  is a separate operational decision the user owns (revert? leave?
  cherry-pick into the right branches?). This spec only stops the
  bleeding.
- Cleaning up the 4 prunable `pge-notify-deadlock` sub-worktrees:
  user has explicitly withheld authorization.
- `safe_commit` changes: a different fix landed on `main` at `7557d63f`
  just before this branch; do not touch.

## Acceptance Criteria

1. `cherryPickToMain` no longer exists in `server/harness/sub-worktree.ts`.
   New name `cherryPickToParentWorktree` is the only export.
2. Both call sites in `server/harness/routes/harness.ts` no longer pass
   `process.cwd()`; they only pass `sessionId`.
3. New regression test file exists with at least Tests 1 and 2 above,
   both passing.
4. Existing `harness-sub-worktree-lifecycle.test.ts` updated to new
   signature, passing.
5. `npm run check` passes (typecheck + lint + format).
6. Pre-commit hooks pass.
