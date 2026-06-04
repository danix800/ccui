# Cherry-Pick to Correct Parent Worktree — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop `cherryPickToMain` from misrouting Generator commits to the main repo when the Generator was spawned from a child worktree. Cherry-pick must land on the parent worktree's branch.

**Architecture:** Persist `parent_worktree_path` on `harness_sessions` at sub-worktree creation. Rename `cherryPickToMain` → `cherryPickToParentWorktree`; the function looks up the parent path from DB itself (no `mainWorkdir` arg from callers). Legacy rows fall back to `path.dirname(path.dirname(subPath))`.

**Tech Stack:** TypeScript / Node.js / better-sqlite3 / Jest. Test invocation: `npm run test -- <pattern>`.

**Spec:** `docs/superpowers/specs/2026-06-04-cherry-pick-to-correct-branch.md`

**Split into 2 Generators** (per the "split generators for multi-task plans" rule):

- **G1 — Implementation + Red→Green Test 1**: write the canonical failing regression test, then do the DB migration + rename + caller updates + existing test fixup. Verify Test 1 + existing tests pass.
- **G2 — Additional regression coverage**: add Tests 2 (legacy NULL fallback) and 3 (finalize retry path) to the new regression file. Tests should pass on first run because G1 already implemented the behavior.

---

## File Structure

**Modified:**

- `server/harness/database/harness-db.ts` — add `parent_worktree_path` migration; extend `setSubWorktreeInfo` (3rd arg) and `getSubWorktreeInfo` (return field).
- `server/harness/sub-worktree.ts` — rename internal `mainWorkdir` → `parentWorktreePath` in `createSubWorktree`; persist parent path; rename `cherryPickToMain` → `cherryPickToParentWorktree`; drop `mainWorkdir` from input; add `resolveParentWorktreePath` helper; update `removeSubWorktree` signature similarly.
- `server/harness/routes/harness.ts` — update 3 call sites (lines ~1670–1675, ~2227–2235) to drop `mainWorkdir: process.cwd()`.
- `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts` — update call signatures (rename + drop arg).

**Created:**

- `server/__tests__/regressions/harness-cherry-pick-target-branch.test.ts` — 3 regression tests proving cherry-pick targets the parent worktree.

---

## G1 — Implementation + Test 1

### Task 1: Write the canonical failing regression test (Test 1)

**Files:**

- Create: `server/__tests__/regressions/harness-cherry-pick-target-branch.test.ts`

- [ ] **Step 1: Write Test 1 (parent worktree ≠ CWD)**

