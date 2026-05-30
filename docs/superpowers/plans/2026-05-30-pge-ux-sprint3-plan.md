# PGE UX Sprint 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land 8 PGE harness improvements (1 architectural refactor + 5 Sprint 2 retrospective fixes + 2 closing backlog items) so the next PGE run can dispatch 5+ Generators in parallel without shared-worktree hazards.

**Architecture:** Centerpiece is Generator-level sub-worktree isolation (F-I2-2) — each Generator gets its own `.subs/g-<sid8>` git worktree, commits land there, harness cherry-picks back to the main worktree on `submit_completion`. Surrounding pieces (F-N1 schema gate, F-N3 ESLint guard, F-I6+I7 fl_validate spec-drift, F-I8-2 auto dispatch) reinforce the boundary or close known holes from Sprint 2 retrospectives.

**Tech Stack:** Python 3.12 (mcp-server, FastMCP) · TypeScript 5 + Node 22 (server/harness, better-sqlite3, express) · SQLite via better-sqlite3 · jest + pytest (uv) · husky + lint-staged + prettier · Conventional Commits via safe_commit MCP primitive (Sprint 1)

---

## How a sub-Planner uses this plan

This document is consumable two ways:

1. **Direct execution** by a Generator dispatched from a sub-Planner — every step has exact code/commands
2. **FL composition** by a sub-Planner — each `### F-XX` section maps 1:1 to `fl_create(features=[...])` arguments (name / brief / scope_files / acceptance_criteria)

The sub-Planner should:

1. Read this whole plan once
2. Call `fl_create` with 8 features composed from §F-I2-2 .. §F-I8-2 below
3. Add deps per `## Dependencies` section
4. Dispatch in batches per `## Batches`
5. Each Generator gets the brief = the matching `### F-XX` section verbatim

---

## File Structure

| Path                                                                  | Existing? | Role in Sprint 3                                                                                                                                                                            |
| --------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/harness/sub-worktree.ts`                                      | NEW       | F-I2-2: lifecycle (create/cherry-pick/remove/finalize)                                                                                                                                      |
| `server/harness/spec-drift.ts`                                        | NEW       | F-I6+I7: spec-drift detector                                                                                                                                                                |
| `server/harness/schema-drift.ts`                                      | NEW       | F-N4: schema-drift detector                                                                                                                                                                 |
| `server/harness/auto-dispatch.ts`                                     | NEW       | F-I8-2: auto-dispatch candidate computation                                                                                                                                                 |
| `server/harness/database/harness-db.ts`                               | EXISTS    | F-I2-2: `sub_worktree_path` / `sub_branch_name` cols. F-I6+I7: `spec_ref` col. F-I8-2: `on_resolve` / `dispatch_brief` cols. New getters/setters                                            |
| `server/database/init.sql`                                            | EXISTS    | Mirror every column added in `harness-db.ts` runtime ALTER. Never drift                                                                                                                     |
| `server/harness/routes/harness.ts`                                    | EXISTS    | F-I2-2: new_generator + submit_completion handlers + `POST /sub-worktree/finalize`. F-I6+I7/F-N4: fl_validate `cmd_template` dispatch. F-I8-2: submit_evaluation auto-dispatch branch       |
| `mcp-server/harness_tools.py`                                         | EXISTS    | F-N1: report_gen schema gate. F-N2: fl_create auto max_iterations. F-N5: placeholder reject. F-I2-2: isolation flag + finalize wrapper. F-I6+I7: spec_ref param. F-I8-2: add_dep on_resolve |
| `mcp-server/test_harness_tools.py`                                    | EXISTS    | All pytest additions                                                                                                                                                                        |
| `server/harness/roles/generator.md`                                   | EXISTS    | F-N1 Rule 8 commit-gate. F-N3 GIT\_\* warning. F-I2-2 sub-worktree notice                                                                                                                   |
| `server/__tests__/helpers/git-env.ts`                                 | NEW       | F-N3: `scrubbedGitEnv()` shared utility                                                                                                                                                     |
| `server/__tests__/regressions/harness-dev-server-stale.test.ts`       | EXISTS    | F-N3: refactor to use `scrubbedGitEnv()`                                                                                                                                                    |
| `server/__tests__/regressions/harness-fl-validate.test.ts`            | EXISTS    | F-N3: refactor to use `scrubbedGitEnv()`                                                                                                                                                    |
| `server/__tests__/regressions/harness-dependency-notify.test.ts`      | EXISTS    | F-N3: refactor to use `scrubbedGitEnv()`                                                                                                                                                    |
| `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts` | NEW       | F-I2-2: lifecycle cases                                                                                                                                                                     |
| `server/__tests__/regressions/harness-spec-drift.test.ts`             | NEW       | F-I6+I7                                                                                                                                                                                     |
| `server/__tests__/regressions/harness-schema-drift.test.ts`           | NEW       | F-N4                                                                                                                                                                                        |
| `server/__tests__/regressions/harness-auto-dispatch.test.ts`          | NEW       | F-I8-2                                                                                                                                                                                      |
| `.eslintrc.cjs`                                                       | EXISTS    | F-N3: custom rule blocking git spawns without `scrubbedGitEnv()`                                                                                                                            |

**Discipline reminders (apply to every task):**

- Every commit MUST go through the `safe_commit` MCP tool (Sprint 1)
- Every jest test spawning `git` MUST use `env: scrubbedGitEnv()` (F-N3 enforces via ESLint)
- Every Python change MUST end with `cd mcp-server && uv sync && uv run pytest test_harness_tools.py -v`
- Every TS/JS change MUST end with `npm run check`
- Commit message format: `feat/fix/refactor/docs(harness): <one-line> [F-XX]`
- Branch: `feature/pge-v2-upgrade` (HEAD on plan creation: `cc1f1217`); do NOT merge, push, or restart dev server

---

## Dependencies

```
F-N1 + F-N5  ─┐
F-N2         ─┼─ Batch 1 (parallel, independent)
F-N3         ─┘

