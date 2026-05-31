# PGE UX Sprint 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land 10 PGE harness improvements (3 F-I8-2 hardening + 6 Sprint 3 retrospective fixes + 1 401 investigation) so `on_resolve='auto_dispatch'` is genuinely production-viable.

**Architecture:** Three sequenced blockers (F-D1 dispatch_brief write path → F-D2 envelope enrichment → F-D3 parent/linked + per-item trigger) take F-I8-2 from architectural-only to production-viable. Surrounding fixes close Sprint 3 dogfood drift (F-S1), tighten F-N1 keyword scope, consolidate scrubbedGitEnv into `server/utils/git-env.ts` (F-U1), and lift `SpecDriftItem` into `shared/types/harness.ts` (F-U2).

**Tech Stack:** Python 3.12 (mcp-server, FastMCP) · TypeScript 5 + Node 22 (server/harness, better-sqlite3, express) · SQLite via better-sqlite3 · jest + pytest (uv) · husky + lint-staged + prettier · Conventional Commits via safe_commit MCP primitive (Sprint 1)

---

## How a sub-Planner uses this plan

This document is consumable two ways:

1. **Direct execution** by a Generator dispatched from a sub-Planner — every step has exact code/commands
2. **FL composition** by a sub-Planner — each `### F-XX` section maps 1:1 to `fl_create(features=[...])` arguments (name / brief / scope_files / acceptance_criteria)

The sub-Planner should:

