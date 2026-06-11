---
kind: plan
status: done
owner: dingfei
created: 2026-06-04
updated: 2026-06-04
archived_from: docs/plans/2026-06-04-project-cwd-encoding-match.md
---

# Project Path Resolution: Encoding-Match Heuristic

## Background

`server/projects/discovery.ts::extractProjectDirectory` derives a project's path by scanning JSONL `cwd` entries. The current algorithm — "pick the most frequent CWD" — flips between two regressions every time it's tweaked:

| Scenario                         | What happens                                  | Old "most-recent"          | Old "common-ancestor"  | Current "most-frequent"                          |
| -------------------------------- | --------------------------------------------- | -------------------------- | ---------------------- | ------------------------------------------------ |
| A. Agent `cd src/sub` repeatedly | CWDs: `/repo` (235) and `/repo/src/sub` (256) | broken (returns last `cd`) | ✅ `/repo`             | ❌ `/repo/src/sub` (256 > 235) — **current bug** |
| B. Worktree project              | CWDs almost all `/repo/.worktrees/feature`    | ✅                         | ❌ merges into `/repo` | ✅                                               |

Real-world reproduction (today): project `~/.claude/projects/-Users-dingfei-Sources-mule-run-mmessage-muleteam-testing/` has 256 entries pointing at `…/src/muleteam` and 235 at the root, so the sidebar shows the wrong path and a wrong display name (`muleteam` — picked up from `src/muleteam/package.json`).

## Root cause

The frequency heuristic has no idea **which CWD the user originally opened Claude in**. But that information is recorded in the JSONL directory's name: it's the encoding of the original path, where `/` and `.` are both replaced with `-` (see how `~/.claude/projects/-Users-dingfei-Sources-muleteam--worktrees-agent-runner` decodes to `/Users/dingfei/Sources/muleteam/.worktrees/agent-runner`).

**Encoding-match heuristic**: among the candidate CWDs, prefer the one whose encoded form equals the JSONL project directory name. This works for both scenarios:

- A: root path encodes to the project dir name → returns root ✅
- B: worktree path encodes to the project dir name → returns worktree ✅
- Neither matches (rare: project moved/renamed on disk) → fall back to current most-frequent + tie-break logic

The encoding rule (`cwd.replace(/[/.]/g, '-')`) is already used in the codebase at `src/hooks/useMenuOperations.ts:136` for the "copy JSONL path" menu item, so we are not inventing a new convention.

## Plan

### Phase 1 — Failing regression test (RED)

Add a test to `server/__tests__/regressions/discovery-worktree-cwd-pollution.test.ts` (extend the existing file — same module under test, identical fixture machinery):

```ts
it('prefers the CWD whose encoded form matches the project dir name (scenario A: agent cd into subdir)', async () => {
  // Real-world scenario: agent cd's into src/muleteam, polluting the cwd distribution.
  // The project root has fewer CWD hits than the subdir, but its encoded form matches
  // the JSONL project directory name.
  const projectName = '-Users-test-mule-run-mmessage-muleteam-testing';
  const rootCwd = '/Users/test/mule-run-mmessage-muleteam-testing';
  const subdirCwd = '/Users/test/mule-run-mmessage-muleteam-testing/src/muleteam';

  writeJsonl(projectName, [
    { cwd: subdirCwd, count: 256 }, // most frequent — the polluted one
    { cwd: rootCwd, count: 235 }, // less frequent but encoded form matches projectName
  ]);

  const result = await extractProjectDirectory(projectName);
  expect(result).toBe(rootCwd);
});

it('handles project names with dashes (encoding is dash-replacement, not reversible)', async () => {
  // Same idea, but a name that highlights dash-encoding ambiguity:
  // raw name has real dashes that would mis-decode if we naively decoded the dir name.
  const projectName = '-Users-test-my-project--worktrees-feature';
  const worktreeCwd = '/Users/test/my-project/.worktrees/feature';
  const mainCwd = '/Users/test/my-project';

  writeJsonl(projectName, [
    { cwd: mainCwd, count: 50 }, // most frequent (sub-agent ran here)
    { cwd: worktreeCwd, count: 10 }, // less frequent BUT encoded form matches projectName
  ]);

  const result = await extractProjectDirectory(projectName);
  expect(result).toBe(worktreeCwd);
});
```