F-I6+I7      ─── Batch 2 (must precede F-N4)
F-N4         ─── Batch 3 (depends on F-I6+I7)
F-I2-2       ─── Batch 4 (solo, architectural)
F-I8-2       ─── Batch 5 (solo, depends on F-I2-2)
```

Declare via `add_dep`:

- `F-N4 depends_on F-I6+I7`
- `F-I8-2 depends_on F-I2-2`

## Batches

| Batch | Features            | Concurrency           | Note                                            |
| ----- | ------------------- | --------------------- | ----------------------------------------------- |
| 1     | F-N1+N5, F-N2, F-N3 | 3 parallel Generators | scope_files disjoint                            |
| 2     | F-I6+I7             | solo                  | introduces `fl_validate` cmd_template framework |
| 3     | F-N4                | solo                  | adds `vc-schema-drift` to fl_validate           |
| 4     | F-I2-2              | solo                  | architectural — Evaluator deep-review           |
| 5     | F-I8-2              | solo                  | depends on Batch 4 isolation stability          |

---

# Feature Implementations

---

## F-N1+N5 — Generator report_gen schema gate (specDrift + placeholder reject) 【XS · combined】

**Files:**

- Modify: `mcp-server/harness_tools.py` (`submit_completion`, around line 808-900)
- Modify: `server/harness/roles/generator.md` (Rule 8 commit-gate checklist)
- Modify: `mcp-server/test_harness_tools.py` (4 new tests)

**scope_files for fl_create:**

```json
[
  "mcp-server/harness_tools.py",
  "mcp-server/test_harness_tools.py",
  "server/harness/roles/generator.md"
]
```

### Tasks

- [ ] **Step 1: Write failing test — specDrift drift-keyword detection**

Append to `mcp-server/test_harness_tools.py`:

```python
@pytest.mark.asyncio
async def test_submit_completion_rejects_drift_mentioned_without_specDrift(harness_tools):
    payload = {
        "taskDescription": "Refactor harness DB validation logic to enforce new schema constraints for FL ownership",
        "acceptanceCriteria": ["pytest pass", "lint clean"],
        "status": "completed",
        "selfEvaluation": {"pytest": "pass"},
        "outputs": ["server/harness/database/harness-db.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["fix X"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["found a spec drift in §3c but didn't file specDrift"],
        },
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "specDriftDeclared" in result and "required" in result.lower()
```

- [ ] **Step 2: Write failing tests — placeholder rejection + outputs gating**

```python
@pytest.mark.asyncio
async def test_submit_completion_rejects_placeholder_task_description(harness_tools):
    payload = {
        "taskDescription": "test",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "taskDescription" in result and ("placeholder" in result.lower() or "too short" in result.lower())


@pytest.mark.asyncio
async def test_submit_completion_rejects_empty_outputs_without_no_changes_intended(harness_tools):
    payload = {
        "taskDescription": "Implemented the full feature and verified with the integration test harness end to end",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": [],
        "knownIssues": [],
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "outputs" in result.lower()


@pytest.mark.asyncio
async def test_submit_completion_allows_empty_outputs_when_no_changes_intended(harness_tools, monkeypatch):
    async def fake_post(*args, **kwargs):
        class R:
            status_code = 200
            def json(self): return {"data": {"reportId": "rpt-test"}}
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    payload = {
        "taskDescription": "Investigated the issue and confirmed no code change is required because the bug was external",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": [],
        "knownIssues": [],
        "noChangesIntended": True,
    }
    result = await harness_tools["submit_completion"](
        generator_session_id="app-test-generator", payload=payload
    )
    assert "report" in result.lower()
```

- [ ] **Step 3: Run, confirm 4 FAIL**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -k "submit_completion" -v
```

- [ ] **Step 4: Implement gates in `submit_completion`**

In `mcp-server/harness_tools.py`, find existing specDrift block around line 853-880. AFTER that block insert:

```python
# F-N1: specDriftDeclared gate — Sprint 3
spec_drift_declared = bool(payload.get("specDriftDeclared")) if isinstance(payload, dict) else False
discovered_issues_text = ""
handoff_obj = payload.get("handoff") if isinstance(payload, dict) else None
if isinstance(handoff_obj, dict):
    di = handoff_obj.get("discoveredIssues") or []
    if isinstance(di, list):
        discovered_issues_text = " ".join(str(x) for x in di).lower()
drift_mention = ("drift" in discovered_issues_text) or ("spec" in discovered_issues_text)
if drift_mention and not spec_drift and not spec_drift_declared:
    return (
        "Error: discoveredIssues mentions 'drift' or 'spec' but payload.specDrift is empty "
        "and specDriftDeclared is not true. If there is no drift, set "
        "payload.specDriftDeclared=true to acknowledge. Otherwise fill payload.specDrift "
        "with structured entries (specRef, impl, suggestion)."
    )

# F-N1/F-N5: placeholder rejection
task_desc = (payload.get("taskDescription") if isinstance(payload, dict) else "") or ""
if len(task_desc.strip()) < 50:
    return (
        f"Error: payload.taskDescription is too short (got {len(task_desc.strip())} chars, need >= 50)."
    )
lowered = task_desc.lower()
for placeholder in ("placeholder", "todo"):
    if placeholder in lowered:
        return f"Error: payload.taskDescription contains placeholder token '{placeholder}'."
if lowered.strip() == "test" or lowered.startswith("test "):
    return "Error: payload.taskDescription appears to be a placeholder ('test')."

# F-N5: outputs (changedFiles) non-empty unless noChangesIntended
outputs_val = payload.get("outputs") if isinstance(payload, dict) else None
no_changes_intended = bool(payload.get("noChangesIntended")) if isinstance(payload, dict) else False
if not no_changes_intended and (not isinstance(outputs_val, list) or len(outputs_val) == 0):
    return (
        "Error: payload.outputs is empty. Either list the files you changed, "
        "or set payload.noChangesIntended=true to declare an investigation-only task."
    )
```

- [ ] **Step 5: Upgrade `generator.md` Rule 8 to commit-gate checklist**

In `server/harness/roles/generator.md`, find existing Rule 8 (spec drift self-report). Replace body with:

```markdown
**Rule 8 — Spec-Drift Commit Gate (commit-gate checklist)**

Before EVERY `report_gen` call, walk this checklist explicitly:

1. **grep my changes against the spec.** For every symbol I added/modified
   (function names, type names, enum values, config keys, route paths):
   `grep -rn "<symbol>" docs/superpowers/specs/`
2. **For each hit:** does the spec describe this symbol the same way I implemented
   it? Enum values match? Field shape matches? Default value matches?
3. **If mismatch → MUST fill `payload.specDrift`** with structured entries
   `[{specRef, impl, suggestion}]`. Putting drift in discoveredIssues prose
   alone is rejected by the schema (Sprint 3 F-N1).
4. **If no drift after grepping → set `payload.specDriftDeclared=true`** to
   acknowledge you ran the check.

Acceptable taskDescription: >= 50 chars, no "placeholder"/"TODO"/"test" tokens.
Empty outputs allowed only with `payload.noChangesIntended=true`.
```

- [ ] **Step 6: Run pytest + npm check, confirm green**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -v
cd .. && npm run check
```

- [ ] **Step 7: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=[
        "mcp-server/harness_tools.py",
        "mcp-server/test_harness_tools.py",
        "server/harness/roles/generator.md",
    ],
    message="feat(harness): tighten report_gen schema gate (specDrift + placeholder reject) [F-N1+N5]",
)
```

---

## F-N2 — fl_create auto max_iterations 【XS】

**Files:**

- Modify: `mcp-server/harness_tools.py:427-540` (`create_feature_list`)
- Modify: `mcp-server/test_harness_tools.py` (3 new tests)

**scope_files for fl_create:**

```json
["mcp-server/harness_tools.py", "mcp-server/test_harness_tools.py"]
```

### Tasks

- [ ] **Step 1: Write failing tests**

```python
@pytest.mark.asyncio
async def test_create_feature_list_auto_max_iterations_for_6_features(harness_tools, monkeypatch):
    captured = {}
    class R:
        status_code = 200
        def json(self): return {"data": {"id": "fl-t", "name": "t"}}
    async def fake_post(self, url, json=None, **kw):
        captured["body"] = json
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    features = [{"name": f"f{i}", "description": "x"} for i in range(6)]
    await harness_tools["create_feature_list"](name="t", features=features, owner_session_id="app-t")
    assert captured["body"]["maxIterations"] == 8

@pytest.mark.asyncio
async def test_create_feature_list_keeps_explicit_max_iterations(harness_tools, monkeypatch):
    captured = {}
    class R:
        status_code = 200
        def json(self): return {"data": {"id": "fl-t", "name": "t"}}
    async def fake_post(self, url, json=None, **kw):
        captured["body"] = json
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    features = [{"name": f"f{i}", "description": "x"} for i in range(6)]
    await harness_tools["create_feature_list"](
        name="t", features=features, owner_session_id="app-t", max_iterations=20
    )
    assert captured["body"]["maxIterations"] == 20

@pytest.mark.asyncio
async def test_create_feature_list_auto_max_iterations_single_feature(harness_tools, monkeypatch):
    captured = {}
    class R:
        status_code = 200
        def json(self): return {"data": {"id": "fl-t", "name": "t"}}
    async def fake_post(self, url, json=None, **kw):
        captured["body"] = json
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    await harness_tools["create_feature_list"](
        name="t", features=[{"name": "only", "description": "x"}], owner_session_id="app-t"
    )
    assert captured["body"]["maxIterations"] == 3
```

- [ ] **Step 2: Run, confirm fail**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -k "auto_max_iterations or keeps_explicit_max" -v
```

- [ ] **Step 3: Implement auto-derive**

In `mcp-server/harness_tools.py`, in `create_feature_list` find:

```python
if max_iterations is not None:
    body["maxIterations"] = max_iterations
```

Replace with:

```python
# F-N2: auto-derive max_iterations from feature count when caller omits.
# Formula: max(3, feature_count + 2). Single feature → 3 (back-compat).
if max_iterations is not None:
    body["maxIterations"] = max_iterations
else:
    body["maxIterations"] = max(3, len(features) + 2)
```

- [ ] **Step 4: Run pytest, confirm pass**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -v
```

- [ ] **Step 5: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=["mcp-server/harness_tools.py", "mcp-server/test_harness_tools.py"],
    message="feat(harness): auto-derive max_iterations from feature count [F-N2]",
)
```

---

## F-N3 — scrubbedGitEnv() shared utility + jest refactor + ESLint rule 【S】

**Files:**

- Create: `server/__tests__/helpers/git-env.ts`
- Modify: `server/__tests__/regressions/harness-dev-server-stale.test.ts`
- Modify: `server/__tests__/regressions/harness-fl-validate.test.ts`
- Modify: `server/__tests__/regressions/harness-dependency-notify.test.ts`
- Modify: `server/harness/roles/generator.md` (one-line warning)
- Modify: `.eslintrc.cjs` (custom rule)

**scope_files for fl_create:**

```json
[
  "server/__tests__/helpers/git-env.ts",
  "server/__tests__/regressions/harness-dev-server-stale.test.ts",
  "server/__tests__/regressions/harness-fl-validate.test.ts",
  "server/__tests__/regressions/harness-dependency-notify.test.ts",
  "server/harness/roles/generator.md",
  ".eslintrc.cjs"
]
```

### Tasks

- [ ] **Step 1: Create the helper**

Write `server/__tests__/helpers/git-env.ts`:

```ts
/**
 * Returns process.env stripped of every GIT_* variable except GIT_TERMINAL_PROMPT=0.
 * Use this for every jest test that spawns `git` so husky-injected
 * GIT_INDEX_FILE/GIT_AUTHOR_*/GIT_WORK_TREE cannot bleed into the test's
 * git operations and mutate the surrounding repo
 * (Sprint 2 F-I4 incident: GIT_INDEX_FILE leak nearly wiped README).
 */
export function scrubbedGitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_')) continue;
    if (v !== undefined) out[k] = v;
  }
  out.GIT_TERMINAL_PROMPT = '0';
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}
```

- [ ] **Step 2: Refactor `harness-dev-server-stale.test.ts`**

At top of file:

```ts
import { scrubbedGitEnv } from '../helpers/git-env';
```

For every `execFileSync('git', ...)` / `spawn('git', ...)` / `spawnSync('git', ...)` call, ensure options include `env: scrubbedGitEnv()`. Pattern:

```ts
// Before
execFileSync('git', ['init', '-q'], { cwd: tmpDir });
// After
execFileSync('git', ['init', '-q'], { cwd: tmpDir, env: scrubbedGitEnv() });
```

- [ ] **Step 3: Apply same refactor to `harness-fl-validate.test.ts` + `harness-dependency-notify.test.ts`**

Search/replace + manual review per call site.

- [ ] **Step 4: Run all 3 refactored tests**

```bash
node --experimental-vm-modules node_modules/.bin/jest \
  server/__tests__/regressions/harness-dev-server-stale.test.ts \
  server/__tests__/regressions/harness-fl-validate.test.ts \
  server/__tests__/regressions/harness-dependency-notify.test.ts