```ts
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

import { scrubbedGitEnv } from '@root/server/__tests__/helpers/git-env';

const env = scrubbedGitEnv();

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function commit(cwd: string, msg: string) {
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', msg], {
    cwd,
    env,
  });
}

describe('cherry-pick targets the parent worktree (not main)', () => {
  let mainRepo: string;
  let parentWorktree: string;

  beforeEach(() => {
    mainRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-target-main-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'],
      { cwd: mainRepo, env }
    );
    // Create a sibling worktree on a feature branch — this is the Generator's parent.
    parentWorktree = path.join(mainRepo, '.worktrees', 'feat');
    fs.mkdirSync(path.dirname(parentWorktree), { recursive: true });
    execFileSync('git', ['worktree', 'add', '-b', 'feature/feat', parentWorktree, 'HEAD'], {
      cwd: mainRepo,
      env,
    });
    // Diverge: add a commit on feature/feat so its HEAD ≠ main's HEAD.
    fs.writeFileSync(path.join(parentWorktree, 'feat-pre.txt'), 'pre');
    execFileSync('git', ['add', '.'], { cwd: parentWorktree, env });
    commit(parentWorktree, 'feat pre-existing');
  });

  afterEach(() => {
    fs.rmSync(mainRepo, { recursive: true, force: true });
  });

  it('cherry-picks Generator commits onto the parent worktree branch, not main', async () => {
    const { createSubWorktree, cherryPickToParentWorktree, removeSubWorktree } =
      await import('@server/harness/sub-worktree');

    const sid = 'app-cptarget12345678';
    const mainHeadBefore = git(['rev-parse', 'main'], mainRepo);
    const featHeadBefore = git(['rev-parse', 'feature/feat'], mainRepo);

    const { subPath } = await createSubWorktree({
      mainWorkdir: parentWorktree,
      sessionId: sid,
    });
    expect(fs.existsSync(subPath)).toBe(true);

    fs.writeFileSync(path.join(subPath, 'gen-output.txt'), 'generator wrote this');
    execFileSync('git', ['add', '.'], { cwd: subPath, env });
    commit(subPath, 'gen: add gen-output.txt');

    const result = await cherryPickToParentWorktree({ sessionId: sid });
    expect(result.status).toBe('success');
    expect(result.pickedCommits.length).toBe(1);

    // Commits MUST land on feature/feat, NOT on main.
    expect(git(['rev-parse', 'main'], mainRepo)).toBe(mainHeadBefore);
    expect(git(['rev-parse', 'feature/feat'], mainRepo)).not.toBe(featHeadBefore);
    // File should exist in parent worktree checkout.
    expect(fs.existsSync(path.join(parentWorktree, 'gen-output.txt'))).toBe(true);
    // File should NOT exist in main repo checkout.
    expect(fs.existsSync(path.join(mainRepo, 'gen-output.txt'))).toBe(false);

    await removeSubWorktree({ sessionId: sid });
    expect(fs.existsSync(subPath)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to confirm it FAILS (RED)**

Run: `npm run test -- harness-cherry-pick-target-branch`
Expected: FAIL — likely with `TypeError: cherryPickToParentWorktree is not a function` or a TS compilation error in the test (the symbol doesn't exist yet). This is the red phase. Do NOT commit yet — Task 5 commits the test together with the implementation, so pre-commit hooks (typecheck/lint) pass cleanly without `--no-verify`. Note the exact failure for the Evaluator's review evidence.

---

### Task 2: Add `parent_worktree_path` migration + DB API extension

**Files:**

- Modify: `server/harness/database/harness-db.ts` lines ~180–191 (migration block), ~1568–1589 (set/get).

- [ ] **Step 1: Extend the runtime migration block**

Find the migration loop near `harness-db.ts:180-191`. It currently iterates over `sub_worktree_path` and `sub_branch_name`. Add a third entry:

```ts
// Runtime migration: harness_sessions — sub-worktree isolation (F-I2-2)
for (const { column, type } of [
  { column: 'sub_worktree_path', type: 'TEXT DEFAULT NULL' },
  { column: 'sub_branch_name', type: 'TEXT DEFAULT NULL' },
  { column: 'parent_worktree_path', type: 'TEXT DEFAULT NULL' },
]) {
  try {
    db.prepare(`ALTER TABLE harness_sessions ADD COLUMN ${column} ${type}`).run();
    log.info(`migration: added ${column} column to harness_sessions`);
  } catch {
    // Column already exists — expected on subsequent startups
  }
}
```

- [ ] **Step 2: Extend `HarnessSessionRow` interface near line 281**

Locate the `sub_worktree_path: string | null;` field in the row type declaration (around `harness-db.ts:281`). Add a sibling:

```ts
sub_worktree_path: string | null;
sub_branch_name: string | null;
parent_worktree_path: string | null;
```

(If only the first appears there and the others are derived elsewhere, mirror whatever shape the existing two have.)

- [ ] **Step 3: Update `setSubWorktreeInfo` to a 4-arg signature**

Replace the method at `harness-db.ts:1568`:

```ts
setSubWorktreeInfo(
  sessionId: string,
  subWorktreePath: string,
  subBranchName: string,
  parentWorktreePath: string
): void {
  db.prepare(
    'UPDATE harness_sessions SET sub_worktree_path = ?, sub_branch_name = ?, parent_worktree_path = ? WHERE session_id = ?'
  ).run(
    subWorktreePath || null,
    subBranchName || null,
    parentWorktreePath || null,
    sessionId
  );
},
```

- [ ] **Step 4: Update `getSubWorktreeInfo` return shape**

Replace at `harness-db.ts:1574`:

```ts
getSubWorktreeInfo(
  sessionId: string
): {
  subWorktreePath: string | null;
  subBranchName: string | null;
  parentWorktreePath: string | null;
} | null {
  const row = db
    .prepare(
      'SELECT sub_worktree_path, sub_branch_name, parent_worktree_path FROM harness_sessions WHERE session_id = ?'
    )
    .get(sessionId) as
    | {
        sub_worktree_path: string | null;
        sub_branch_name: string | null;
        parent_worktree_path: string | null;
      }
    | undefined;
  if (!row) return null;
  return {
    subWorktreePath: row.sub_worktree_path,
    subBranchName: row.sub_branch_name,
    parentWorktreePath: row.parent_worktree_path,
  };
},
```

- [ ] **Step 5: Run typecheck to surface all callers that need updating**

Run: `npm run typecheck`
Expected: FAIL at `server/harness/sub-worktree.ts` (calls to old 2-data-arg signature). This is informational — we fix those in Task 3.

---

### Task 3: Rewrite `sub-worktree.ts` — rename, drop `mainWorkdir` from inputs, add resolver

**Files:**

- Modify: `server/harness/sub-worktree.ts` (whole file — incremental edits below).

- [ ] **Step 1: Rename internal `mainWorkdir` in `createSubWorktree` and persist parent path**

Replace the `createSubWorktree` function body (currently `sub-worktree.ts:42-63`) with:

```ts
export async function createSubWorktree(input: CreateInput): Promise<CreateOutput> {
  const sid8 = sidShort(input.sessionId);
  const subBranch = `g-${sid8}`;
  // input.mainWorkdir is misnamed: it's the parent worktree, not necessarily main.
  // We keep the param name for HTTP/MCP backward-compat (see spec out-of-scope).
  const parentWorktreePath = input.mainWorkdir;
  const subsRoot = path.join(parentWorktreePath, '.subs');
  const subDir = path.join(subsRoot, subBranch);
  fs.mkdirSync(subsRoot, { recursive: true });

  const env = scrubbedGitEnv();
  execFileSync('git', ['worktree', 'add', '-b', subBranch, subDir, 'HEAD'], {
    cwd: parentWorktreePath,
    env,
    stdio: 'pipe',
  });

  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, subDir, subBranch, parentWorktreePath);
  } catch (e) {
    log.warn(`setSubWorktreeInfo failed for ${input.sessionId}: ${String(e)}`);
  }
  log.info(`sub-worktree created: ${subDir} (branch ${subBranch}, parent ${parentWorktreePath})`);
  return { subPath: subDir, subBranch };
}
```

- [ ] **Step 2: Replace `CherryPickInput`, `cherryPickToMain`, `doCherryPick` with parent-aware versions**

Replace `sub-worktree.ts:65-194` (everything from `interface CherryPickInput` through end of `doCherryPick`) with:

```ts
interface CherryPickInput {
  sessionId: string;
}