Run only these tests, confirm RED:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/fix-project-cwd-encoding-match
npx vitest run server/__tests__/regressions/discovery-worktree-cwd-pollution.test.ts
```

Both new tests must fail with the current code. If they pass, the reproduction is wrong — stop and re-check.

### Phase 2 — Fix (GREEN)

In `server/projects/discovery.ts`, inside the `else { /* Multiple cwd values */ }` branch of `extractProjectDirectory`, add the encoding-match check as the **first** strategy. Only fall back to the existing tie/most-frequent logic when nothing matches.

```ts
} else {
  // Strategy 1: prefer the CWD whose encoded form matches the JSONL project directory
  // name. The JSONL directory is named after the encoded path Claude was originally
  // opened in, so a CWD matching that encoding is the true project root — regardless
  // of whether it's the most frequent (it usually isn't when an agent cd's into a
  // subdirectory, see scenario A).
  const encodeAsProjectName = (cwd: string): string => cwd.replace(/[/.]/g, '-');
  const matchByEncoding = Array.from(cwdCounts.keys()).find(
    (cwd) => encodeAsProjectName(cwd) === projectName
  );
  if (matchByEncoding) {
    extractedPath = matchByEncoding;
    log.debug('Resolved project directory by project-name encoding match', {
      projectName,
      extractedPath,
      count: cwdCounts.get(matchByEncoding),
    });
  } else {
    // Strategy 2 (fallback): existing most-frequent CWD logic, with prefix tie-break.
    // Reached when no CWD matches the project-name encoding (e.g., the project was
    // moved on disk after Claude first ran in it).
    const sortedByCount = Array.from(cwdCounts.entries()).sort((a, b) => b[1] - a[1]);
    const topCwd = sortedByCount[0];

    if (sortedByCount.length > 1 && topCwd[1] === sortedByCount[1][1]) {
      // ...EXISTING tie-break code unchanged...
    } else {
      extractedPath = topCwd[0];
      // ...EXISTING log unchanged...
    }
  }
}
```

DO NOT touch:

- Single-CWD branch
- Tie-break (common-prefix of tied CWDs)
- Catch / no-CWD fallback
- `displayName` cache (display name is keyed off `extractProjectDirectory`'s output; fixing the path will fix the display name automatically)

DO NOT add other "improvements" while in this file. Smallest possible diff.

### Phase 3 — Verify (GREEN + regression suite)

```bash
# 1. New tests pass
npx vitest run server/__tests__/regressions/discovery-worktree-cwd-pollution.test.ts

# 2. Full discovery / projects test surface still passes
npx vitest run server/__tests__/regressions/
npx vitest run server/__tests__/projects/

# 3. Quality gates
npm run check
```

All must pass before declaring done.

### Phase 4 — Commit

ONE commit. Message:

```
fix(projects): resolve project root by matching CWD encoding to JSONL dir name

extractProjectDirectory ping-ponged between "most-recent CWD" (regressed when
agents cd'd into subdirs), "shortest common ancestor" (regressed worktree
projects into the main repo), and "most-frequent CWD" (regressed cd-into-subdir
again — bug observed today on mule-run-mmessage-muleteam-testing where
src/muleteam had 256 cwd hits vs 235 at the root).

The JSONL directory name IS the encoding of the path Claude was originally
opened in (/ and . → -). Prefer the CWD whose encoded form matches that name.
Both scenarios resolve correctly with no heuristic flip:
- agent cd into subdir → root path encodes to dir name → wins over subdir
- worktree session → worktree path encodes to dir name → wins over occasional
  sub-agent CWDs in the main repo

Fall back to the existing most-frequent + prefix-tie-break logic only when no
CWD matches (project moved on disk after first use).

Regression tests added for both scenarios.
```

## Out of scope

- Display name caching / package.json subdir scanning (`generateDisplayName`) — already correctly keyed off the resolved path; fixing the path is enough.
- Migrating the encoding rule into a shared util — the rule appears in two places (this fix + `useMenuOperations.ts`) but extracting a util is a separate refactor and not required for this bug fix.
- Fixing existing broken project-config.json entries for other users — handled separately (data fix, not code).

## Anti-checklist

If you find yourself about to do any of these, STOP:

- "While I'm here, let me also clean up …" — no.
- "Let me also extract the encoding rule into a shared util" — no, out of scope.
- "Let me also add originalPath fallback in management.ts" — no, the bug is in discovery.
- "The tests look ugly, let me refactor them" — no, match the file's existing style.
- "Let me also delete the now-unused common-ancestor branch in the catch path" — no.
- Skipping Phase 1 (RED) and going straight to the fix — no. Reproduce first or the next regression is on you.