```

- [ ] **Step 5: Add warning to `generator.md` Mandatory Discipline**

Append bullet:

```markdown
- **jest tests spawning `git`** MUST import `scrubbedGitEnv` from
  `server/__tests__/helpers/git-env.ts` and pass it as `env:` to every
  `execFileSync`/`spawn`/`spawnSync` call against `git`. Failing risks
  GIT_INDEX_FILE / GIT_WORK_TREE leakage from husky hooks
  (Sprint 2 F-I4 incident: README nearly wiped on real branch).
```

- [ ] **Step 6: Add ESLint custom rule (hard-fail)**

In `.eslintrc.cjs`, add to `rules`:

```js
'no-restricted-syntax': [
  'error',
  {
    selector: "CallExpression[callee.name=/^(execFileSync|spawnSync|spawn)$/][arguments.0.value='git']:not(:has(Property[key.name='env']))",
    message: "Every git spawn must include env: scrubbedGitEnv() (from server/__tests__/helpers/git-env.ts) — see Sprint 3 F-N3.",
  },
],
```

(Merge into existing `no-restricted-syntax` if it already exists.)

- [ ] **Step 7: Run npm check + verify rule fires**

```bash
npm run check
```

Manually verify: add a bad call site `execFileSync('git', ['status'])` to a test file, run `npx eslint <that-file>`, confirm ERROR with F-N3 message. Revert the test edit.

- [ ] **Step 8: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=[
        "server/__tests__/helpers/git-env.ts",
        "server/__tests__/regressions/harness-dev-server-stale.test.ts",
        "server/__tests__/regressions/harness-fl-validate.test.ts",
        "server/__tests__/regressions/harness-dependency-notify.test.ts",
        "server/harness/roles/generator.md",
        ".eslintrc.cjs",
    ],
    message="feat(harness): add scrubbedGitEnv helper + ESLint guard for git spawns [F-N3]",
)
```

---

## F-I6+I7 — fl_validate spec-drift detector 【M】

**Note:** Sprint 2 F-I7 (commit `3fc440c6`) already landed basic `fl_validate(fl_id)`. This task extends with `cmd_template` dispatch + first built-in template `vc-spec-drift`.

**Files:**

- Modify: `server/harness/database/harness-db.ts` (`spec_ref` col + runtime ALTER + FeatureListRow + getter)
- Modify: `server/database/init.sql` (mirror)
- Modify: `server/harness/routes/harness.ts` (fl_validate `cmd_template` dispatch)
- Create: `server/harness/spec-drift.ts`
- Modify: `mcp-server/harness_tools.py` (`create_feature_list` accepts `spec_ref`)
- Modify: `mcp-server/test_harness_tools.py` (1 case)
- Create: `server/__tests__/regressions/harness-spec-drift.test.ts`

**scope_files for fl_create:**

```json
[
  "server/harness/database/harness-db.ts",
  "server/database/init.sql",
  "server/harness/routes/harness.ts",
  "server/harness/spec-drift.ts",
  "mcp-server/harness_tools.py",
  "mcp-server/test_harness_tools.py",
  "server/__tests__/regressions/harness-spec-drift.test.ts"
]
```

### Tasks

- [ ] **Step 1: Add `spec_ref` column to feature_lists**

In `server/harness/database/harness-db.ts` runtime migration loop for `feature_lists` (around line 80-95), add entry:

```ts
{ column: 'spec_ref', type: 'TEXT DEFAULT NULL' },
```

In `server/database/init.sql`, in `CREATE TABLE feature_lists (...)` add:

```sql
spec_ref TEXT DEFAULT NULL,
```

- [ ] **Step 2: Add `specRef` to FeatureList types + INSERT + getter**

In `harness-db.ts`:

- Find `FeatureListRow` interface (~line 200-220). Add: `spec_ref: string | null;`
- In `createFeatureList` INSERT statement (~line 543), add `spec_ref` to columns and to bound values; add `specRef` to input type.
- In `getFeatureList` row mapping (~line 671), add: `specRef: listRow.spec_ref ?? null,`

- [ ] **Step 3: Write failing jest test for spec-drift detector**

Create `server/__tests__/regressions/harness-spec-drift.test.ts`:

```ts
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { scrubbedGitEnv } from '../helpers/git-env';

const env = scrubbedGitEnv();

describe('vc-spec-drift detector', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-drift-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: tmpDir, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'],
      { cwd: tmpDir, env }
    );
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('flags drift when spec enum says a|b|c but impl uses x|y|z', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'spec.md'),
      '# Spec\n\ngroup_by enum: `overall | project | month`\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'impl.ts'),
      "const VALID = new Set(['session','day','week']);\n"
    );
    execFileSync('git', ['add', '.'], { cwd: tmpDir, env });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'impl'], {
      cwd: tmpDir,
      env,
    });

    const { detectSpecDrift } = await import('@server/harness/spec-drift');
    const drifts = await detectSpecDrift({
      workdir: tmpDir,
      specRef: 'spec.md',
      sinceRef: 'HEAD~1',
    });
    expect(drifts.length).toBeGreaterThan(0);
    expect(drifts[0]).toMatchObject({
      specRef: expect.stringContaining('spec.md'),
      mismatchType: expect.any(String),
    });
  });

  it('returns empty when spec and impl agree', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'spec.md'),
      '# Spec\n\ngroup_by enum: `session | day | week`\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'impl.ts'),
      "const VALID = new Set(['session','day','week']);\n"
    );
    execFileSync('git', ['add', '.'], { cwd: tmpDir, env });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'impl'], {
      cwd: tmpDir,
      env,
    });

    const { detectSpecDrift } = await import('@server/harness/spec-drift');
    expect(
      await detectSpecDrift({ workdir: tmpDir, specRef: 'spec.md', sinceRef: 'HEAD~1' })
    ).toEqual([]);
  });
});
```

- [ ] **Step 4: Run, confirm fail (module not found)**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-spec-drift.test.ts
```

- [ ] **Step 5: Implement `server/harness/spec-drift.ts`**

```ts
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface SpecDrift {
  specRef: string;
  mismatchType: 'enum_mismatch' | 'rename' | 'missing';
  evidence: string;
}

interface DetectInput {
  workdir: string;
  specRef: string;
  sinceRef: string;
}

/**
 * Best-effort spec-drift detector. Parses enum patterns in the spec
 * (`enum: \`a | b | c\``) and grep-matches against committed diff
 * between sinceRef..HEAD. Returns drift entries when spec mentions
 * one set of literals but impl uses a non-overlapping set.
 * Heuristic — false negatives acceptable; false positives surface
 * as Evaluator review items.
 */
export async function detectSpecDrift(input: DetectInput): Promise<SpecDrift[]> {
  const { workdir, specRef, sinceRef } = input;
  const specAbs = path.join(workdir, specRef);
  if (!fs.existsSync(specAbs)) {
    log.warn(`spec-drift: spec file not found ${specAbs}`);
    return [];
  }
  const specText = fs.readFileSync(specAbs, 'utf8');

  const enumPattern = /\benum:\s*`([^`]+)`/gi;
  const specEnums: { values: string[]; raw: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = enumPattern.exec(specText)) !== null) {
    const values = m[1]
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (values.length >= 2) specEnums.push({ values, raw: m[0] });
  }
  if (specEnums.length === 0) return [];

  let diffOutput: string;
  try {
    diffOutput = execFileSync('git', ['diff', `${sinceRef}..HEAD`, '--', '*.ts', '*.tsx', '*.py'], {
      cwd: workdir,
      encoding: 'utf8',
    });
  } catch (e) {
    log.warn(`spec-drift: git diff failed: ${String(e)}`);
    return [];
  }

  const drifts: SpecDrift[] = [];
  const implPattern = /Set\(\s*\[\s*(['"][^'"]+['"](?:\s*,\s*['"][^'"]+['"])*)\s*\]\s*\)/g;
  const implMatches: string[][] = [];
  let im: RegExpExecArray | null;
  while ((im = implPattern.exec(diffOutput)) !== null) {
    const vals = im[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, ''));
    implMatches.push(vals);
  }
  for (const { values: specVals, raw } of specEnums) {
    for (const implVals of implMatches) {
      const specSet = new Set(specVals);
      const implSet = new Set(implVals);
      const overlap = [...specSet].filter((v) => implSet.has(v));
      if (overlap.length === 0 && implVals.length === specVals.length) {
        drifts.push({
          specRef,
          mismatchType: 'enum_mismatch',
          evidence: `spec says ${JSON.stringify(specVals)}, impl uses ${JSON.stringify(implVals)} (zero overlap). Spec excerpt: ${raw}`,
        });
      }
    }
  }
  return drifts;
}
```

- [ ] **Step 6: Run jest, confirm both cases pass**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-spec-drift.test.ts
```

- [ ] **Step 7: Wire `cmd_template='spec-drift'` into fl_validate route**

In `server/harness/routes/harness.ts`, find the fl_validate route handler. Inside the per-criterion loop, add:

```ts
if (criterion.cmd_template === 'spec-drift') {
  const fl = harnessDb.getFeatureList(featureListId);
  const specRef = fl?.specRef;
  if (!specRef) {
    results.push({
      criterionId: criterion.id,
      type: 'automated',
      status: 'skip',
      evidence: 'no spec_ref set on FL — cmd_template=spec-drift requires it',
      durationMs: 0,
    });
    continue;
  }
  const { detectSpecDrift } = await import('@server/harness/spec-drift');
  const startTs = Date.now();
  const sinceRef = 'main';
  const drifts = await detectSpecDrift({ workdir: process.cwd(), specRef, sinceRef });
  results.push({
    criterionId: criterion.id,
    type: 'automated',
    status: drifts.length === 0 ? 'pass' : 'fail',
    evidence: drifts.length === 0 ? 'no drift detected' : JSON.stringify(drifts, null, 2),
    durationMs: Date.now() - startTs,
  });
  continue;
}
```

- [ ] **Step 8: Add `spec_ref` param to fl_create + pytest case**

In `mcp-server/harness_tools.py` `create_feature_list` signature, add:

```python
spec_ref: Optional[str] = None,
```

In body construction:

```python
if spec_ref:
    body["specRef"] = spec_ref
```

Update docstring. Append pytest:

```python
@pytest.mark.asyncio
async def test_create_feature_list_accepts_spec_ref(harness_tools, monkeypatch):
    captured = {}
    class R:
        status_code = 200
        def json(self): return {"data": {"id": "fl-t", "name": "t"}}
    async def fake_post(self, url, json=None, **kw):
        captured["body"] = json
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    await harness_tools["create_feature_list"](
        name="t", features=[{"name": "f", "description": "x"}],
        owner_session_id="app-t",
        spec_ref="docs/superpowers/specs/2026-05-30-pge-ux-sprint3-design.md",
    )
    assert captured["body"]["specRef"].endswith("sprint3-design.md")
```

- [ ] **Step 9: Run all tests + check**

```bash
cd mcp-server && uv sync && uv run pytest test_harness_tools.py -v
cd .. && node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-spec-drift.test.ts
npm run check
```

- [ ] **Step 10: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=[
        "server/harness/database/harness-db.ts",
        "server/database/init.sql",
        "server/harness/routes/harness.ts",
        "server/harness/spec-drift.ts",
        "mcp-server/harness_tools.py",
        "mcp-server/test_harness_tools.py",
        "server/__tests__/regressions/harness-spec-drift.test.ts",
    ],
    message="feat(harness): add vc-spec-drift detector to fl_validate [F-I6+I7]",
)
```

---

## F-N4 — vc-schema-drift built-in template 【S · depends on F-I6+I7】

**Files:**

- Modify: `server/harness/routes/harness.ts` (extend fl_validate dispatch for `cmd_template='schema-drift'`)
- Create: `server/harness/schema-drift.ts`
- Modify: `mcp-server/test_harness_tools.py` (1 case)
- Create: `server/__tests__/regressions/harness-schema-drift.test.ts`

**scope_files for fl_create:**

```json
[
  "server/harness/routes/harness.ts",
  "server/harness/schema-drift.ts",
  "mcp-server/test_harness_tools.py",
  "server/__tests__/regressions/harness-schema-drift.test.ts"
]
```