interface CherryPickResult {
  status: 'success' | 'conflict' | 'empty';
  pickedCommits: string[];
  conflictAt?: string;
  reason?: string;
}

/**
 * Resolve the parent worktree that owns the Generator's sub-worktree.
 * Primary source: persisted `parent_worktree_path` on harness_sessions.
 * Fallback for legacy rows (pre-2026-06-04 fix): derive from layout
 * convention `<parent>/.subs/g-<sid8>/` via dirname^2.
 */
function resolveParentWorktreePath(sessionId: string): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.parentWorktreePath) return info.parentWorktreePath;
  if (info?.subWorktreePath) {
    return path.dirname(path.dirname(info.subWorktreePath));
  }
  return null;
}

/**
 * Per-parent-worktree serializer so concurrent submit_completion calls cannot
 * interleave cherry-picks against the same HEAD. Keyed by absolute parent
 * worktree path (or sessionId if parent unknown). Each new caller chains
 * onto the prior promise.
 */
const cherryPickLocks = new Map<string, Promise<unknown>>();

export async function cherryPickToParentWorktree(
  input: CherryPickInput
): Promise<CherryPickResult> {
  const parent = resolveParentWorktreePath(input.sessionId);
  const key = parent ?? `sid:${input.sessionId}`;
  const prev = cherryPickLocks.get(key) ?? Promise.resolve();
  const run = prev.then(async () => doCherryPick(input, parent));
  cherryPickLocks.set(
    key,
    run.catch(() => undefined)
  );
  return await (run as Promise<CherryPickResult>);
}