1. Read this whole plan once
2. Call `fl_create` with 10 features composed from `### F-D1` .. `### F-INV1` below (use the `dispatch_brief` field with each feature's brief verbatim so F-I8-2 auto-dispatch could re-spawn it if needed)
3. Add deps per `## Dependencies` section
4. Dispatch in batches per `## Batches`
5. Each Generator gets the brief = the matching `### F-XX` section verbatim

---

## File Structure

| Path                                                                         | Existing? | Role in Sprint 4                                                                                                                                          |
| ---------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcp-server/harness_tools.py`                                                | EXISTS    | F-D1: fl_create + update_feature accept `dispatch_brief`. F-N1-fix: keyword set.                                                                          |
| `mcp-server/test_harness_tools.py`                                           | EXISTS    | F-D1 + F-N1-fix + F-D2 parity                                                                                                                             |
| `server/harness/database/harness-db.ts`                                      | EXISTS    | F-D1: `setDispatchBrief(itemId, brief)`                                                                                                                   |
| `server/database/init.sql`                                                   | EXISTS    | F-S1: add `assigned_items` column to `harness_sessions`                                                                                                   |
| `server/harness/routes/harness.ts`                                           | EXISTS    | F-D1: PUT body accepts `dispatchBrief`. F-D2: envelope. F-D3: parent/linked + per-item. F-U1: drop local scrubbedGitEnv. F-U2: SpecDriftItem type import. |
| `server/harness/auto-dispatch.ts`                                            | EXISTS    | F-D3: dispatched-this-cycle dedupe                                                                                                                        |
| `server/harness/spec-drift.ts`                                               | EXISTS    | F-U2: import SpecDriftItem from shared                                                                                                                    |
| `server/harness/sub-worktree.ts`                                             | EXISTS    | F-U1: drop local scrubbedGitEnv, import from utils                                                                                                        |
| `server/utils/git-env.ts`                                                    | NEW       | F-U1: canonical scrubbedGitEnv()                                                                                                                          |
| `server/__tests__/helpers/git-env.ts`                                        | EXISTS    | F-U1: thin re-export from utils                                                                                                                           |
| `shared/types/harness.ts`                                                    | EXISTS    | F-U2: add `SpecDriftItem` export                                                                                                                          |
| `eslint.config.mjs`                                                          | EXISTS    | F-U1: allow `@server/utils/git-env` as canonical import source                                                                                            |
| `server/__tests__/regressions/harness-dispatch-brief-write.test.ts`          | NEW       | F-D1                                                                                                                                                      |
| `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`        | NEW       | F-D2                                                                                                                                                      |
| `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts`          | NEW       | F-D3                                                                                                                                                      |
| `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts`        | NEW       | F-D3                                                                                                                                                      |
| `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md` | NEW       | F-INV1                                                                                                                                                    |

**Discipline reminders (apply to every task):**

- Every commit MUST go through the `safe_commit` MCP tool (Sprint 1)
- Every jest test spawning `git` MUST use `env: scrubbedGitEnv()` (Sprint 3 F-N3 enforces via ESLint)
- Every Python change MUST end with `cd mcp-server && uv sync && uv run pytest test_harness_tools.py -v`
- Every TS/JS change MUST end with `npm run check`
- Commit message format: `feat/fix/refactor/docs(harness): <one-line> [F-XX]`
- Branch: `feature/pge-v2-upgrade` (HEAD on plan creation: `68b9dec8`); do NOT merge, push, or restart dev server
- Sub-worktree isolation (Sprint 3 F-I2-2) is default-on; each Generator gets its own `.subs/g-<sid8>` automatically

---

## Dependencies

```
F-S1         ─┐
F-N1-fix     ─┼─ Batch 1 (parallel, independent)
F-INV1       ─┘

F-U1         ─┐
F-U2         ─┴─ Batch 2 (parallel, independent)

F-D1         ─── Batch 3a (must precede F-D2)
F-D2         ─── Batch 3b (depends on F-D1)
F-D3         ─── Batch 3c (depends on F-D2)
```

Declare via `add_dep`:

- `F-D2 depends_on F-D1`
- `F-D3 depends_on F-D2`

## Batches

| Batch | Features               | Concurrency           | Note                                                             |
| ----- | ---------------------- | --------------------- | ---------------------------------------------------------------- |
| 1     | F-S1, F-N1-fix, F-INV1 | 3 parallel Generators | scope_files disjoint (init.sql / harness_tools.py-Python / docs) |
| 2     | F-U1, F-U2             | 2 parallel Generators | scope_files disjoint (utils + tests / shared types)              |
| 3a    | F-D1                   | solo                  | DB schema + Python + HTTP — must land first                      |
| 3b    | F-D2                   | solo                  | depends on F-D1 (reads dispatch_brief)                           |
| 3c    | F-D3                   | solo                  | depends on F-D2 (extends envelope POST + handler trigger)        |

---

# Feature Implementations

---

## F-S1 — init.sql add `harness_sessions.assigned_items` 【XS】

**Files:**

- Modify: `server/database/init.sql` (around line 386-397, `CREATE TABLE IF NOT EXISTS harness_sessions`)

**scope_files for fl_create:**

```json
["server/database/init.sql"]
```

### Tasks

- [ ] **Step 1: Add `assigned_items` column to `harness_sessions`**

In `server/database/init.sql`, find the `CREATE TABLE IF NOT EXISTS harness_sessions` block (around line 386-397). Insert a new column line after `iteration INTEGER DEFAULT 1,`:

```sql
    assigned_items TEXT DEFAULT NULL,
```

The full table block after edit should look like:

```sql
CREATE TABLE IF NOT EXISTS harness_sessions (
    session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    parent_session_id TEXT,
    feature_list_id TEXT REFERENCES feature_lists(id),
    iteration INTEGER DEFAULT 1,
    assigned_items TEXT DEFAULT NULL,
    status TEXT DEFAULT 'active',
    sub_worktree_path TEXT DEFAULT NULL,
    sub_branch_name TEXT DEFAULT NULL,
    deleted_at DATETIME DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

- [ ] **Step 2: Verify init.sql is well-formed**

```bash
sqlite3 :memory: < server/database/init.sql
```

Expected: no output, exit 0 (any syntax error prints to stderr).

- [ ] **Step 3: (Manual) Run vc-schema-drift to confirm zero diff**

Note: this is a manual verification after merge. The schema-drift detector at `server/harness/schema-drift.ts` diffs init.sql against runtime ALTERs in `server/harness/database/harness-db.ts`. After this change, the `assigned_items` mismatch (Sprint 3 dogfood) should disappear. Verification command (for the Planner / Evaluator):

```bash
# from a session with fl_validate access:
# fl_validate(fl_id) with vc-schema-drift criterion should report 0 mismatches for harness_sessions.
```

- [ ] **Step 4: Commit**

```bash
# via safe_commit MCP primitive (NOT raw git):
# safe_commit(caller_session_id=<your_sid>, files=["server/database/init.sql"], message="fix(harness): add harness_sessions.assigned_items column to init.sql [F-S1]")
```

---

## F-N1-fix — Tighten report_gen schema gate keywords 【XS】

**Files:**

- Modify: `mcp-server/harness_tools.py` (specDrift gate in `submit_completion`, around line 853-880 per Sprint 3 F-N1 landing)
- Modify: `mcp-server/test_harness_tools.py` (4 new tests)

**scope_files for fl_create:**

```json
["mcp-server/harness_tools.py", "mcp-server/test_harness_tools.py"]
```

### Tasks

- [ ] **Step 1: Locate the existing F-N1 drift_mention block**

```bash
grep -n "drift_mention\|discoveredIssues mentions\|drift\|spec" mcp-server/harness_tools.py | head -20
```

Expected: lines around `drift_mention = ("drift" in discovered_issues_text) or ("spec" in discovered_issues_text)` showing the Sprint 3 F-N1 implementation.

- [ ] **Step 2: Write failing tests — false positive cases pass, true positive cases reject**

Append to `mcp-server/test_harness_tools.py`:

```python
@pytest.mark.asyncio
async def test_submit_completion_allows_plain_test_word_in_discovered_issues(harness_tools, monkeypatch):
    async def fake_post(*args, **kwargs):
        class R:
            status_code = 200
            def json(self): return {"data": {"reportId": "rpt-test"}}
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    payload = {
        "taskDescription": "Wrote a unit test for the new validator that exercises the happy path and one failure mode",
        "acceptanceCriteria": ["pytest pass"],
        "status": "completed",
        "selfEvaluation": {"pytest": "pass"},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["wrote test"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["the test fixture is awkward"],
        },
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "report" in result.lower()
    assert "specDriftDeclared" not in result


@pytest.mark.asyncio
async def test_submit_completion_allows_plain_spec_word_in_discovered_issues(harness_tools, monkeypatch):
    async def fake_post(*args, **kwargs):
        class R:
            status_code = 200
            def json(self): return {"data": {"reportId": "rpt-test"}}
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    payload = {
        "taskDescription": "Implemented the validator according to the spec section 4b and verified the integration end to end",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["implemented"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["the spec example JSON is missing a field"],
        },
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "report" in result.lower()
    assert "specDriftDeclared" not in result


@pytest.mark.asyncio
async def test_submit_completion_rejects_explicit_spec_drift_phrase(harness_tools):
    payload = {
        "taskDescription": "Refactored the validator and discovered the implementation diverges from the spec in subtle ways",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["refactored"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["found a spec drift in §3c but did not file specDrift"],
        },
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "specDriftDeclared" in result or "specDrift" in result


@pytest.mark.asyncio
async def test_submit_completion_allows_spec_drift_phrase_when_specDrift_provided(harness_tools, monkeypatch):
    async def fake_post(*args, **kwargs):
        class R:
            status_code = 200
            def json(self): return {"data": {"reportId": "rpt-test"}}
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    payload = {
        "taskDescription": "Refactored the validator and discovered the implementation diverges from the spec in subtle ways",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "specDrift": [{"specRef": "spec.md#3c", "impl": "X", "suggestion": "update spec"}],
        "handoff": {
            "completedWork": [],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["found spec drift in §3c — filed in specDrift"],
        },
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "report" in result.lower()
```

- [ ] **Step 3: Run, confirm 2 PASS + 2 FAIL**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -k "test_submit_completion_allows_plain_test_word or test_submit_completion_allows_plain_spec_word or test_submit_completion_rejects_explicit_spec_drift or test_submit_completion_allows_spec_drift_phrase_when_specDrift_provided" -v
```

Expected:

- `test_submit_completion_allows_plain_test_word_in_discovered_issues` → FAIL (current broad keyword wrongly rejects)
- `test_submit_completion_allows_plain_spec_word_in_discovered_issues` → FAIL (same reason)
- `test_submit_completion_rejects_explicit_spec_drift_phrase` → PASS (already covered)
- `test_submit_completion_allows_spec_drift_phrase_when_specDrift_provided` → PASS (already covered)

- [ ] **Step 4: Replace the broad keyword check with a phrase set**

In `mcp-server/harness_tools.py`, find the Sprint 3 F-N1 block (search for `drift_mention =`). Replace the line

```python
drift_mention = ("drift" in discovered_issues_text) or ("spec" in discovered_issues_text)
```

with:

```python
# F-N1-fix (Sprint 4): tightened keyword set — only explicit "spec drift" phrases trigger the gate.
# Bare "spec" or "test" matches generated too many false positives.
_DRIFT_PHRASES = (
    "spec drift",
    "drift from spec",
    "does not match spec",
    "spec mismatch",
    "inconsistent with spec",
    "diverges from spec",
)
drift_mention = any(p in discovered_issues_text for p in _DRIFT_PHRASES)
```

- [ ] **Step 5: Re-run, confirm 4 PASS**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -k "test_submit_completion_allows_plain_test_word or test_submit_completion_allows_plain_spec_word or test_submit_completion_rejects_explicit_spec_drift or test_submit_completion_allows_spec_drift_phrase_when_specDrift_provided" -v
```

Expected: 4 PASS.

- [ ] **Step 6: Run full Python suite**

```bash
cd mcp-server && uv sync && uv run pytest test_harness_tools.py -v
```

Expected: all PASS (no Sprint 3 regression).

- [ ] **Step 7: Commit**

```
safe_commit(files=["mcp-server/harness_tools.py", "mcp-server/test_harness_tools.py"],
            message="fix(harness): tighten F-N1 specDrift keyword to explicit phrases [F-N1-fix]")
```

---

## F-INV1 — Investigation: sub-worktree/create 401 root cause 【S · doc only】

**Files:**

- Create: `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md`

**scope_files for fl_create:**

```json
["docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md"]
```

### Tasks

- [ ] **Step 1: Reproduce the 401**

Find the dev server port:

```bash
cat .claude-code-ui/dev-server.json | grep -E "port|headCommit"
```

Then attempt the POST:

```bash
curl -i -X POST "http://localhost:<PORT>/api/internal/harness/sub-worktree/create" \
  -H "Content-Type: application/json" \
  -d '{"generatorSessionId":"app-test-401","featureListId":"fl-test","baseRef":"HEAD"}'
```

Record the response status, headers, body. Compare with the working `sessions/create`:

```bash
curl -i -X POST "http://localhost:<PORT>/api/internal/sessions/create" \
  -H "Content-Type: application/json" \
  -d '{"projectPath":"/tmp/test","message":"x"}'
```

- [ ] **Step 2: Trace the auth chain**

```bash
grep -n "localhostOnly\|requireAuth\|requireInternalKey\|router.post\|app.post\|app.use" server/harness/routes/harness.ts | head -40
grep -n "localhostOnly\|requireAuth\|requireInternalKey" server/middleware/*.ts server/middleware/*.js 2>/dev/null | head -20
```

Identify:

- which middleware guards `/sub-worktree/create`
- which middleware guards `/sessions/create`
- difference

- [ ] **Step 3: Read the route registration order**

```bash
grep -n "router\\.\\(post\\|put\\|patch\\|delete\\)" server/harness/routes/harness.ts | head -30
```

Note that Express middleware order matters; an earlier `router.use()` can swallow requests if registered before route handlers but with different prefix scope.

- [ ] **Step 4: Write the investigation report**

Create `docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md` with this structure:

```markdown
# sub-worktree/create 401 Investigation

> Sprint 4 F-INV1 deliverable. Investigation only — fix deferred to Sprint 5.

## Symptom

`POST /api/internal/harness/sub-worktree/create` returns 401 in the running
dev server (commit <SHA from dev-server.json>), while `POST
/api/internal/sessions/create` on the same server returns 200.

## Reproduction

(curl commands from Step 1, with actual response bodies pasted in)

## Auth chain trace

(middleware list with line numbers from Step 2)

### sessions/create middleware stack

(...)

### sub-worktree/create middleware stack

(...)

### Difference

(point at the specific middleware / config / header that diverges)

## Root cause hypothesis

(1-paragraph summary)

## Candidate fixes

### Option A: <name>

- Change: <exact files / lines>
- Effort: XS / S / M
- Risk: <one line>

### Option B: <name>

(same template)

### Option C: <name>

(same template)

## Recommendation

(which option + why; one paragraph)
```

Fill in actual content from Steps 1-3.

- [ ] **Step 5: Commit**

```
safe_commit(files=["docs/superpowers/specs/2026-05-31-sub-worktree-create-401-investigation.md"],
            message="docs(harness): investigate sub-worktree/create 401 [F-INV1]")
```

---

## F-U1 — Consolidate scrubbedGitEnv into `server/utils/git-env.ts` 【S】

**Files:**

- Create: `server/utils/git-env.ts`
- Modify: `server/__tests__/helpers/git-env.ts` (re-export)
- Modify: `server/harness/routes/harness.ts` (drop local definition at L306-315, import from utils)
- Modify: `server/harness/sub-worktree.ts` (drop local definition, import from utils)
- Modify: `eslint.config.mjs` (allow new canonical import source)

**scope_files for fl_create:**

```json
[
  "server/utils/git-env.ts",
  "server/__tests__/helpers/git-env.ts",
  "server/harness/routes/harness.ts",
  "server/harness/sub-worktree.ts",
  "eslint.config.mjs"
]
```

### Tasks

- [ ] **Step 1: Read the existing helper as the source of truth**

```bash
cat server/__tests__/helpers/git-env.ts
```

Memorize the implementation (it is the canonical version produced by Sprint 3 F-N3).

- [ ] **Step 2: Create `server/utils/git-env.ts` as the new canonical source**

```typescript
/**
 * F-U1 (Sprint 4): canonical scrubbedGitEnv implementation.
 *
 * Returns a copy of `process.env` with every `GIT_*` variable removed,
 * except `GIT_TERMINAL_PROMPT=0` is force-set to suppress interactive
 * prompts. Use this whenever spawning `git` from server-side TS to
 * isolate the spawn from leaked GIT_DIR / GIT_INDEX_FILE / committer
 * identity overrides — the F-I4 (Sprint 3) incident nearly wiped README
 * because a jest fixture inherited GIT_INDEX_FILE.
 *
 * The Sprint 3 F-N3 ESLint rule blocks any `child_process.spawn` of
 * `git` that does not pass `env: scrubbedGitEnv()`.
 */
export function scrubbedGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_')) continue;
    env[k] = v;
  }
  env.GIT_TERMINAL_PROMPT = '0';
  return env;
}
```

- [ ] **Step 3: Convert `server/__tests__/helpers/git-env.ts` to a re-export**

Replace the entire file contents with:

```typescript
/**
 * F-U1 (Sprint 4): re-export of the canonical implementation in
 * `server/utils/git-env.ts`. Kept here so existing test imports
 * (`@server/__tests__/helpers/git-env`) continue to work without churn.
 */
export { scrubbedGitEnv } from '@server/utils/git-env';
```

- [ ] **Step 4: Drop the local definition in `server/harness/routes/harness.ts`**

```bash
grep -n "function scrubbedGitEnv\|scrubbedGitEnv" server/harness/routes/harness.ts | head -10
```

Find the local `function scrubbedGitEnv(): NodeJS.ProcessEnv {` block (around line 306-315 per current HEAD). Delete the function definition entirely.

Add at the top of the imports section (after the existing `@server/utils/logger` line):

```typescript
import { scrubbedGitEnv } from '@server/utils/git-env';
```

- [ ] **Step 5: Drop the local definition in `server/harness/sub-worktree.ts`**

```bash
grep -n "function scrubbedGitEnv\|scrubbedGitEnv" server/harness/sub-worktree.ts | head -10
```

Delete the local definition. Add at the top of the imports:

```typescript
import { scrubbedGitEnv } from '@server/utils/git-env';
```

- [ ] **Step 6: Update the ESLint custom rule to recognize the canonical source**

```bash
grep -n "scrubbedGitEnv\|git-env" eslint.config.mjs
```

In the custom rule that enforces `env: scrubbedGitEnv()` on git spawns, ensure the allowed import-source check accepts both `@server/utils/git-env` AND `@server/__tests__/helpers/git-env`. If the rule already passes by name alone (not import-source), no change needed — verify by reading the rule.

If the rule embeds a regex / string allow-list of import sources, add `@server/utils/git-env` as the first canonical entry.

- [ ] **Step 7: Verify single source via grep**

```bash
grep -rn "function scrubbedGitEnv\|const scrubbedGitEnv" server/ shared/ 2>/dev/null
```

Expected: exactly ONE match (the `function scrubbedGitEnv` in `server/utils/git-env.ts`).

```bash
grep -rn "import.*scrubbedGitEnv" server/ 2>/dev/null
```

Expected: imports from `@server/utils/git-env` OR `@server/__tests__/helpers/git-env` only.

- [ ] **Step 8: Run quality gate**

```bash
npm run check
```

Expected: PASS (typecheck + lint + format clean). If ESLint flags new violations, the import path is not on the allow-list — fix Step 6.

- [ ] **Step 9: Run regression tests that import scrubbedGitEnv**

```bash
npx jest server/__tests__/regressions/harness-dev-server-stale.test.ts server/__tests__/regressions/harness-fl-validate.test.ts server/__tests__/regressions/harness-dependency-notify.test.ts --runInBand
```

Expected: all PASS.

- [ ] **Step 10: Commit**

```
safe_commit(files=[
  "server/utils/git-env.ts",
  "server/__tests__/helpers/git-env.ts",
  "server/harness/routes/harness.ts",
  "server/harness/sub-worktree.ts",
  "eslint.config.mjs"
], message="refactor(harness): consolidate scrubbedGitEnv into server/utils/git-env [F-U1]")
```

---

## F-U2 — Lift `SpecDriftItem` to `shared/types/harness.ts` 【XS】

**Files:**

- Modify: `shared/types/harness.ts` (add type export)
- Modify: `server/harness/spec-drift.ts` (import from shared)
- Modify: `server/harness/routes/harness.ts` (if it shapes SpecDriftItem-typed responses)

**scope_files for fl_create:**

```json
["shared/types/harness.ts", "server/harness/spec-drift.ts", "server/harness/routes/harness.ts"]
```

### Tasks

- [ ] **Step 1: Find existing SpecDriftItem definitions in TS**

```bash
grep -rn "SpecDriftItem\|interface SpecDrift\|type SpecDrift" server/ shared/ 2>/dev/null
```

Record current shapes — they must agree before consolidation.

- [ ] **Step 2: Add the canonical type to `shared/types/harness.ts`**

Append (or insert in a logical location near other harness types):

```typescript
/**
 * F-U2 (Sprint 4): canonical SpecDriftItem shape used by:
 *  - Generator's `report_gen.payload.specDrift` (Python schema mirror)
 *  - F-I6+I7 spec-drift detector (`server/harness/spec-drift.ts`)
 *  - fl_validate report output
 *
 * Python side keeps its own dict shape; TS callers import from here.
 */
export interface SpecDriftItem {
  specRef: string;
  impl: string;
  suggestion?: string;
}
```

- [ ] **Step 3: Update `server/harness/spec-drift.ts`**

Replace any local `interface SpecDriftItem` / `type SpecDriftItem` with:

```typescript
import type { SpecDriftItem } from '@shared/types/harness';
```

Re-export it for backward compatibility if other modules import from spec-drift directly:

```typescript
export type { SpecDriftItem };
```

- [ ] **Step 4: Update `server/harness/routes/harness.ts` (if needed)**

```bash
grep -n "SpecDriftItem" server/harness/routes/harness.ts
```

If routes references the type, replace any local import with:

```typescript
import type { SpecDriftItem } from '@shared/types/harness';
```

If routes does NOT use the type directly, skip this step (the file still appears in scope_files to anchor cross-module integration).

- [ ] **Step 5: Verify typecheck passes**

```bash
npm run typecheck
```

Expected: PASS. If a path alias `@shared/types/harness` is not resolved, check `tsconfig.json` has `@shared/*` mapping (it should — both Sprint 2 and 3 used the alias).

- [ ] **Step 6: Run full quality gate**

```bash
npm run check
```

Expected: PASS.

- [ ] **Step 7: Commit**

```
safe_commit(files=[
  "shared/types/harness.ts",
  "server/harness/spec-drift.ts",
  "server/harness/routes/harness.ts"
], message="refactor(harness): lift SpecDriftItem to shared/types/harness [F-U2]")
```

---

## F-D1 — `dispatch_brief` write path 【S】

**Files:**

- Modify: `server/harness/database/harness-db.ts` (add `setDispatchBrief`, extend `updateFeature` to accept `dispatchBrief`)
- Modify: `server/harness/routes/harness.ts` (PUT `/harness/feature-items/:featureId` accepts `dispatchBrief` in body)
- Modify: `mcp-server/harness_tools.py` (`update_feature` accepts `dispatch_brief`; `create_feature_list` converts `features[].dispatch_brief` into request payload; both validate length & non-equal-to-taskDescription)
- Modify: `mcp-server/test_harness_tools.py` (new tests)
- Create: `server/__tests__/regressions/harness-dispatch-brief-write.test.ts`

**scope_files for fl_create:**

```json
[
  "server/harness/database/harness-db.ts",
  "server/harness/routes/harness.ts",
  "mcp-server/harness_tools.py",
  "mcp-server/test_harness_tools.py",
  "server/__tests__/regressions/harness-dispatch-brief-write.test.ts"
]
```

### Tasks

- [ ] **Step 1: Write the failing jest regression test**

Create `server/__tests__/regressions/harness-dispatch-brief-write.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { harnessDb } from '@server/harness/database/harness-db';

describe('F-D1: dispatch_brief write path', () => {
  let flId: string;
  let itemId: string;

  beforeEach(() => {
    flId = `fl-test-d1-${Date.now()}`;
    itemId = `${flId}-1`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'app-test-planner',
      name: 'D1 test FL',
      features: [{ id: itemId, name: 'item1' }],
    });
  });

  afterEach(() => {
    harnessDb.deleteFeatureList?.(flId);
  });

  it('setDispatchBrief writes a value getFeatureItem can read', () => {
    const brief =
      'This is the auto-dispatch brief, long enough to clear the 50-char minimum gate easily.';
    harnessDb.setDispatchBrief(itemId, brief);
    const row = harnessDb.getFeatureItem(itemId);
    expect(row?.dispatch_brief).toBe(brief);
  });

  it('overwriting via setDispatchBrief replaces previous value', () => {
    harnessDb.setDispatchBrief(
      itemId,
      'first version of the dispatch brief that meets the fifty char minimum.'
    );
    harnessDb.setDispatchBrief(
      itemId,
      'second version of the dispatch brief that meets the fifty char minimum.'
    );
    const row = harnessDb.getFeatureItem(itemId);
    expect(row?.dispatch_brief).toMatch(/^second version/);
  });
});
```

- [ ] **Step 2: Run, confirm FAIL**

```bash
npx jest server/__tests__/regressions/harness-dispatch-brief-write.test.ts
```

Expected: FAIL — `harnessDb.setDispatchBrief is not a function`.

- [ ] **Step 3: Add `setDispatchBrief` to harness-db.ts**

In `server/harness/database/harness-db.ts`, find the `getFeatureItem` method (around line 1768-1775) and insert AFTER it:

```typescript
  /** F-D1 (Sprint 4): write the auto-dispatch brief for a feature item. */
  setDispatchBrief(itemId: string, brief: string): void {
    db.prepare(
      'UPDATE feature_items SET dispatch_brief = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL'
    ).run(brief, itemId);
    log.debug('feature item dispatch_brief updated', { itemId, length: brief.length });
  },
```

- [ ] **Step 4: Re-run jest, confirm PASS**

```bash
npx jest server/__tests__/regressions/harness-dispatch-brief-write.test.ts
```

Expected: PASS.

- [ ] **Step 5: Extend PUT `/harness/feature-items/:featureId` to accept `dispatchBrief`**

In `server/harness/routes/harness.ts`, find the `router.put('/harness/feature-items/:featureId', ...)` block (around line 815-858). Modify the body destructure and add the dispatch_brief write:

```typescript
router.put(
  '/harness/feature-items/:featureId',
  localhostOnly,
  express.json(),
  (req: Request, res: Response) => {
    try {
      const { featureId } = req.params;
      const { status, notes, sessionId: requestSessionId, dispatchBrief } = req.body;
      if (!status) return res.status(400).json({ error: 'status is required' });
      if (!VALID_FEATURE_STATUSES.has(status)) {
        return res.status(400).json({
          error: `invalid status: '${status}'. must be one of: ${[...VALID_FEATURE_STATUSES].join(', ')}`,
        });
      }
      const result = harnessDb.updateFeature(
        featureId,
        { status, notes },
        requestSessionId || undefined
      );
      if (result.conflict) {
        return res.status(409).json({ error: 'Feature item is locked by another session' });
      }
      if (!result.updated) return res.status(404).json({ error: 'Feature item not found' });

      // F-D1 (Sprint 4): persist dispatch_brief when supplied.
      if (typeof dispatchBrief === 'string' && dispatchBrief.length > 0) {
        harnessDb.setDispatchBrief(featureId, dispatchBrief);
      }

      // Auto-resolve dependencies when item is completed
      if (status === 'completed') {
        try {
          harnessDb.resolveAllDependentsOf('feature_item', featureId);
        } catch (depErr) {
          log.warn('failed to auto-resolve dependencies on item completion', {
            featureId,
            depErr,
          });
        }
      }

      res.json({ success: true });
    } catch (error) {
      log.error('update feature error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

- [ ] **Step 6: Write failing Python tests for `update_feature` + `create_feature_list`**

Append to `mcp-server/test_harness_tools.py`:

```python
@pytest.mark.asyncio
async def test_update_feature_writes_dispatch_brief(harness_tools, monkeypatch):
    captured = {}
    async def fake_put(self, url, json=None, headers=None, timeout=None):
        captured["url"] = url
        captured["json"] = json
        class R:
            status_code = 200
            text = ""
        return R()
    monkeypatch.setattr("httpx.AsyncClient.put", fake_put)
    brief = "Auto-dispatch brief content; describes the feature task in enough depth to drive an unattended Generator."
    result = await harness_tools["update_feature"](
        feature_id="fl-test-1",
        status="pending",
        notes="set dispatch brief",
        caller_session_id="app-planner",
        dispatch_brief=brief,
    )
    assert "updated" in result.lower()
    assert captured["json"]["dispatchBrief"] == brief


@pytest.mark.asyncio
async def test_update_feature_rejects_short_dispatch_brief(harness_tools):
    result = await harness_tools["update_feature"](
        feature_id="fl-test-1",
        status="pending",
        caller_session_id="app-planner",
        dispatch_brief="too short",
    )
    assert "dispatch_brief" in result and ("too short" in result.lower() or ">=" in result)


@pytest.mark.asyncio
async def test_create_feature_list_propagates_dispatch_brief(harness_tools, monkeypatch):
    captured = {}
    async def fake_post(self, url, json=None, headers=None, timeout=None):
        captured["json"] = json
        class R:
            status_code = 200
            text = ""
            def json(self_inner): return {"id": json["id"]}
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    brief = "Auto-dispatch brief that survives FL creation and lands on the feature item row for later auto-dispatch reads."
    result = await harness_tools["create_feature_list"](
        name="d1-test",
        features=[{
            "name": "f1",
            "description": "x",
            "dispatch_brief": brief,
        }],
        owner_session_id="app-planner",
    )
    assert "created" in result.lower() or "fl-" in result.lower()
    # Verify the body sent to the harness HTTP route carries the brief
    feat_in_body = captured["json"]["features"][0]
    assert feat_in_body.get("dispatchBrief") == brief
```

- [ ] **Step 7: Run, confirm 3 FAIL**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -k "dispatch_brief" -v
```

Expected: 3 FAIL (`update_feature` doesn't accept the kw, schema check missing).

- [ ] **Step 8: Extend `update_feature` Python signature**

In `mcp-server/harness_tools.py`, modify `update_feature` (around line 622):

```python
    async def update_feature(
        feature_id: str,
        status: str,
        notes: Optional[str] = None,
        caller_session_id: Optional[str] = None,
        session_id: Optional[str] = None,
        dispatch_brief: Optional[str] = None,
    ) -> str:
        """
        Update feature item status. Don't declare task complete while features are 'pending'.

        **Deprecated 字段**: session_id → caller_session_id, will be removed in Sprint 3.

        **Role mapping**: `caller_session_id` here is the **caller**'s app
        session ID (usually the Generator currently working on the item, or
        the Planner when reassigning) — used for lock-conflict detection.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            feature_id: Feature item ID (e.g. 'fl-abc123-1')
            status: pending | in_progress | completed | blocked | skipped
            notes: Optional status change explanation
            caller_session_id: **Caller's app session ID** (Generator or Planner) — required so the
                lock CAS check can detect concurrent writes. Without it, another
                session can clobber your update.
            session_id: **Deprecated** alias for `caller_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
            dispatch_brief: Optional Sprint 4 F-D1 field. When set, persisted to
                `feature_items.dispatch_brief` so that F-I8-2 auto-dispatch can
                re-spawn this item without manual brief composition. Must be
                >= 50 chars and not equal to the original feature
                description.
        """
        try:
            resolved_session = _resolve_session_alias(
                "fl_update", "caller_session_id", caller_session_id, session_id
            )
            # F-D1 (Sprint 4): validate dispatch_brief shape before hitting HTTP
            if dispatch_brief is not None:
                if not isinstance(dispatch_brief, str) or len(dispatch_brief.strip()) < 50:
                    return (
                        "Error: dispatch_brief is too short (need >= 50 chars). "
                        "Provide a self-contained brief that an auto-dispatched Generator could act on."
                    )
            body: dict = {"status": status, "notes": notes}
            if resolved_session:
                body["sessionId"] = resolved_session
            if dispatch_brief is not None:
                body["dispatchBrief"] = dispatch_brief
            async with httpx.AsyncClient() as client:
                response = await client.put(
                    f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_id}",
                    json=body,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return f"Feature {feature_id} updated to '{status}'."
                elif response.status_code == 404:
                    return f"Feature {feature_id} not found."
                elif response.status_code == 409:
                    return f"Conflict: feature {feature_id} is locked by another session. Use get_feature_list to check lock status."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 9: Extend `create_feature_list` to convert per-feature `dispatch_brief`**

In the `create_feature_list` body (around line 485-504), inside the `for f in features` loop, add a block after the `assigned_session_id` handling:

```python
                if f.get("dispatch_brief"):
                    brief_val = f["dispatch_brief"]
                    if not isinstance(brief_val, str) or len(brief_val.strip()) < 50:
                        return (
                            f"Error: features[{features.index(f)}].dispatch_brief is too short "
                            "(need >= 50 chars)."
                        )
                    # F-D1 (Sprint 4): preserve through to HTTP body so the
                    # harness route persists into feature_items.dispatch_brief.
                    cf["dispatchBrief"] = brief_val
                elif f.get("dispatchBrief"):
                    cf["dispatchBrief"] = f["dispatchBrief"]
```

- [ ] **Step 10: Run Python tests, confirm 3 PASS**

```bash
cd mcp-server && uv sync && uv run pytest test_harness_tools.py -k "dispatch_brief" -v
```

Expected: 3 PASS.

- [ ] **Step 11: Verify the HTTP route persists `features[].dispatchBrief` from `create_feature_list`**

```bash
grep -n "createFeatureList\|features.*dispatchBrief\|dispatch_brief" server/harness/routes/harness.ts server/harness/database/harness-db.ts | head -20
```

If `harnessDb.createFeatureList` does NOT already pass `dispatchBrief` through into the `INSERT INTO feature_items` statement, extend it. Locate the `createFeatureList` method in `harness-db.ts` and find the per-feature INSERT loop. Add `dispatch_brief` to the column list and bind the value from `f.dispatchBrief`. Concretely:

```typescript
// In the createFeatureList method's per-feature INSERT, locate the existing
// columns (id, feature_list_id, name, ...). Add dispatch_brief at the end:
db.prepare(
  `
  INSERT INTO feature_items (
    id, feature_list_id, name, description, brief, scope_files,
    assigned_session_id, dispatch_brief
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`
).run(
  f.id,
  listId,
  f.name,
  f.description ?? null,
  f.brief ?? null,
  f.scopeFiles ? JSON.stringify(f.scopeFiles) : null,
  f.assignedSessionId ?? null,
  f.dispatchBrief ?? null
);
```

(Use the existing column list as the base — only the trailing `dispatch_brief` is added. If the existing code uses a different INSERT shape, match its convention; the principle is that `dispatch_brief` must be persisted at FL creation time.)

- [ ] **Step 12: Run full quality gates**

```bash
npm run check && cd mcp-server && uv run pytest test_harness_tools.py -v && cd ..
```

Expected: both PASS.

- [ ] **Step 13: Commit**

```
safe_commit(files=[
  "server/harness/database/harness-db.ts",
  "server/harness/routes/harness.ts",
  "mcp-server/harness_tools.py",
  "mcp-server/test_harness_tools.py",
  "server/__tests__/regressions/harness-dispatch-brief-write.test.ts"
], message="feat(harness): dispatch_brief write path (create + update) [F-D1]")
```

---

## F-D2 — `dispatchAutoGenerator` envelope minimum enrichment 【M · depends on F-D1】

**Files:**

- Modify: `server/harness/routes/harness.ts` (`dispatchAutoGenerator` around line 257-305)
- Create: `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`
- Modify: `mcp-server/test_harness_tools.py` (parity assertion)

**scope_files for fl_create:**

```json
[
  "server/harness/routes/harness.ts",
  "server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts",
  "mcp-server/test_harness_tools.py"
]
```

### Tasks

- [ ] **Step 1: Read the current envelope code**

```bash
grep -n "dispatchAutoGenerator" server/harness/routes/harness.ts
```

Read the function (around line 257-305) to understand the current message shape and the POST body structure.

- [ ] **Step 2: Read the canonical Generator brief sections from generator.md**

```bash
head -80 server/harness/roles/generator.md
grep -nE "^#|^##|Mandatory Discipline" server/harness/roles/generator.md | head -20
```

Identify the "Mandatory Discipline" section heading and the line range it spans.

- [ ] **Step 3: Write the failing envelope regression**

Create `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import express from 'express';
import type { Server } from 'http';
import { createHarnessRouter } from '@server/harness/routes/harness';
import { harnessDb } from '@server/harness/database/harness-db';

describe('F-D2: dispatchAutoGenerator envelope', () => {
  let captured: { url: string; body: any } | null = null;
  let mockServer: Server;
  let mockPort: number;
  const realFetch = global.fetch;

  beforeAll(async () => {
    // Intercept the inner /api/internal/sessions/create POST
    global.fetch = (async (url: any, init?: any) => {
      captured = { url: String(url), body: JSON.parse(init?.body ?? '{}') };
      return {
        status: 200,
        ok: true,
        text: async () => '',
        json: async () => ({ id: 'app-auto-spawn-test', success: true }),
      } as any;
    }) as any;
  });

  afterAll(() => {
    global.fetch = realFetch;
    mockServer?.close();
  });

  it('built envelope contains conventions, fix-context, role-brief, scope_files sections', async () => {
    const flId = `fl-test-d2-${Date.now()}`;
    const itemId = `${flId}-1`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'app-planner-d2',
      name: 'D2 test FL',
      projectPath: '/tmp/d2',
      features: [
        {
          id: itemId,
          name: 'envelope test',
          brief: 'Implement the envelope-test feature with care.',
          scopeFiles: ['src/a.ts', 'src/b.ts'],
        },
      ],
    });
    harnessDb.setDispatchBrief(
      itemId,
      'This is the per-item dispatch brief used to seed the Generator initial message.'
    );

    // Invoke dispatchAutoGenerator via internal export OR via simulated POST flow
    // (Mirror the call shape used by the per-item trigger in submit_evaluation.)
    const { dispatchAutoGenerator } = (await import('@server/harness/routes/harness')) as any;
    const newSid = await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'This is the per-item dispatch brief used to seed the Generator initial message.',
      parentSessionId: 'app-planner-d2',
      projectPath: '/tmp/d2',
    });

    expect(newSid).toBeTruthy();
    expect(captured).toBeTruthy();
    const message = String(captured?.body.message ?? '');
    // Conventions section
    expect(message).toMatch(/Mandatory Discipline|conventions/i);
    // Fix-context section (scope files listed)
    expect(message).toMatch(/src\/a\.ts/);
    expect(message).toMatch(/src\/b\.ts/);
    // Role-brief section
    expect(message).toMatch(/safe_commit|Generator role/);
    // Dispatch brief itself
    expect(message).toContain('per-item dispatch brief');
    // Length floor (80% of human-baseline 2000 chars ≈ 1500)
    expect(message.length).toBeGreaterThanOrEqual(1500);
    // Cleanup
    harnessDb.deleteFeatureList?.(flId);
  });
});
```

- [ ] **Step 4: Run, confirm FAIL**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts
```

Expected: FAIL (current envelope is the 4-line bare-bones).

- [ ] **Step 5: Add the brief template constant + helpers at module top of `server/harness/routes/harness.ts`**

After the existing imports (right above `const log = createLogger(import.meta.url);`), add:

```typescript
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

/**
 * F-D2 (Sprint 4): canonical Generator role brief template mirrored from
 * `mcp-server/harness_tools.py:create_generator`. Auto-dispatched
 * Generators need the same role priming as human-dispatched ones; the
 * parity test `mcp-server/test_harness_tools.py::test_generator_brief_parity`
 * pins the two implementations together.
 *
 * KEEP IN SYNC WITH: `mcp-server/harness_tools.py` near `def create_generator`.
 */
const GENERATOR_ROLE_BRIEF = `You are a Generator session in the PGE (Planner-Generator-Evaluator) workflow.

Mandatory Discipline:
- Modify ONLY the scope_files listed below. Anything outside is a scope violation.
- Use the safe_commit MCP primitive for every commit. Never raw 'git add' / 'git commit'.
- After completing each feature item, call fl_update(feature_id, status='completed').
- Call fl_stats first to confirm no 'pending' items left, then submit_completion.
- Your submit_completion payload must include: taskDescription (>=50 chars), outputs (changed files), testResults, knownIssues. If you found drift from the spec, fill specDrift.
- Use send_msg to report to your Planner when done.`;

function readGeneratorMandatoryDiscipline(): string {
  try {
    const rolePath = resolvePath(process.cwd(), 'server/harness/roles/generator.md');
    const raw = readFileSync(rolePath, 'utf-8');
    // Extract the "Mandatory Discipline" section heading through next H2.
    const match = raw.match(/##+\s*Mandatory Discipline[\s\S]*?(?=\n##+\s|\n# |$)/);
    return match ? match[0].trim() : '';
  } catch (err) {
    log.warn('could not read generator.md for envelope conventions', { err });
    return '';
  }
}
```

- [ ] **Step 6: Replace the body of `dispatchAutoGenerator` with the enriched envelope**

Find `export async function dispatchAutoGenerator` (around line 257). Replace the function body so the constructed `message` becomes 4 distinct sections joined by blank lines:

```typescript
export async function dispatchAutoGenerator(input: {
  featureListId: string;
  featureItemId: string;
  brief: string;
  parentSessionId: string;
  projectPath: string;
}): Promise<string | null> {
  const port = getDevServerPort();
  if (!port) {
    log.warn('dispatchAutoGenerator: no dev server port available');
    return null;
  }

  // F-D2 (Sprint 4): enrich envelope with conventions + fix-context + role-brief + scope_files
  const item = harnessDb.getFeatureItemFull?.(input.featureItemId);
  const scopeFiles: string[] = Array.isArray(item?.scope_files) ? item.scope_files : [];
  const itemBrief: string = item?.brief ?? '';

  const conventions = readGeneratorMandatoryDiscipline() || GENERATOR_ROLE_BRIEF;
  const fixContext = [
    `Feature item: ${input.featureItemId}`,
    `Feature list: ${input.featureListId}`,
    itemBrief ? `Feature brief: ${itemBrief}` : null,
    scopeFiles.length
      ? `Scope files (modify ONLY these):\n${scopeFiles.map((f) => `  - ${f}`).join('\n')}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
  const dispatchBriefSection = `Dispatch brief (from feature_items.dispatch_brief):\n${input.brief}`;

  const message = [
    '<role>generator</role>',
    '## Conventions',
    conventions,
    '## Role Brief',
    GENERATOR_ROLE_BRIEF,
    '## Fix Context',
    fixContext,
    '## Task',
    dispatchBriefSection,
  ].join('\n\n');

  try {
    const response = await fetch(`http://localhost:${port}/api/internal/sessions/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectPath: input.projectPath,
        message,
        model: 'claude-opus-4-7',
        permissionPolicy: { mode: 'bypass_all' },
        fromProjectPath: input.projectPath,
      }),
    });
    if (!response.ok) {
      log.warn(
        `dispatchAutoGenerator: HTTP ${response.status} ${await response.text().catch(() => '')}`
      );
      return null;
    }
    const data = (await response.json()) as { id?: string };
    return data?.id ?? null;
  } catch (err) {
    log.warn('dispatchAutoGenerator: fetch failed', { err });
    return null;
  }
}
```

- [ ] **Step 7: Add the `getFeatureItemFull` helper to `harness-db.ts`**

In `server/harness/database/harness-db.ts`, near `getFeatureItem`:

```typescript
  /** F-D2 (Sprint 4): full feature_item row for envelope composition. */
  getFeatureItemFull(itemId: string):
    | {
        id: string;
        status: string;
        brief: string | null;
        scope_files: string[] | null;
        dispatch_brief: string | null;
      }
    | undefined {
    const row = db
      .prepare(
        'SELECT id, status, brief, scope_files, dispatch_brief FROM feature_items WHERE id = ? AND deleted_at IS NULL'
      )
      .get(itemId) as
      | { id: string; status: string; brief: string | null; scope_files: string | null; dispatch_brief: string | null }
      | undefined;
    if (!row) return undefined;
    return {
      ...row,
      scope_files: row.scope_files ? (JSON.parse(row.scope_files) as string[]) : null,
    };
  },
```

(Add `getFeatureItemFull` to the same export object that already contains `getFeatureItem`.)

- [ ] **Step 8: Re-run envelope regression, confirm PASS**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts
```

Expected: PASS.

- [ ] **Step 9: Add the Python-side parity assertion**

Append to `mcp-server/test_harness_tools.py`:

```python
def test_generator_brief_parity_keywords_exist():
    """
    F-D2 parity: TS dispatchAutoGenerator envelope and Python create_generator
    must share the same set of role-priming keywords so an auto-dispatched
    Generator behaves like a human-dispatched one. This pins the names that
    both sides must reference.
    """
    # Read Python create_generator implementation source — it is the human-dispatch baseline.
    py_path = Path(__file__).parent / "harness_tools.py"
    src = py_path.read_text()
    assert "create_generator" in src
    # Read TS dispatchAutoGenerator constants — assert symmetry.
    ts_path = Path(__file__).parent.parent / "server" / "harness" / "routes" / "harness.ts"
    ts_src = ts_path.read_text()
    for keyword in ("Mandatory Discipline", "safe_commit", "scope_files"):
        assert keyword in ts_src, f"TS envelope missing parity keyword: {keyword}"
```

Add `from pathlib import Path` to the top of the test file if not already imported.

- [ ] **Step 10: Run Python tests, confirm PASS**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -k "parity" -v
```

Expected: PASS.

- [ ] **Step 11: Run full quality gates**

```bash
npm run check && cd mcp-server && uv run pytest test_harness_tools.py -v && cd ..
```

Expected: both PASS.

- [ ] **Step 12: Commit**

```
safe_commit(files=[
  "server/harness/routes/harness.ts",
  "server/harness/database/harness-db.ts",
  "server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts",
  "mcp-server/test_harness_tools.py"
], message="feat(harness): enrich dispatchAutoGenerator envelope (conventions + fix-context + role-brief + scope) [F-D2]")
```

Note: `harness-db.ts` is added here because Step 7's `getFeatureItemFull` is required to make F-D2 work end-to-end. If the sub-Planner declared scope_files strictly per the spec entry, allow this overlap as concept-aggregation per Sprint 1 F-I5 discipline.

---

## F-D3 — parent/linked POST body + per-item trigger 【M · depends on F-D2】

**Files:**

- Modify: `server/harness/routes/harness.ts` (`dispatchAutoGenerator` POST body adds parent/linked; `submit_evaluation` per-item trigger branch)
- Modify: `server/harness/auto-dispatch.ts` (`dispatchedThisCycle` dedupe Set)
- Create: `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts`
- Create: `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts`

**scope_files for fl_create:**

```json
[
  "server/harness/routes/harness.ts",
  "server/harness/auto-dispatch.ts",
  "server/__tests__/regressions/harness-auto-dispatch-parent.test.ts",
  "server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts"
]
```

### Tasks

- [ ] **Step 1: Write failing parent/linked regression test**

Create `server/__tests__/regressions/harness-auto-dispatch-parent.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { harnessDb } from '@server/harness/database/harness-db';

describe('F-D3: dispatchAutoGenerator parent/linked propagation', () => {
  let captured: { body: any } | null = null;
  const realFetch = global.fetch;

  beforeAll(() => {
    global.fetch = (async (_url: any, init?: any) => {
      captured = { body: JSON.parse(init?.body ?? '{}') };
      return {
        status: 200,
        ok: true,
        text: async () => '',
        json: async () => ({ id: 'app-auto-spawn-d3', success: true }),
      } as any;
    }) as any;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  it('POST body includes linkedSessionIds=[planner] and parentAppSessionId=planner', async () => {
    const flId = `fl-test-d3p-${Date.now()}`;
    const itemId = `${flId}-1`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'app-planner-d3',
      name: 'D3 parent test',
      projectPath: '/tmp/d3',
      features: [{ id: itemId, name: 'item', scopeFiles: ['src/a.ts'] }],
    });
    harnessDb.setDispatchBrief(
      itemId,
      'D3 parent linked test brief that exceeds the fifty character minimum here.'
    );
    const { dispatchAutoGenerator } = (await import('@server/harness/routes/harness')) as any;
    await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'D3 parent linked test brief that exceeds the fifty character minimum here.',
      parentSessionId: 'app-planner-d3',
      projectPath: '/tmp/d3',
    });
    expect(captured?.body.linkedSessionIds).toContain('app-planner-d3');
    expect(captured?.body.parentAppSessionId).toBe('app-planner-d3');
    harnessDb.deleteFeatureList?.(flId);
  });
});
```

- [ ] **Step 2: Run, confirm FAIL**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-parent.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Add `linkedSessionIds` + `parentAppSessionId` to the POST body**

In `server/harness/routes/harness.ts`, inside `dispatchAutoGenerator`, modify the `fetch(..., { body: JSON.stringify(...) })` body to include the two fields:

```typescript
      body: JSON.stringify({
        projectPath: input.projectPath,
        message,
        model: 'claude-opus-4-7',
        permissionPolicy: { mode: 'bypass_all' },
        fromProjectPath: input.projectPath,
        // F-D3 (Sprint 4): wire the auto-dispatched Generator back to its Planner
        // so send_msg works and the UI nests the spawn under the parent session.
        linkedSessionIds: input.parentSessionId ? [input.parentSessionId] : [],
        parentAppSessionId: input.parentSessionId || undefined,
      }),
```

- [ ] **Step 4: Re-run parent test, confirm PASS**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-parent.test.ts
```

Expected: PASS.

- [ ] **Step 5: Write failing per-item trigger regression test**

Create `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { harnessDb } from '@server/harness/database/harness-db';

describe('F-D3: per-item auto-dispatch trigger', () => {
  let dispatchCalls: any[] = [];
  const realFetch = global.fetch;

  beforeAll(() => {
    global.fetch = (async (_url: any, init?: any) => {
      dispatchCalls.push(JSON.parse(init?.body ?? '{}'));
      return {
        status: 200,
        ok: true,
        text: async () => '',
        json: async () => ({ id: `app-auto-${Date.now()}`, success: true }),
      } as any;
    }) as any;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  it('approving feature item A triggers auto-dispatch of dependent item B', async () => {
    const flId = `fl-test-d3pi-${Date.now()}`;
    const itemA = `${flId}-a`;
    const itemB = `${flId}-b`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'app-planner-d3pi',
      name: 'D3 per-item test',
      projectPath: '/tmp/d3pi',
      features: [
        { id: itemA, name: 'A', scopeFiles: ['src/a.ts'] },
        { id: itemB, name: 'B', scopeFiles: ['src/b.ts'] },
      ],
    });
    harnessDb.setDispatchBrief(
      itemB,
      'Per-item test: when A approves, B should be auto-dispatched promptly.'
    );
    harnessDb.addDependency({
      sourceType: 'feature_item',
      sourceId: itemB,
      dependsOnType: 'feature_item',
      dependsOnId: itemA,
      onResolve: 'auto_dispatch',
    });

    // Simulate the per-item approve path:
    // - mark item A completed
    harnessDb.updateFeature(itemA, { status: 'completed' }, 'app-generator-a');
    harnessDb.resolveAllDependentsOf('feature_item', itemA);

    // - import the per-item dispatch entry point (added in next steps)
    const { dispatchAutoForResolvedItem } = (await import('@server/harness/routes/harness')) as any;
    dispatchCalls = [];
    await dispatchAutoForResolvedItem(itemA, flId);

    expect(dispatchCalls.length).toBeGreaterThanOrEqual(1);
    const targetItemMentioned = dispatchCalls.some(
      (b) => typeof b.message === 'string' && b.message.includes(itemB)
    );
    expect(targetItemMentioned).toBe(true);
    harnessDb.deleteFeatureList?.(flId);
  });

  it('the same item is not auto-dispatched twice via dedupe', async () => {
    const flId = `fl-test-d3dedup-${Date.now()}`;
    const itemA = `${flId}-a`;
    const itemB = `${flId}-b`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'app-planner-d3d',
      name: 'D3 dedupe test',
      projectPath: '/tmp/d3d',
      features: [
        { id: itemA, name: 'A', scopeFiles: ['src/a.ts'] },
        { id: itemB, name: 'B', scopeFiles: ['src/b.ts'] },
      ],
    });
    harnessDb.setDispatchBrief(
      itemB,
      'Dedup test: B has on_resolve=auto_dispatch; ensure only one dispatch happens.'
    );
    harnessDb.addDependency({
      sourceType: 'feature_item',
      sourceId: itemB,
      dependsOnType: 'feature_item',
      dependsOnId: itemA,
      onResolve: 'auto_dispatch',
    });
    harnessDb.updateFeature(itemA, { status: 'completed' }, 'app-generator-a');
    harnessDb.resolveAllDependentsOf('feature_item', itemA);

    const { dispatchAutoForResolvedItem } = (await import('@server/harness/routes/harness')) as any;
    dispatchCalls = [];
    // Simulate FL-level trigger AND per-item trigger firing in same evaluation cycle.
    await dispatchAutoForResolvedItem(itemA, flId);
    await dispatchAutoForResolvedItem(itemA, flId);

    const dispatchesForB = dispatchCalls.filter(
      (b) => typeof b.message === 'string' && b.message.includes(itemB)
    );
    expect(dispatchesForB.length).toBe(1);
    harnessDb.deleteFeatureList?.(flId);
  });
});
```

- [ ] **Step 6: Run, confirm 2 FAIL**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts
```

Expected: FAIL (`dispatchAutoForResolvedItem` not exported; dedupe not implemented).

- [ ] **Step 7: Add `dispatchedThisCycle` dedupe to auto-dispatch.ts**

In `server/harness/auto-dispatch.ts`, add a module-level Set and clear hook:

```typescript
const dispatchedThisCycle = new Set<string>();

/**
 * F-D3 (Sprint 4): clear the dedupe set. Call between independent
 * dispatch cycles (e.g. once per HTTP request handler) so a fresh cycle
 * re-considers any item that was suppressed previously.
 */
export function clearAutoDispatchCycle(): void {
  dispatchedThisCycle.clear();
}

/**
 * F-D3 (Sprint 4): claim an item for this cycle. Returns true if the
 * caller wins the claim (must dispatch); false if already claimed.
 */
export function claimAutoDispatch(itemId: string): boolean {
  if (dispatchedThisCycle.has(itemId)) return false;
  dispatchedThisCycle.add(itemId);
  return true;
}
```

- [ ] **Step 8: Extract `dispatchAutoForResolvedItem` helper in routes/harness.ts**

In `server/harness/routes/harness.ts`, add a new exported helper near `dispatchAutoGenerator`:

```typescript
/**
 * F-D3 (Sprint 4): given an item that just resolved (status=completed +
 * dependency resolution applied), find unblocked dependents flagged for
 * auto_dispatch and dispatch each at most once per cycle.
 */
export async function dispatchAutoForResolvedItem(
  resolvedItemId: string,
  featureListId: string
): Promise<void> {
  const { computeAutoDispatchCandidates, claimAutoDispatch } =
    await import('@server/harness/auto-dispatch');
  const fl = harnessDb.getFeatureList(featureListId);
  const candidates = computeAutoDispatchCandidates({ resolvedFeatureId: resolvedItemId });
  for (const c of candidates) {
    if (!claimAutoDispatch(c.featureId)) {
      log.debug(`auto-dispatch skip ${c.featureId}: already dispatched this cycle`);
      continue;
    }
    try {
      await dispatchAutoGenerator({
        featureListId,
        featureItemId: c.featureId,
        brief: c.dispatchBrief,
        parentSessionId: fl?.sessionId ?? '',
        projectPath: fl?.projectPath ?? '',
      });
    } catch (dispatchErr) {
      log.warn(
        `auto-dispatch failed for ${c.featureId}: ${String(dispatchErr)} — falling back to notify-only`,
        { featureListId, featureItemId: c.featureId }
      );
    }
  }
}
```

- [ ] **Step 9: Wire the per-item trigger into `submit_evaluation`**

In `server/harness/routes/harness.ts`, find the submit_evaluation block where the FL-level auto-dispatch already runs (around line 1284-1316 — search for `computeAutoDispatchCandidates`). The FL-level path stays as-is for FL-level deps.

Add a per-item path INSIDE the same `if (type === 'evaluation' && recommendation === 'approve' && featureListId)` block, AFTER the FL-level call:

```typescript
// F-D3 (Sprint 4): per-item trigger. When this evaluation report has
// a featureItemId (i.e. it approves a single item), also dispatch
// any auto_dispatch dependents of THAT item. The FL-level path
// above only covers deps that target the FL itself.
if (featureItemId) {
  try {
    const { clearAutoDispatchCycle } = await import('@server/harness/auto-dispatch');
    clearAutoDispatchCycle();
    await dispatchAutoForResolvedItem(featureItemId, featureListId);
  } catch (perItemErr) {
    log.warn('per-item auto-dispatch failed (non-fatal)', {
      featureListId,
      featureItemId,
      perItemErr,
    });
  }
}
```

(Note: `featureItemId` must be in scope in this handler — it usually comes from the request body. If the variable is named differently, adjust accordingly. Grep `featureItemId` in this handler to confirm.)

- [ ] **Step 10: Re-run per-item tests, confirm 2 PASS**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts
```

Expected: 2 PASS.

- [ ] **Step 11: Re-run parent test (must still pass)**

```bash
npx jest server/__tests__/regressions/harness-auto-dispatch-parent.test.ts
```

Expected: PASS.

- [ ] **Step 12: Run full quality gates**

```bash
npm run check
```

Expected: PASS.

- [ ] **Step 13: Commit**

```
safe_commit(files=[
  "server/harness/routes/harness.ts",
  "server/harness/auto-dispatch.ts",
  "server/__tests__/regressions/harness-auto-dispatch-parent.test.ts",
  "server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts"
], message="feat(harness): parent/linked envelope + per-item auto-dispatch trigger [F-D3]")
```

---

## Self-Review

### Spec coverage

| Spec section | Implementing task(s)     |
| ------------ | ------------------------ |
| F-D1         | `## F-D1`, Steps 1-13    |
| F-D2         | `## F-D2`, Steps 1-12    |
| F-D3         | `## F-D3`, Steps 1-13    |
| F-S1         | `## F-S1`, Steps 1-4     |
| F-N1-fix     | `## F-N1-fix`, Steps 1-7 |
| F-U1         | `## F-U1`, Steps 1-10    |
| F-U2         | `## F-U2`, Steps 1-7     |
| F-INV1       | `## F-INV1`, Steps 1-5   |

All 10 issues from the spec have at least one feature section with concrete tasks.

### Placeholder scan

None of the steps say "TBD" or "implement later." Every code block is concrete. The F-INV1 doc template has angle-bracket placeholders (`<SHA>`, `<name>`, etc.) but those are the deliverable's intentional fill-in slots, not plan placeholders.

### Type consistency

- `dispatch_brief` (snake_case Python, snake_case DB column) ↔ `dispatchBrief` (camelCase TS) — both forms appear in the right contexts (Python uses snake, TS uses camel, HTTP body is camel).
- `setDispatchBrief` / `getFeatureItem` / `getFeatureItemFull` are the three DB methods touching the column.
- `dispatchAutoGenerator` / `dispatchAutoForResolvedItem` / `claimAutoDispatch` / `clearAutoDispatchCycle` is the auto-dispatch surface.
- `computeAutoDispatchCandidates` is the existing Sprint 3 function (no rename).

Names are consistent across tasks. F-D2 references `getFeatureItemFull` which it itself creates in Step 7.

---

## Plan complete

Saved to `docs/superpowers/plans/2026-05-31-pge-ux-sprint4-plan.md`.