### Tasks

- [ ] **Step 1: Write failing jest test**

Create `server/__tests__/regressions/harness-schema-drift.test.ts`:

```ts
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('vc-schema-drift detector', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-drift-'));
    fs.mkdirSync(path.join(tmpRoot, 'server', 'database'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'server', 'harness', 'database'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('detects drift when init.sql defines a column missing from runtime ALTER', async () => {
    fs.writeFileSync(
      path.join(tmpRoot, 'server/database/init.sql'),
      `CREATE TABLE foo (\n  id TEXT PRIMARY KEY,\n  alpha TEXT,\n  beta INTEGER,\n  gamma TEXT\n);\n`
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'server/harness/database/harness-db.ts'),
      `for (const { column, type } of [\n  { column: 'alpha', type: 'TEXT' },\n  { column: 'beta', type: 'INTEGER' },\n  // gamma is missing\n]) {\n  db.prepare(\`ALTER TABLE foo ADD COLUMN \${column} \${type}\`).run();\n}\n`
    );
    const { detectSchemaDrift } = await import('@server/harness/schema-drift');
    const drifts = await detectSchemaDrift({ workdir: tmpRoot });
    expect(drifts.length).toBeGreaterThan(0);
    expect(drifts[0].table).toBe('foo');
    expect(drifts[0].missingInRuntime).toContain('gamma');
  });

  it('returns empty when init.sql and runtime ALTER agree', async () => {
    fs.writeFileSync(
      path.join(tmpRoot, 'server/database/init.sql'),
      `CREATE TABLE foo (\n  id TEXT PRIMARY KEY,\n  alpha TEXT,\n  beta INTEGER\n);\n`
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'server/harness/database/harness-db.ts'),
      `for (const { column, type } of [\n  { column: 'alpha', type: 'TEXT' },\n  { column: 'beta', type: 'INTEGER' },\n]) {\n  db.prepare(\`ALTER TABLE foo ADD COLUMN \${column} \${type}\`).run();\n}\n`
    );
    const { detectSchemaDrift } = await import('@server/harness/schema-drift');
    expect(await detectSchemaDrift({ workdir: tmpRoot })).toEqual([]);
  });
});
```

- [ ] **Step 2: Run, confirm fail**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-schema-drift.test.ts
```

- [ ] **Step 3: Implement `server/harness/schema-drift.ts`**

```ts
import fs from 'fs';
import path from 'path';

export interface SchemaDrift {
  table: string;
  missingInRuntime: string[];
  missingInInitSql: string[];
}

interface Input {
  workdir: string;
}

const CREATE_TABLE_RE = /CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(([^;]+)\);/gi;

export async function detectSchemaDrift(input: Input): Promise<SchemaDrift[]> {
  const initSqlPath = path.join(input.workdir, 'server/database/init.sql');
  const dbTsPath = path.join(input.workdir, 'server/harness/database/harness-db.ts');
  if (!fs.existsSync(initSqlPath) || !fs.existsSync(dbTsPath)) return [];

  const initSql = fs.readFileSync(initSqlPath, 'utf8');
  const dbTs = fs.readFileSync(dbTsPath, 'utf8');

  const initTables = new Map<string, Set<string>>();
  let m: RegExpExecArray | null;
  while ((m = CREATE_TABLE_RE.exec(initSql)) !== null) {
    const table = m[1];
    const body = m[2];
    const cols = new Set<string>();
    for (const line of body.split(',')) {
      const cm = line.trim().match(/^(\w+)\s+/);
      if (cm && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT|INDEX)$/i.test(cm[1])) {
        cols.add(cm[1]);
      }
    }
    initTables.set(table, cols);
  }

  const runtimeTables = new Map<string, Set<string>>();
  const blockRe =
    /for\s*\(\s*const\s*\{\s*column[^}]*\}\s+of\s*\[([^\]]+)\][\s\S]*?ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+\$\{column\}/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(dbTs)) !== null) {
    const arrLit = bm[1];
    const table = bm[2];
    const cols = runtimeTables.get(table) ?? new Set<string>();
    const colRe = /column:\s*['"](\w+)['"]/g;
    let cm: RegExpExecArray | null;
    while ((cm = colRe.exec(arrLit)) !== null) cols.add(cm[1]);
    runtimeTables.set(table, cols);
  }

  const drifts: SchemaDrift[] = [];
  for (const [table, initCols] of initTables.entries()) {
    const runtimeCols = runtimeTables.get(table) ?? new Set<string>();
    const missingInRuntime: string[] = [];
    const missingInInitSql: string[] = [];
    for (const c of initCols) {
      if (['id', 'created_at', 'updated_at', 'deleted_at'].includes(c)) continue;
      if (!runtimeCols.has(c)) missingInRuntime.push(c);
    }
    for (const c of runtimeCols) {
      if (!initCols.has(c)) missingInInitSql.push(c);
    }
    if (missingInRuntime.length || missingInInitSql.length) {
      drifts.push({ table, missingInRuntime, missingInInitSql });
    }
  }
  return drifts;
}
```

- [ ] **Step 4: Run jest, confirm pass**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-schema-drift.test.ts
```

- [ ] **Step 5: Wire `cmd_template='schema-drift'` into fl_validate**

In `server/harness/routes/harness.ts`, near the F-I6+I7 dispatch block, add:

```ts
if (criterion.cmd_template === 'schema-drift') {
  const { detectSchemaDrift } = await import('@server/harness/schema-drift');
  const startTs = Date.now();
  const drifts = await detectSchemaDrift({ workdir: process.cwd() });
  results.push({
    criterionId: criterion.id,
    type: 'automated',
    status: drifts.length === 0 ? 'pass' : 'fail',
    evidence:
      drifts.length === 0 ? 'init.sql ↔ runtime ALTER agree' : JSON.stringify(drifts, null, 2),
    durationMs: Date.now() - startTs,
  });
  continue;
}
```

- [ ] **Step 6: Pytest case**

```python
@pytest.mark.asyncio
async def test_create_feature_list_accepts_cmd_template_schema_drift(harness_tools, monkeypatch):
    captured = {}
    class R:
        status_code = 200
        def json(self): return {"data": {"id": "fl-t", "name": "t"}}
    async def fake_post(self, url, json=None, **kw):
        captured["body"] = json
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    await harness_tools["create_feature_list"](
        name="t", features=[{"name": "f", "description": "x"}],
        owner_session_id="app-t",
        validation_criteria=[
            {"id": "vc-schema-drift", "description": "no schema drift",
             "type": "automated", "cmd_template": "schema-drift"},
        ],
    )
    vc = captured["body"]["validationCriteria"][0]
    assert vc["cmd_template"] == "schema-drift"
```

- [ ] **Step 7: Run all tests + check**

```bash
cd mcp-server && uv run pytest test_harness_tools.py -v
cd .. && node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-schema-drift.test.ts
npm run check
```

- [ ] **Step 8: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=[
        "server/harness/routes/harness.ts",
        "server/harness/schema-drift.ts",
        "mcp-server/test_harness_tools.py",
        "server/__tests__/regressions/harness-schema-drift.test.ts",
    ],
    message="feat(harness): add vc-schema-drift built-in template to fl_validate [F-N4]",
)
```

---

## F-I2-2 — Generator-level sub-worktree isolation 【L · solo batch】

**Architectural centerpiece. Dispatch solo. Evaluator deep-review.**

**Files:**

- Create: `server/harness/sub-worktree.ts`
- Modify: `server/harness/database/harness-db.ts` (`sub_worktree_path`/`sub_branch_name` cols + getter/setter)
- Modify: `server/database/init.sql` (mirror)
- Modify: `server/harness/routes/harness.ts` (new_generator + submit_completion + `POST /sub-worktree/finalize`)
- Modify: `mcp-server/harness_tools.py` (`create_generator` accepts `isolation`; new `finalize_sub_worktree`)
- Modify: `server/harness/roles/generator.md` (sub-worktree notice)
- Create: `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts`