function resolveSubBranch(
  parentWorktreePath: string,
  sessionId: string,
  env: NodeJS.ProcessEnv
): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.subBranchName) return info.subBranchName;
  const convention = `g-${sidShort(sessionId)}`;
  try {
    execFileSync('git', ['rev-parse', '--verify', `refs/heads/${convention}`], {
      cwd: parentWorktreePath,
      env,
      stdio: 'pipe',
    });
    return convention;
  } catch {
    return null;
  }
}

function resolveSubPath(
  parentWorktreePath: string,
  sessionId: string,
  fallbackBranch: string | null
): string | null {
  const info = harnessDb.getSubWorktreeInfo(sessionId);
  if (info?.subWorktreePath) return info.subWorktreePath;
  if (fallbackBranch) {
    const guess = path.join(parentWorktreePath, '.subs', fallbackBranch);
    if (fs.existsSync(guess)) return guess;
  }
  return null;
}

async function doCherryPick(
  input: CherryPickInput,
  parentWorktreePath: string | null
): Promise<CherryPickResult> {
  if (!parentWorktreePath) {
    return { status: 'empty', pickedCommits: [], reason: 'no parent worktree info' };
  }
  const env = scrubbedGitEnv();
  const subBranch = resolveSubBranch(parentWorktreePath, input.sessionId, env);
  if (!subBranch) {
    return { status: 'empty', pickedCommits: [], reason: 'no sub-worktree info' };
  }

  let mergeBase: string;
  try {
    mergeBase = execFileSync('git', ['merge-base', 'HEAD', subBranch], {
      cwd: parentWorktreePath,
      env,
      encoding: 'utf8',
    }).trim();
  } catch (e) {
    return { status: 'empty', pickedCommits: [], reason: `merge-base failed: ${String(e)}` };
  }

  let revList: string[] = [];
  try {
    const out = execFileSync('git', ['rev-list', '--reverse', `${mergeBase}..${subBranch}`], {
      cwd: parentWorktreePath,
      env,
      encoding: 'utf8',
    });
    revList = out
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch (e) {
    return { status: 'empty', pickedCommits: [], reason: `rev-list failed: ${String(e)}` };
  }
  if (revList.length === 0) {
    return { status: 'empty', pickedCommits: [], reason: 'no new commits in sub' };
  }

  const picked: string[] = [];
  for (const sha of revList) {
    try {
      execFileSync('git', ['cherry-pick', sha], {
        cwd: parentWorktreePath,
        env,
        stdio: 'pipe',
      });
      picked.push(sha);
    } catch (e) {
      try {
        execFileSync('git', ['cherry-pick', '--abort'], {
          cwd: parentWorktreePath,
          env,
          stdio: 'pipe',
        });
      } catch {
        // ignore — abort might fail if cherry-pick state already cleared
      }
      return {
        status: 'conflict',
        pickedCommits: picked,
        conflictAt: sha,
        reason: String(e),
      };
    }
  }
  return { status: 'success', pickedCommits: picked };
}
```

- [ ] **Step 3: Replace `RemoveInput` + `removeSubWorktree`**

Replace `sub-worktree.ts:196-241` (the `RemoveInput` interface through end of `removeSubWorktree`) with:

```ts
interface RemoveInput {
  sessionId: string;
}

export async function removeSubWorktree(input: RemoveInput): Promise<void> {
  const parentWorktreePath = resolveParentWorktreePath(input.sessionId);
  if (!parentWorktreePath) {
    log.warn(`removeSubWorktree: no parent worktree info for ${input.sessionId}`);
    // Still attempt to clear DB row so we don't leak.
    try {
      harnessDb.setSubWorktreeInfo(input.sessionId, '', '', '');
    } catch {
      // best-effort
    }
    return;
  }
  const env = scrubbedGitEnv();
  const subBranch = resolveSubBranch(parentWorktreePath, input.sessionId, env);
  const subPath = resolveSubPath(parentWorktreePath, input.sessionId, subBranch);

  if (subPath) {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', subPath], {
        cwd: parentWorktreePath,
        env,
        stdio: 'pipe',
      });
    } catch (e) {
      log.warn(`worktree remove failed for ${subPath}: ${String(e)}`);
      try {
        fs.rmSync(subPath, { recursive: true, force: true });
      } catch {
        // best-effort
      }
    }
  }

  if (subBranch) {
    try {
      execFileSync('git', ['branch', '-D', subBranch], {
        cwd: parentWorktreePath,
        env,
        stdio: 'pipe',
      });
    } catch (e) {
      log.warn(`branch -D failed for ${subBranch}: ${String(e)}`);
    }
  }

  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, '', '', '');
  } catch (e) {
    log.warn(`clearing sub-worktree info failed for ${input.sessionId}: ${String(e)}`);
  }
}
```

- [ ] **Step 4: Run typecheck**

Run: `npm run typecheck`
Expected: now fails at `server/harness/routes/harness.ts` (still calling old 4-arg signature). That's Task 4.

---

### Task 4: Update callers in `harness.ts`

**Files:**

- Modify: `server/harness/routes/harness.ts` lines ~1668–1675 (completion handler), ~2225–2235 (finalize handler).

- [ ] **Step 1: Update completion handler at `harness.ts:1668-1675`**

Replace:

```ts
            const { cherryPickToMain, removeSubWorktree } =
              await import('@server/harness/sub-worktree');
            const cpResult = await cherryPickToMain({
              mainWorkdir: process.cwd(),
              sessionId,
            });
            if (cpResult.status === 'success') {
              await removeSubWorktree({ mainWorkdir: process.cwd(), sessionId });
```

with:

```ts
            const { cherryPickToParentWorktree, removeSubWorktree } =
              await import('@server/harness/sub-worktree');
            const cpResult = await cherryPickToParentWorktree({ sessionId });
            if (cpResult.status === 'success') {
              await removeSubWorktree({ sessionId });
```

- [ ] **Step 2: Update finalize handler at `harness.ts:2225-2235`**

Replace:

```ts
const { cherryPickToMain, removeSubWorktree } = await import('@server/harness/sub-worktree');
const result = await cherryPickToMain({
  mainWorkdir: process.cwd(),
  sessionId: generatorSessionId,
});
if (result.status === 'success') {
  await removeSubWorktree({
    mainWorkdir: process.cwd(),
    sessionId: generatorSessionId,
  });
}
```

with:

```ts
const { cherryPickToParentWorktree, removeSubWorktree } =
  await import('@server/harness/sub-worktree');
const result = await cherryPickToParentWorktree({
  sessionId: generatorSessionId,
});
if (result.status === 'success') {
  await removeSubWorktree({ sessionId: generatorSessionId });
}
```

- [ ] **Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: now fails at `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts` — that's Task 5.

---

### Task 5: Fix up existing regression test

**Files:**

- Modify: `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts` lines ~29–55, ~57–90.

- [ ] **Step 1: Update first `it()` (happy path)**

Replace at line ~29 onwards:

```ts
it('creates sub, commits in sub, cherry-picks back to main, cleans up', async () => {
  const { createSubWorktree, cherryPickToMain, removeSubWorktree } =
    await import('@server/harness/sub-worktree');

  const sid = 'app-test12345678';
  const { subPath } = await createSubWorktree({
    mainWorkdir: mainRepo,
    sessionId: sid,
  });
  expect(fs.existsSync(subPath)).toBe(true);

  fs.writeFileSync(path.join(subPath, 'hello.txt'), 'world');
  execFileSync('git', ['add', '.'], { cwd: subPath, env });
  execFileSync('git', ['-c', 'user.email=g@g', '-c', 'user.name=g', 'commit', '-m', 'add hello'], {
    cwd: subPath,
    env,
  });

  const result = await cherryPickToMain({ mainWorkdir: mainRepo, sessionId: sid });
  expect(result.status).toBe('success');
  expect(result.pickedCommits.length).toBe(1);
  expect(fs.existsSync(path.join(mainRepo, 'hello.txt'))).toBe(true);

  await removeSubWorktree({ mainWorkdir: mainRepo, sessionId: sid });
  expect(fs.existsSync(subPath)).toBe(false);
});
```

with:

```ts
it('creates sub, commits in sub, cherry-picks back to parent, cleans up', async () => {
  const { createSubWorktree, cherryPickToParentWorktree, removeSubWorktree } =
    await import('@server/harness/sub-worktree');

  const sid = 'app-test12345678';
  const { subPath } = await createSubWorktree({
    mainWorkdir: mainRepo,
    sessionId: sid,
  });
  expect(fs.existsSync(subPath)).toBe(true);

  fs.writeFileSync(path.join(subPath, 'hello.txt'), 'world');
  execFileSync('git', ['add', '.'], { cwd: subPath, env });
  execFileSync('git', ['-c', 'user.email=g@g', '-c', 'user.name=g', 'commit', '-m', 'add hello'], {
    cwd: subPath,
    env,
  });

  const result = await cherryPickToParentWorktree({ sessionId: sid });
  expect(result.status).toBe('success');
  expect(result.pickedCommits.length).toBe(1);
  expect(fs.existsSync(path.join(mainRepo, 'hello.txt'))).toBe(true);

  await removeSubWorktree({ sessionId: sid });
  expect(fs.existsSync(subPath)).toBe(false);
});
```

- [ ] **Step 2: Update second `it()` (conflict case)**

Replace at line ~57 onwards:

```ts
  it('preserves sub on cherry-pick conflict', async () => {
    const { createSubWorktree, cherryPickToMain } = await import('@server/harness/sub-worktree');
    // ... setup ...
    const result = await cherryPickToMain({ mainWorkdir: mainRepo, sessionId: sid });
```

Change the import and call:

```ts
  it('preserves sub on cherry-pick conflict', async () => {
    const { createSubWorktree, cherryPickToParentWorktree } = await import(
      '@server/harness/sub-worktree'
    );
    // ... setup unchanged ...
    const result = await cherryPickToParentWorktree({ sessionId: sid });
```

Leave the rest of the test body (file collide setup, assertions on `result.status === 'conflict'`, `fs.existsSync(subPath)`) unchanged.

- [ ] **Step 3: Run all sub-worktree regression tests**

Run: `npm run test -- harness-sub-worktree-lifecycle harness-cherry-pick-target-branch`
Expected: ALL PASS. Both files green.

- [ ] **Step 4: Run full typecheck + lint + format check**

Run: `npm run check`
Expected: PASS (typecheck + lint + format).

- [ ] **Step 5: Commit the implementation**

```bash
git add server/harness/database/harness-db.ts \
        server/harness/sub-worktree.ts \
        server/harness/routes/harness.ts \
        server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts
git commit -m "fix(harness): cherry-pick Generator commits to parent worktree, not main

Rename cherryPickToMain → cherryPickToParentWorktree, drop the
mainWorkdir arg from callers (it was always process.cwd() = main repo,
silently misrouting Generator commits to main regardless of which
worktree spawned them). Function now resolves the parent worktree path
from harness_sessions.parent_worktree_path (new column populated at
createSubWorktree time), with a path.dirname^2 fallback for legacy
rows.

Empirical impact: 12 commits on main between 2026-06-04 01:55-12:44
landed there because of this bug.

Regression test: harness-cherry-pick-target-branch.test.ts asserts
cherry-pick lands on feature/feat (parent) and NOT on main."
```

This commit should pass pre-commit hooks (typecheck + lint + format already verified in Step 4).

---

## G2 — Additional regression coverage

### Task 6: Add Test 2 (legacy NULL parent_worktree_path fallback)

**Files:**

- Modify: `server/__tests__/regressions/harness-cherry-pick-target-branch.test.ts`

- [ ] **Step 1: Add `it` block for the B-fallback path**

Add inside the existing `describe('cherry-pick targets the parent worktree...')` block, after the Test 1 `it()`:

```ts
it('falls back to dirname^2 when parent_worktree_path is NULL (legacy rows)', async () => {
  const { createSubWorktree, cherryPickToParentWorktree } =
    await import('@server/harness/sub-worktree');
  const { harnessDb } = await import('@server/harness/database/harness-db');

  const sid = 'app-legacy12345678';
  // Insert a harness_sessions row first so setSubWorktreeInfo's UPDATE matches.
  // Use the raw DB handle to bypass type-checked APIs.
  const { default: db } = await import('@server/harness/database/db');
  db.prepare(
    'INSERT INTO harness_sessions (session_id, app_session_id, role, status) VALUES (?, ?, ?, ?)'
  ).run(sid, sid, 'generator', 'active');

  const { subPath } = await createSubWorktree({
    mainWorkdir: parentWorktree,
    sessionId: sid,
  });

  // Simulate a legacy row: clear parent_worktree_path while keeping subPath/subBranch.
  db.prepare('UPDATE harness_sessions SET parent_worktree_path = NULL WHERE session_id = ?').run(
    sid
  );

  fs.writeFileSync(path.join(subPath, 'legacy.txt'), 'legacy');
  execFileSync('git', ['add', '.'], { cwd: subPath, env });
  commit(subPath, 'gen: legacy add');

  const result = await cherryPickToParentWorktree({ sessionId: sid });
  expect(result.status).toBe('success');
  // Must STILL land on feature/feat via fallback derivation.
  expect(fs.existsSync(path.join(parentWorktree, 'legacy.txt'))).toBe(true);
  expect(fs.existsSync(path.join(mainRepo, 'legacy.txt'))).toBe(false);
});
```

NOTE: Verify the exact import path of the SQLite handle (`@server/harness/database/db` may need adjustment — search the codebase for how other regression tests obtain the raw `better-sqlite3` Database instance). If no such helper exists, replace the `db.prepare(...)` calls with a custom path: e.g., delete and reinsert via `harnessDb` APIs, or expose a test-only helper. Acceptable alternative: insert via `harnessDb.createHarnessSession({...})` if such method exists; then run a single raw `UPDATE harness_sessions SET parent_worktree_path = NULL` to simulate the legacy state.

If even that proves awkward, an equally valid Test 2 is: directly call `setSubWorktreeInfo(sid, subPath, subBranch, '')` (empty parent path) to force the fallback, since an empty string and NULL both fail the `info?.parentWorktreePath` truthy check.

- [ ] **Step 2: Run Test 2**

Run: `npm run test -- harness-cherry-pick-target-branch`
Expected: BOTH `it()` blocks PASS.

---

### Task 7: Add Test 3 (finalize retry after manual conflict resolution)

**Files:**

- Modify: `server/__tests__/regressions/harness-cherry-pick-target-branch.test.ts`

- [ ] **Step 1: Add Test 3**

Add another `it` block:

```ts
it('finalize-style retry after manual conflict resolution lands on parent branch', async () => {
  const { createSubWorktree, cherryPickToParentWorktree } =
    await import('@server/harness/sub-worktree');

  // Force a conflict: create a colliding file on feature/feat AND in sub.
  fs.writeFileSync(path.join(parentWorktree, 'collide.txt'), 'parent version');
  execFileSync('git', ['add', '.'], { cwd: parentWorktree, env });
  commit(parentWorktree, 'parent collide');

  const sid = 'app-finalize1234567';
  const { subPath } = await createSubWorktree({
    mainWorkdir: parentWorktree,
    sessionId: sid,
  });
  fs.writeFileSync(path.join(subPath, 'collide.txt'), 'sub version');
  execFileSync('git', ['add', '.'], { cwd: subPath, env });
  commit(subPath, 'sub conflict change');

  // Diverge parent again so cherry-pick will conflict.
  fs.writeFileSync(path.join(parentWorktree, 'collide.txt'), 'parent re-changed');
  execFileSync('git', ['add', '.'], { cwd: parentWorktree, env });
  commit(parentWorktree, 'parent re-change');

  const firstAttempt = await cherryPickToParentWorktree({ sessionId: sid });
  expect(firstAttempt.status).toBe('conflict');

  // Simulate Planner manually resolving by rebasing sub on top of parent.
  // We just delete the offending sub commit and add a non-conflicting one.
  execFileSync('git', ['reset', '--hard', 'HEAD~1'], { cwd: subPath, env });
  fs.writeFileSync(path.join(subPath, 'resolved.txt'), 'resolved');
  execFileSync('git', ['add', '.'], { cwd: subPath, env });
  commit(subPath, 'sub: resolved replacement');

  // Re-run cherry-pick — same code path used by POST /sub-worktree/finalize.
  const retry = await cherryPickToParentWorktree({ sessionId: sid });
  expect(retry.status).toBe('success');
  expect(fs.existsSync(path.join(parentWorktree, 'resolved.txt'))).toBe(true);
  expect(fs.existsSync(path.join(mainRepo, 'resolved.txt'))).toBe(false);
});
```

- [ ] **Step 2: Run all 3 tests**

Run: `npm run test -- harness-cherry-pick-target-branch`
Expected: 3 `it()` blocks PASS.

- [ ] **Step 3: Run the entire harness regression suite to catch unintended breakage**

Run: `npm run test -- harness`
Expected: PASS. No regressions in adjacent harness tests.

- [ ] **Step 4: Run full check**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 5: Commit additional tests**

```bash
git add server/__tests__/regressions/harness-cherry-pick-target-branch.test.ts
git commit -m "test(harness): legacy fallback + finalize retry coverage for parent-worktree cherry-pick"
```

---

## Self-Review Notes

- **Spec coverage**: Resolution Strategy → Task 2 + Task 3 helper; API Reshape → Task 3; Caller Updates → Task 4; DB Migration → Task 2 Step 1; Resolution Helpers → Task 3 Step 2. All 3 spec tests → Tasks 1, 6, 7.
- **Placeholder scan**: One soft spot in Task 6 Step 1 — the DB-handle import path may not be exact. The note in that step gives the Generator two concrete fallbacks (`harnessDb.createHarnessSession` if available, or just pass `''` for the parent arg to force fallback). This is explicit guidance, not a TBD.
- **Type consistency**: `cherryPickToParentWorktree` and `removeSubWorktree` signatures consistent across Tasks 3, 4, 5, 6, 7 (`{ sessionId }` only). `setSubWorktreeInfo` consistent at 4-arg across Tasks 2, 3.
- **--no-verify usage**: NONE. Task 1's red test is left uncommitted intentionally; Task 5 commits test + impl + existing-test-fixup together as one atomic "fix" commit, so all pre-commit hooks run normally.