**scope_files for fl_create:**

```json
[
  "server/harness/sub-worktree.ts",
  "server/harness/database/harness-db.ts",
  "server/database/init.sql",
  "server/harness/routes/harness.ts",
  "mcp-server/harness_tools.py",
  "server/harness/roles/generator.md",
  "server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts"
]
```

### Tasks

- [ ] **Step 1: Add DB columns + getter/setter**

`server/database/init.sql` — in `CREATE TABLE harness_sessions (...)` add:

```sql
sub_worktree_path TEXT DEFAULT NULL,
sub_branch_name TEXT DEFAULT NULL,
```

`server/harness/database/harness-db.ts` — runtime migration for harness_sessions, add:

```ts
{ column: 'sub_worktree_path', type: 'TEXT DEFAULT NULL' },
{ column: 'sub_branch_name', type: 'TEXT DEFAULT NULL' },
```

Find `HarnessSessionRow` interface, add:

```ts
sub_worktree_path: string | null;
sub_branch_name: string | null;
```

Add methods:

```ts
setSubWorktreeInfo(sessionId: string, subWorktreePath: string, subBranchName: string): void {
  db.prepare(
    'UPDATE harness_sessions SET sub_worktree_path = ?, sub_branch_name = ? WHERE id = ?'
  ).run(subWorktreePath, subBranchName, sessionId);
}

getSubWorktreeInfo(sessionId: string): { subWorktreePath: string | null; subBranchName: string | null } | null {
  const row = db
    .prepare('SELECT sub_worktree_path, sub_branch_name FROM harness_sessions WHERE id = ?')
    .get(sessionId) as { sub_worktree_path: string | null; sub_branch_name: string | null } | undefined;
  if (!row) return null;
  return { subWorktreePath: row.sub_worktree_path, subBranchName: row.sub_branch_name };
}
```

- [ ] **Step 2: Write failing tests — happy path + conflict path**

Create `server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts`:

```ts
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { scrubbedGitEnv } from '../helpers/git-env';

const env = scrubbedGitEnv();

describe('sub-worktree lifecycle', () => {
  let mainRepo: string;

  beforeEach(() => {
    mainRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'sub-worktree-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'],
      { cwd: mainRepo, env }
    );
  });

  afterEach(() => {
    fs.rmSync(mainRepo, { recursive: true, force: true });
  });

  it('creates sub, commits in sub, cherry-picks back to main, cleans up', async () => {
    const { createSubWorktree, cherryPickToMain, removeSubWorktree } =
      await import('@server/harness/sub-worktree');

    const sid = 'app-test12345678';
    const { subPath, subBranch } = await createSubWorktree({
      mainWorkdir: mainRepo,
      sessionId: sid,
    });
    expect(fs.existsSync(subPath)).toBe(true);

    fs.writeFileSync(path.join(subPath, 'hello.txt'), 'world');
    execFileSync('git', ['add', '.'], { cwd: subPath, env });
    execFileSync(
      'git',
      ['-c', 'user.email=g@g', '-c', 'user.name=g', 'commit', '-m', 'add hello'],
      { cwd: subPath, env }
    );

    const result = await cherryPickToMain({ mainWorkdir: mainRepo, sessionId: sid });
    expect(result.status).toBe('success');
    expect(result.pickedCommits.length).toBe(1);
    expect(fs.existsSync(path.join(mainRepo, 'hello.txt'))).toBe(true);

    await removeSubWorktree({ mainWorkdir: mainRepo, sessionId: sid });
    expect(fs.existsSync(subPath)).toBe(false);
  });

  it('preserves sub on cherry-pick conflict', async () => {
    const { createSubWorktree, cherryPickToMain } = await import('@server/harness/sub-worktree');

    fs.writeFileSync(path.join(mainRepo, 'collide.txt'), 'main version');
    execFileSync('git', ['add', '.'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'main collide'],
      { cwd: mainRepo, env }
    );

    const sid = 'app-collide1234567';
    const { subPath } = await createSubWorktree({ mainWorkdir: mainRepo, sessionId: sid });
    fs.writeFileSync(path.join(subPath, 'collide.txt'), 'sub version');
    execFileSync('git', ['add', '.'], { cwd: subPath, env });
    execFileSync(
      'git',
      ['-c', 'user.email=g@g', '-c', 'user.name=g', 'commit', '-m', 'sub change'],
      { cwd: subPath, env }
    );

    // Diverge main with another change to same file
    fs.writeFileSync(path.join(mainRepo, 'collide.txt'), 'main re-changed');
    execFileSync('git', ['add', '.'], { cwd: mainRepo, env });
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'main re-change'],
      { cwd: mainRepo, env }
    );

    const result = await cherryPickToMain({ mainWorkdir: mainRepo, sessionId: sid });
    expect(result.status).toBe('conflict');
    expect(fs.existsSync(subPath)).toBe(true);
  });
});
```

- [ ] **Step 3: Run, confirm fail (module not found)**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts
```

- [ ] **Step 4: Implement `server/harness/sub-worktree.ts`**

```ts
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface CreateInput {
  mainWorkdir: string;
  sessionId: string;
}

interface CreateOutput {
  subPath: string;
  subBranch: string;
}

function sidShort(sessionId: string): string {
  const stripped = sessionId.startsWith('app-') ? sessionId.slice(4) : sessionId;
  return stripped.slice(0, 8);
}

export async function createSubWorktree(input: CreateInput): Promise<CreateOutput> {
  const sid8 = sidShort(input.sessionId);
  const subBranch = `g-${sid8}`;
  const subDir = path.join(input.mainWorkdir, '.subs', subBranch);
  fs.mkdirSync(path.join(input.mainWorkdir, '.subs'), { recursive: true });
  execFileSync('git', ['worktree', 'add', '-b', subBranch, subDir, 'HEAD'], {
    cwd: input.mainWorkdir,
    stdio: 'pipe',
  });
  try {
    harnessDb.setSubWorktreeInfo(input.sessionId, subDir, subBranch);
  } catch (e) {
    log.warn(`setSubWorktreeInfo failed for ${input.sessionId}: ${String(e)}`);
  }
  log.info(`sub-worktree created: ${subDir} (branch ${subBranch})`);
  return { subPath: subDir, subBranch };
}

interface CherryPickInput {
  mainWorkdir: string;
  sessionId: string;
}

interface CherryPickResult {
  status: 'success' | 'conflict' | 'empty';
  pickedCommits: string[];
  conflictAt?: string;
  reason?: string;
}

const cherryPickLocks = new Map<string, Promise<unknown>>();

export async function cherryPickToMain(input: CherryPickInput): Promise<CherryPickResult> {
  const prev = cherryPickLocks.get(input.mainWorkdir) ?? Promise.resolve();
  const run = prev.then(async () => doCherryPick(input));
  cherryPickLocks.set(
    input.mainWorkdir,
    run.catch(() => undefined)
  );
  return await (run as Promise<CherryPickResult>);
}

async function doCherryPick(input: CherryPickInput): Promise<CherryPickResult> {
  const info = harnessDb.getSubWorktreeInfo(input.sessionId);
  if (!info?.subBranchName) {
    return { status: 'empty', pickedCommits: [], reason: 'no sub-worktree info' };
  }
  const subBranch = info.subBranchName;

  let mergeBase: string;
  try {
    mergeBase = execFileSync('git', ['merge-base', 'HEAD', subBranch], {
      cwd: input.mainWorkdir,
      encoding: 'utf8',
    }).trim();
  } catch (e) {
    return { status: 'empty', pickedCommits: [], reason: `merge-base failed: ${String(e)}` };
  }

  let revList: string[] = [];
  try {
    const out = execFileSync('git', ['rev-list', '--reverse', `${mergeBase}..${subBranch}`], {
      cwd: input.mainWorkdir,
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
      execFileSync('git', ['cherry-pick', sha], { cwd: input.mainWorkdir, stdio: 'pipe' });
      picked.push(sha);
    } catch (e) {
      try {
        execFileSync('git', ['cherry-pick', '--abort'], { cwd: input.mainWorkdir, stdio: 'pipe' });
      } catch {
        /* ignore */
      }
      return { status: 'conflict', pickedCommits: picked, conflictAt: sha, reason: String(e) };
    }
  }
  return { status: 'success', pickedCommits: picked };
}

interface RemoveInput {
  mainWorkdir: string;
  sessionId: string;
}

export async function removeSubWorktree(input: RemoveInput): Promise<void> {
  const info = harnessDb.getSubWorktreeInfo(input.sessionId);
  if (!info?.subWorktreePath || !info?.subBranchName) return;
  try {
    execFileSync('git', ['worktree', 'remove', '--force', info.subWorktreePath], {
      cwd: input.mainWorkdir,
      stdio: 'pipe',
    });
  } catch (e) {
    log.warn(`worktree remove failed for ${info.subWorktreePath}: ${String(e)}`);
  }
  try {
    execFileSync('git', ['branch', '-D', info.subBranchName], {
      cwd: input.mainWorkdir,
      stdio: 'pipe',
    });
  } catch (e) {
    log.warn(`branch -D failed for ${info.subBranchName}: ${String(e)}`);
  }
  harnessDb.setSubWorktreeInfo(input.sessionId, '', '');
}
```

- [ ] **Step 5: Run jest, confirm both cases PASS**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts
```

- [ ] **Step 6: Wire into routes**

In `server/harness/routes/harness.ts`:

1. `new_generator` handler — after persisting the session row, call:
   ```ts
   if (req.body.isolation !== false) {
     const { createSubWorktree } = await import('@server/harness/sub-worktree');
     await createSubWorktree({ mainWorkdir: req.body.projectPath, sessionId: newSessionId });
   }
   ```
2. `submit_completion` handler — after storing the report, BEFORE notifying the Planner:
   ```ts
   const { cherryPickToMain, removeSubWorktree } = await import('@server/harness/sub-worktree');
   const cpResult = await cherryPickToMain({
     mainWorkdir: process.cwd(),
     sessionId: generatorSessionId,
   });
   if (cpResult.status === 'success') {
     await removeSubWorktree({ mainWorkdir: process.cwd(), sessionId: generatorSessionId });
   } else if (cpResult.status === 'conflict') {
     // Append warning to the Planner notification with sub path + finalize URL
   }
   ```
3. New route:
   ```ts
   router.post('/sub-worktree/finalize', async (req, res) => {
     const { generatorSessionId } = req.body;
     if (!generatorSessionId) return res.status(400).json({ error: 'generatorSessionId required' });
     try {
       const { cherryPickToMain, removeSubWorktree } = await import('@server/harness/sub-worktree');
       const result = await cherryPickToMain({
         mainWorkdir: process.cwd(),
         sessionId: generatorSessionId,
       });
       if (result.status === 'success') {
         await removeSubWorktree({ mainWorkdir: process.cwd(), sessionId: generatorSessionId });
       }
       res.json({ data: result });
     } catch (e) {
       res.status(500).json({ error: String(e) });
     }
   });
   ```

- [ ] **Step 7: Add `isolation` passthrough + `finalize_sub_worktree` MCP wrapper**

In `mcp-server/harness_tools.py` `create_generator`, add parameter:

```python
isolation: bool = True,
```

In body sent to backend:

```python
if not isolation:
    body["isolation"] = False
```

Add new tool:

```python
@mcp.tool()
async def finalize_sub_worktree(generator_session_id: str) -> str:
    """
    After resolving a sub-worktree cherry-pick conflict manually,
    call this to retry the cherry-pick and clean up the sub.
    """
    try:
        async with httpx.AsyncClient() as client:
            r = await client.post(
                f"{claude_code_ui_url}/api/internal/harness/sub-worktree/finalize",
                json={"generatorSessionId": generator_session_id},
                headers=get_headers(), timeout=60.0,
            )
            if r.status_code != 200:
                return f"Error: HTTP {r.status_code} - {r.text}"
            data = r.json().get("data", {})
            return f"Finalize {data.get('status', 'unknown')}: {json.dumps(data)}"
    except Exception as e:
        return f"Error: {e!s}"
```

- [ ] **Step 8: Add sub-worktree notice to generator.md**

Append to Mandatory Discipline:

```markdown
- **You are running inside a sub-worktree** (path: `.subs/g-<sid8>/` under
  the main worktree). Your `cwd` is already chdir'd to the sub — do NOT
  manually `cd` to the main worktree to commit. All commits land on the
  `g-<sid8>` branch and are cherry-picked back to `feature/<branch>` by
  harness on `submit_completion`. If you need to run npm/pytest commands
  that require node_modules, chdir to the main worktree (`../../`) for
  that command only — but commit only from the sub.
```

- [ ] **Step 9: Run all tests + check**

```bash
cd mcp-server && uv sync && uv run pytest test_harness_tools.py -v
cd .. && node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts
npm run check
```

- [ ] **Step 10: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=[
        "server/harness/sub-worktree.ts",
        "server/harness/database/harness-db.ts",
        "server/database/init.sql",
        "server/harness/routes/harness.ts",
        "mcp-server/harness_tools.py",
        "server/harness/roles/generator.md",
        "server/__tests__/regressions/harness-sub-worktree-lifecycle.test.ts",
    ],
    message="feat(harness): Generator-level sub-worktree isolation [F-I2-2]",
)
```

---

## F-I8-2 — on_resolve='auto_dispatch' 【M · depends on F-I2-2】

**Files:**

- Modify: `server/harness/database/harness-db.ts` (`on_resolve` on harness_dependencies + `dispatch_brief` on feature_items + helper getters)
- Modify: `server/database/init.sql` (mirror)
- Modify: `server/harness/routes/harness.ts` (submit_evaluation auto-dispatch branch)
- Create: `server/harness/auto-dispatch.ts`
- Modify: `mcp-server/harness_tools.py` (`add_dependency` accepts `on_resolve`; `create_feature_list` features accept `dispatch_brief`)
- Modify: `mcp-server/test_harness_tools.py` (2 cases)
- Create: `server/__tests__/regressions/harness-auto-dispatch.test.ts`

**scope_files for fl_create:**

```json
[
  "server/harness/database/harness-db.ts",
  "server/database/init.sql",
  "server/harness/routes/harness.ts",
  "server/harness/auto-dispatch.ts",
  "mcp-server/harness_tools.py",
  "mcp-server/test_harness_tools.py",
  "server/__tests__/regressions/harness-auto-dispatch.test.ts"
]
```

### Tasks

- [ ] **Step 1: Add DB columns**

`server/database/init.sql`:

```sql
-- in harness_dependencies:
on_resolve TEXT DEFAULT 'notify',

-- in feature_items:
dispatch_brief TEXT DEFAULT NULL,
```

`server/harness/database/harness-db.ts` runtime migration: add corresponding ALTER entries.

- [ ] **Step 2: Add helper getters to harness-db.ts**

Append methods:

```ts
getDependenciesByTarget(targetId: string): Array<{ source_id: string; on_resolve: string; resolved_at: string | null }> {
  return db
    .prepare(
      "SELECT source_id, on_resolve, resolved_at FROM harness_dependencies WHERE depends_on_id = ? AND deleted_at IS NULL"
    )
    .all(targetId) as Array<{ source_id: string; on_resolve: string; resolved_at: string | null }>;
}

getDependenciesBySource(sourceId: string): Array<{ depends_on_id: string; resolved_at: string | null }> {
  return db
    .prepare(
      "SELECT depends_on_id, resolved_at FROM harness_dependencies WHERE source_id = ? AND deleted_at IS NULL"
    )
    .all(sourceId) as Array<{ depends_on_id: string; resolved_at: string | null }>;
}

getFeatureItem(itemId: string): { status: string; dispatch_brief: string | null } | undefined {
  return db
    .prepare(
      "SELECT status, dispatch_brief FROM feature_items WHERE id = ? AND deleted_at IS NULL"
    )
    .get(itemId) as { status: string; dispatch_brief: string | null } | undefined;
}
```

- [ ] **Step 3: Write failing jest test**

Create `server/__tests__/regressions/harness-auto-dispatch.test.ts`:

```ts
import { describe, expect, it } from '@jest/globals';

describe('auto-dispatch on dep resolve', () => {
  it('exports computeAutoDispatchCandidates', async () => {
    const mod = await import('@server/harness/auto-dispatch');
    expect(typeof mod.computeAutoDispatchCandidates).toBe('function');
  });

  it('returns empty when allResolvedNotify flag set (legacy behavior)', async () => {
    const { computeAutoDispatchCandidates } = await import('@server/harness/auto-dispatch');
    expect(
      computeAutoDispatchCandidates({ resolvedFeatureId: 'fl-x', allResolvedNotify: true })
    ).toEqual([]);
  });
});
```

- [ ] **Step 4: Run, confirm fail**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-auto-dispatch.test.ts
```

- [ ] **Step 5: Implement `server/harness/auto-dispatch.ts`**

```ts
import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface ComputeInput {
  resolvedFeatureId: string;
  allResolvedNotify?: boolean;
}

export interface AutoDispatchCandidate {
  featureId: string;
  dispatchBrief: string;
  parentSessionId: string;
  projectPath: string;
}

export function computeAutoDispatchCandidates(input: ComputeInput): AutoDispatchCandidate[] {
  if (input.allResolvedNotify) return [];
  const out: AutoDispatchCandidate[] = [];
  const deps = harnessDb.getDependenciesByTarget?.(input.resolvedFeatureId) ?? [];
  for (const dep of deps) {
    if (dep.on_resolve !== 'auto_dispatch') continue;
    const sourceDeps = harnessDb.getDependenciesBySource?.(dep.source_id) ?? [];
    const allResolved = sourceDeps.every((d) => d.resolved_at !== null);
    if (!allResolved) continue;
    const item = harnessDb.getFeatureItem?.(dep.source_id);
    if (!item || item.status !== 'pending') continue;
    if (!item.dispatch_brief) {
      log.warn(
        `auto-dispatch skip: ${dep.source_id} has on_resolve=auto_dispatch but no dispatch_brief`
      );
      continue;
    }
    out.push({
      featureId: dep.source_id,
      dispatchBrief: item.dispatch_brief,
      parentSessionId: '',
      projectPath: '',
    });
  }
  return out;
}
```

- [ ] **Step 6: Run jest, confirm pass**

```bash
node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-auto-dispatch.test.ts
```

- [ ] **Step 7: Wire submit_evaluation handler**

In `server/harness/routes/harness.ts` `submit_evaluation` handler, after the existing F-I8 notify step, add (when `recommendation === 'approve'`):

```ts
const { computeAutoDispatchCandidates } = await import('@server/harness/auto-dispatch');
for (const resolvedId of resolvedFeatureIds /* IDs just marked resolved */) {
  const fl = harnessDb.getFeatureList(featureListId);
  const candidates = computeAutoDispatchCandidates({ resolvedFeatureId: resolvedId });
  for (const c of candidates) {
    try {
      await dispatchAutoGenerator({
        featureListId,
        featureItemId: c.featureId,
        brief: c.dispatchBrief,
        parentSessionId: fl?.ownerSessionId ?? '',
        projectPath: fl?.projectPath ?? '',
      });
    } catch (e) {
      log.warn(
        `auto-dispatch failed for ${c.featureId}: ${String(e)} — falling back to notify-only`
      );
    }
  }
}
```

Define `dispatchAutoGenerator` as a helper that posts to the internal new_generator endpoint (or extract from existing handler).

- [ ] **Step 8: Expose MCP params**

`mcp-server/harness_tools.py` `add_dependency` signature add:

```python
on_resolve: str = "notify",
```

Validate:

```python
if on_resolve not in {"notify", "auto_dispatch"}:
    return f"Error: on_resolve must be 'notify' or 'auto_dispatch', got: {on_resolve!r} (invalid)"
```

Pass through to body as `onResolve`.

In `create_feature_list`, in features mapping, allow `dispatch_brief` per feature dict; pass through.

- [ ] **Step 9: Pytest cases**

```python
@pytest.mark.asyncio
async def test_add_dependency_accepts_on_resolve_auto_dispatch(harness_tools, monkeypatch):
    captured = {}
    class R:
        status_code = 200
        def json(self): return {"data": {"id": "dep-t"}}
    async def fake_post(self, url, json=None, **kw):
        captured["body"] = json
        return R()
    monkeypatch.setattr("httpx.AsyncClient.post", fake_post)
    await harness_tools["add_dependency"](
        source_type="feature_item", source_id="fl-x-2",
        depends_on_type="feature_item", depends_on_id="fl-x-1",
        on_resolve="auto_dispatch",
    )
    assert captured["body"]["onResolve"] == "auto_dispatch"


@pytest.mark.asyncio
async def test_add_dependency_rejects_invalid_on_resolve(harness_tools):
    result = await harness_tools["add_dependency"](
        source_type="feature_item", source_id="a",
        depends_on_type="feature_item", depends_on_id="b",
        on_resolve="garbage",
    )
    assert "on_resolve" in result and "invalid" in result.lower()
```

- [ ] **Step 10: Run all tests + check**

```bash
cd mcp-server && uv sync && uv run pytest test_harness_tools.py -v
cd .. && node --experimental-vm-modules node_modules/.bin/jest server/__tests__/regressions/harness-auto-dispatch.test.ts
npm run check
```

- [ ] **Step 11: Commit via safe_commit**

```python
safe_commit(
    caller_session_id="<your generator session id>",
    files=[
        "server/harness/database/harness-db.ts",
        "server/database/init.sql",
        "server/harness/routes/harness.ts",
        "server/harness/auto-dispatch.ts",
        "mcp-server/harness_tools.py",
        "mcp-server/test_harness_tools.py",
        "server/__tests__/regressions/harness-auto-dispatch.test.ts",
    ],
    message="feat(harness): on_resolve='auto_dispatch' auto-dispatch unblocked features [F-I8-2]",
)
```

---

## Self-Review

Spec coverage:

- F-I2-2: ✅ lifecycle + DB + routes + role + 2 jest cases (success + conflict). spec §"边界情况" cases 3/4 (clean main / cleanup failure) marked as Evaluator manual-smoke.
- F-N1: ✅ Steps 1-7 cover Rule 8 upgrade + 4 schema gates
- F-N2: ✅ Steps 1-5
- F-N3: ✅ helper + 3 fixture refactors + role + ESLint rule
- F-N4: ✅ Steps 1-8
- F-N5: ✅ merged into F-N1 commit (taskDescription + outputs gating)
- F-I6+I7: ✅ Steps 1-10 including new spec_ref column
- F-I8-2: ✅ Steps 1-11 with notify fallback

Placeholder scan: no TBD/TODO/"fill in later".

Type consistency:

- `createSubWorktree`/`cherryPickToMain`/`removeSubWorktree` consistent across §F-I2-2
- `detectSpecDrift` / `detectSchemaDrift` consistent across §F-I6+I7/§F-N4
- `computeAutoDispatchCandidates` consistent across §F-I8-2
- `scrubbedGitEnv` used uniformly in jest fixtures

One acknowledged gap: §F-I2-2's spec lists 4 边界 cases but jest covers only success + conflict. Manual smoke covers cases 3+4 — acceptable for L-effort architectural change with Evaluator deep-review.

---
