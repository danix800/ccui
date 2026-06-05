# Scheduler `target_session` Error Handling — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add creation-time validation, runtime consecutive-failure detection with auto-pause, and UI visibility for the scheduler's `target_session` execution mode.

**Architecture:** Two new columns on `scheduled_jobs` (`paused_reason`, `last_resumed_at`). Failure count is computed dynamically from `job_runs` (no cache). `listJobs` returns last-run runtime fields via SQL subqueries. Auto-pause fires inside `fireJob`'s catch block when 3 consecutive failures accumulate since the last reset point.

**Tech Stack:** Node + TypeScript + Express + better-sqlite3 (backend); React + Vite + TailwindCSS (frontend); Jest (tests).

**Spec:** `docs/superpowers/specs/2026-06-05-scheduler-target-session-error-handling-design.md`

---

## File Map

| Path                                                                       | Action                                      | Responsibility                                                                                                                                                        |
| -------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/database/connection.ts`                                            | Modify (~line 760+)                         | Add migration block: `ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT` + `last_resumed_at TEXT NOT NULL DEFAULT (datetime('now'))`                           |
| `server/database/init.sql`                                                 | Modify (line 466-490 block)                 | Update `CREATE TABLE scheduled_jobs` for fresh installs                                                                                                               |
| `server/database/scheduler.ts`                                             | Modify                                      | New types (`PausedReason`, runtime fields), `setJobStatus` signature change, `countConsecutiveFailures`, `createJob`/`updateJob` validation, `listJobs`/`getJob` JOIN |
| `server/services/scheduler.ts`                                             | Modify (`fireJob` catch ~line 247-251)      | Call `countConsecutiveFailures`; auto-pause when ≥3                                                                                                                   |
| `server/routes/internal/scheduler.ts`                                      | Modify (pause/resume handlers line 103-128) | Pass `'manual'` reason on manual pause; `null` on resume                                                                                                              |
| `server/__tests__/regressions/scheduler-target-session-validation.test.ts` | Create                                      | Creation/update validation regression                                                                                                                                 |
| `server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts` | Create                                      | Auto-pause regression (DB-level)                                                                                                                                      |
| `server/__tests__/regressions/scheduler-list-runtime-fields.test.ts`       | Create                                      | listJobs runtime field regression                                                                                                                                     |
| `src/hooks/useSchedulerJobs.ts`                                            | Modify (lines 10-31, 33-42)                 | Extend `SchedulerJob` type with new fields                                                                                                                            |
| `src/components/FloatingScheduler.tsx`                                     | Modify (~line 65-69, 203-280)               | New status visualizations                                                                                                                                             |

---

## Task 1: Schema migration for `paused_reason` + `last_resumed_at`

**Files:**

- Modify: `server/database/connection.ts` (append a new migration block after existing scheduler migrations or at end of the migration section ~line 760)
- Modify: `server/database/init.sql:466-490`

- [ ] **Step 1: Read existing `CREATE TABLE scheduled_jobs` block**

Read `server/database/init.sql:466-494` to see current column order.

- [ ] **Step 2: Update `init.sql` for fresh installs**

In `server/database/init.sql` inside `CREATE TABLE IF NOT EXISTS scheduled_jobs ( ... )`, append two columns just before the closing paren / index. The current block ends with `status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'completed'))`. Add:

```sql
  ,paused_reason    TEXT
                    CHECK(paused_reason IS NULL OR paused_reason IN ('manual', 'consecutive_failures'))
  ,last_resumed_at  TEXT NOT NULL DEFAULT (datetime('now'))
```

- [ ] **Step 3: Add migration block in `connection.ts`**

In `server/database/connection.ts`, locate the last `// Migration: ...` block (around line 760 after the DingTalk migrations). Add a new block at the end of the migrations section (still inside the same `runMigrations` function — match the surrounding pattern):

```typescript
// Migration: Add paused_reason and last_resumed_at columns to scheduled_jobs
{
  const schedulerCols = db.pragma('table_info(scheduled_jobs)') as ColumnInfo[];
  const schedulerColNames = schedulerCols.map((col) => col.name);
  if (!schedulerColNames.includes('paused_reason')) {
    log.info('Running migration: Adding paused_reason and last_resumed_at to scheduled_jobs');
    db.exec(`
      ALTER TABLE scheduled_jobs ADD COLUMN paused_reason TEXT;
      ALTER TABLE scheduled_jobs ADD COLUMN last_resumed_at TEXT NOT NULL DEFAULT (datetime('now'));
    `);
    // Backfill: existing paused rows get 'manual' reason; last_resumed_at uses updated_at
    db.exec(`
      UPDATE scheduled_jobs SET paused_reason = 'manual'
        WHERE status = 'paused' AND paused_reason IS NULL;
      UPDATE scheduled_jobs SET last_resumed_at = COALESCE(updated_at, created_at)
        WHERE last_resumed_at IS NULL OR last_resumed_at = '';
    `);
  }
}
```

- [ ] **Step 4: Restart dev server to apply migration**

```bash
npm run dev:stop && npm run dev:start
```

Expected: dev server starts; logs include `Running migration: Adding paused_reason and last_resumed_at to scheduled_jobs` (only on first start after change).

- [ ] **Step 5: Verify migration via sqlite CLI**

```bash
sqlite3 server/database/auth.db "PRAGMA table_info(scheduled_jobs);" | grep -E 'paused_reason|last_resumed_at'
```

Expected output: two lines, one for each new column. `paused_reason` is nullable TEXT; `last_resumed_at` is NOT NULL TEXT with `datetime('now')` default.

- [ ] **Step 6: Commit**

```bash
git add server/database/connection.ts server/database/init.sql
git commit -m "feat(scheduler): add paused_reason and last_resumed_at columns"
```

---

## Task 2: Update `ScheduledJob` types and `setJobStatus` signature

**Files:**

- Modify: `server/database/scheduler.ts`

- [ ] **Step 1: Write failing test for new setJobStatus contract**

Create `server/__tests__/regressions/scheduler-set-job-status.test.ts`:

```typescript
import { jest } from '@jest/globals';

const { db } = await import('@server/database/connection');
const { createJob, setJobStatus, getJob } = await import('@server/database/scheduler');

describe('setJobStatus with paused_reason and last_resumed_at', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('requires reason when transitioning to paused', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    expect(() => setJobStatus(job.id, 'paused')).toThrow(/reason/i);
  });

  it('rejects reason when transitioning to active or completed', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    expect(() => setJobStatus(job.id, 'active', 'manual')).toThrow(/reason.*must be null/i);
  });

  it('updates last_resumed_at when transitioning to active', async () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'manual');
    const before = getJob(job.id)!.last_resumed_at;
    await new Promise((r) => setTimeout(r, 1100)); // datetime('now') has 1s resolution
    setJobStatus(job.id, 'active');
    const after = getJob(job.id)!.last_resumed_at;
    expect(after > before).toBe(true);
  });

  it('persists paused_reason on paused transition', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    expect(getJob(job.id)!.paused_reason).toBe('consecutive_failures');
  });

  it('clears paused_reason on transition out of paused', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'manual');
    setJobStatus(job.id, 'active');
    expect(getJob(job.id)!.paused_reason).toBeNull();
  });
});
```

- [ ] **Step 2: Run test, verify failure**

```bash
npx jest server/__tests__/regressions/scheduler-set-job-status.test.ts --runInBand
```

Expected: tests FAIL (current `setJobStatus(id, status)` takes 2 args; new fields are absent from `getJob` return type).

- [ ] **Step 3: Add `PausedReason` type and extend `ScheduledJob` interface**

Edit `server/database/scheduler.ts:13-36`. After `export type JobStatus`, add:

```typescript
export type PausedReason = 'manual' | 'consecutive_failures';
```

Inside `ScheduledJob` interface (after `status: JobStatus;`), add:

```typescript
paused_reason: PausedReason | null;
last_resumed_at: string;
```

- [ ] **Step 4: Rewrite `setJobStatus`**

Replace the function at `server/database/scheduler.ts:245-250`:

```typescript
export function setJobStatus(
  id: string,
  status: JobStatus,
  reason: PausedReason | null = null
): void {
  if (status === 'paused' && !reason) {
    throw new Error(
      `setJobStatus to 'paused' requires a reason ('manual' or 'consecutive_failures')`
    );
  }
  if (status !== 'paused' && reason) {
    throw new Error(`setJobStatus to '${status}' reason must be null, got '${reason}'`);
  }

  // Transitioning to active refreshes last_resumed_at so failure counter resets.
  if (status === 'active') {
    db.prepare(
      `UPDATE scheduled_jobs
       SET status = ?, paused_reason = NULL,
           last_resumed_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, id);
  } else if (status === 'paused') {
    db.prepare(
      `UPDATE scheduled_jobs
       SET status = ?, paused_reason = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, reason, id);
  } else {
    // completed
    db.prepare(
      `UPDATE scheduled_jobs
       SET status = ?, paused_reason = NULL, updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, id);
  }
}
```

- [ ] **Step 5: Run test to verify pass**

```bash
npx jest server/__tests__/regressions/scheduler-set-job-status.test.ts --runInBand
```

Expected: all 5 tests PASS.

- [ ] **Step 6: Update existing callers**

`server/services/scheduler.ts` calls `setJobStatus(job.id, 'completed')` at lines 195 and 278 — these need NO change (the new optional `reason` defaults to `null` for non-paused states; but our validator throws if reason is non-null and state is not paused, so passing nothing is correct).

Verify by `grep`:

```bash
grep -rn "setJobStatus(" server/ src/ --include="*.ts" --include="*.tsx"
```

Expected callers: `services/scheduler.ts:195`, `services/scheduler.ts:278`, `routes/internal/scheduler.ts:109`, `routes/internal/scheduler.ts:127`. All current call sites either transition to `completed`/`active` (no reason needed) or `paused` (we'll update routes in Task 3). Confirm no other callers exist.

- [ ] **Step 7: Run all backend tests so far**

```bash
npm run test -- server/__tests__/regressions/scheduler-set-job-status.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add server/database/scheduler.ts server/__tests__/regressions/scheduler-set-job-status.test.ts
git commit -m "feat(scheduler): typed paused_reason + last_resumed_at on setJobStatus"
```

---

## Task 3: Pause/resume routes pass reason

**Files:**

- Modify: `server/routes/internal/scheduler.ts:103-128`

- [ ] **Step 1: Write failing test for pause/resume route contract**

Append to `server/__tests__/regressions/scheduler-set-job-status.test.ts` a new describe block (or create a sibling test if you prefer). Use HTTP via `testUtils.authenticatedRequest`:

```typescript
describe('pause/resume routes set paused_reason correctly', () => {
  it('manual pause sets paused_reason="manual"', async () => {
    const { authenticatedRequest } = (globalThis as any).testUtils;
    // Create a job via internal route (or directly via createJob)
    const job = createJob({
      name: 'route-test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    await (
      await authenticatedRequest('post', `/api/internal/scheduler/jobs/${job.id}/pause`)
    ).expect(200);
    expect(getJob(job.id)!.paused_reason).toBe('manual');
  });

  it('resume clears paused_reason', async () => {
    const { authenticatedRequest } = (globalThis as any).testUtils;
    const job = createJob({
      name: 'route-test-2',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    await (
      await authenticatedRequest('post', `/api/internal/scheduler/jobs/${job.id}/resume`)
    ).expect(200);
    const j = getJob(job.id)!;
    expect(j.status).toBe('active');
    expect(j.paused_reason).toBeNull();
  });
});
```

- [ ] **Step 2: Run test, verify failure**

```bash
npx jest server/__tests__/regressions/scheduler-set-job-status.test.ts --runInBand
```

Expected: new tests FAIL (`setJobStatus(job.id, 'paused')` in route now throws because no reason).

- [ ] **Step 3: Update pause route**

Edit `server/routes/internal/scheduler.ts:109`:

```typescript
setJobStatus(job.id, 'paused', 'manual');
```

Resume route at `:127` is already correct (`setJobStatus(job.id, 'active')`).

- [ ] **Step 4: Run test, verify pass**

```bash
npx jest server/__tests__/regressions/scheduler-set-job-status.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/routes/internal/scheduler.ts server/__tests__/regressions/scheduler-set-job-status.test.ts
git commit -m "feat(scheduler): pause route records reason='manual'"
```

---

## Task 4: `countConsecutiveFailures` function

**Files:**

- Modify: `server/database/scheduler.ts`
- Create: `server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts`

- [ ] **Step 1: Write failing test**

Create `server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts`:

```typescript
import { jest } from '@jest/globals';

const { db } = await import('@server/database/connection');
const { createJob, createJobRun, updateJobRun, setJobStatus, countConsecutiveFailures } =
  await import('@server/database/scheduler');

describe('countConsecutiveFailures', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  function mkJob() {
    return createJob({
      name: 'fc-test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
  }

  function addRun(jobId: string, status: 'failed' | 'completed' | 'skipped') {
    const runId = createJobRun(jobId, 'running');
    updateJobRun(runId, status, undefined, status === 'failed' ? 'boom' : undefined);
  }

  it('returns 0 when there are no runs', () => {
    const job = mkJob();
    expect(countConsecutiveFailures(job.id)).toBe(0);
  });

  it('counts trailing failures only', () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(2);
  });

  it('any completed run resets the counter', () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'completed');
    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(1);
  });

  it('skipped runs are neutral (do not count, do not reset)', () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'skipped');
    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(2);
  });

  it('only counts failures after last_resumed_at', async () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'failed');
    addRun(job.id, 'failed');
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    await new Promise((r) => setTimeout(r, 1100));
    setJobStatus(job.id, 'active'); // bumps last_resumed_at
    expect(countConsecutiveFailures(job.id)).toBe(0);

    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(1);
  });
});
```

- [ ] **Step 2: Run test, verify failure**

```bash
npx jest server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts --runInBand
```

Expected: FAIL — `countConsecutiveFailures` is not exported.

- [ ] **Step 3: Implement `countConsecutiveFailures`**

Add to `server/database/scheduler.ts` (place after `getJobRuns`):

```typescript
/**
 * Count the number of failed runs since the most recent reset point.
 * Reset points: last successful (completed) run, or last_resumed_at.
 * 'skipped' runs are neutral — they neither count nor reset.
 */
export function countConsecutiveFailures(jobId: string): number {
  const job = db.prepare('SELECT last_resumed_at FROM scheduled_jobs WHERE id = ?').get(jobId) as
    | { last_resumed_at: string }
    | undefined;
  if (!job) return 0;

  // Pull all relevant runs since last_resumed_at, newest first.
  const rows = db
    .prepare(
      `SELECT status FROM job_runs
       WHERE job_id = ? AND fired_at >= ? AND status IN ('failed', 'completed')
       ORDER BY fired_at DESC`
    )
    .all(jobId, job.last_resumed_at) as Array<{ status: 'failed' | 'completed' }>;

  let count = 0;
  for (const r of rows) {
    if (r.status === 'completed') break;
    count++;
  }
  return count;
}
```

Note: the SQL excludes `'skipped'` and `'running'` entirely — only `failed`/`completed` matter for the walk-backward logic.

- [ ] **Step 4: Run test, verify pass**

```bash
npx jest server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts --runInBand
```

Expected: all 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/database/scheduler.ts server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts
git commit -m "feat(scheduler): countConsecutiveFailures with reset semantics"
```

---

## Task 5: `createJob` target_session validation

**Files:**

- Modify: `server/database/scheduler.ts:78-134`
- Create: `server/__tests__/regressions/scheduler-target-session-validation.test.ts`

- [ ] **Step 1: Write failing test**

Create `server/__tests__/regressions/scheduler-target-session-validation.test.ts`:

```typescript
import { jest } from '@jest/globals';

const { db } = await import('@server/database/connection');
const { createJob } = await import('@server/database/scheduler');

describe('createJob target_session validation', () => {
  const PROJECT = '/tmp/scheduler-validation-test';
  const APP_SESSION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const OTHER_PROJECT = '/tmp/scheduler-validation-other';

  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
    db.exec('DELETE FROM app_sessions');
    // Seed app_sessions: real provider columns — only app_session_id + project_path matter for validation
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, status)
       VALUES (?, ?, 'claude', 'active')`
    ).run(APP_SESSION, PROJECT);
  });

  it('rejects target_session mode without target_session_id', () => {
    expect(() =>
      createJob({
        name: 't',
        project_path: PROJECT,
        prompt: 'p',
        schedule_type: 'cron',
        cron_expr: '0 * * * *',
        execution_mode: 'target_session',
      })
    ).toThrow(/target_session_id is required/);
  });

  it('rejects target_session_id that does not exist', () => {
    expect(() =>
      createJob({
        name: 't',
        project_path: PROJECT,
        prompt: 'p',
        schedule_type: 'cron',
        cron_expr: '0 * * * *',
        execution_mode: 'target_session',
        target_session_id: 'no-such-id-0000-0000-0000-000000000000',
      })
    ).toThrow(/not found/);
  });

  it('rejects target_session_id that exists in a different project', () => {
    expect(() =>
      createJob({
        name: 't',
        project_path: OTHER_PROJECT,
        prompt: 'p',
        schedule_type: 'cron',
        cron_expr: '0 * * * *',
        execution_mode: 'target_session',
        target_session_id: APP_SESSION,
      })
    ).toThrow(/not found/);
  });

  it('accepts a valid target_session_id in the same project', () => {
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    expect(job.id).toBeDefined();
    expect(job.execution_mode).toBe('target_session');
  });

  it('does NOT validate target_session_id for sticky_session mode', () => {
    // sticky_session may have a NULL or non-existent initial id — both OK
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'sticky_session',
      target_session_id: 'fake-but-thats-ok',
    });
    expect(job.id).toBeDefined();
  });

  it('does NOT validate for new_session mode', () => {
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'new_session',
    });
    expect(job.id).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test, verify failure**

```bash
npx jest server/__tests__/regressions/scheduler-target-session-validation.test.ts --runInBand
```

Expected: validation tests FAIL (createJob currently accepts anything); valid case passes.

- [ ] **Step 3: Add validation to `createJob`**

In `server/database/scheduler.ts`, before the `db.prepare('INSERT INTO scheduled_jobs ...')` call inside `createJob` (after the schedule_type branch, before `INSERT`):

```typescript
// Validate target_session_id when in target_session mode (D5 from spec)
if (params.execution_mode === 'target_session') {
  if (!params.target_session_id) {
    throw new Error('target_session_id is required for target_session execution mode');
  }
  const exists = db
    .prepare('SELECT 1 FROM app_sessions WHERE app_session_id = ? AND project_path = ?')
    .get(params.target_session_id, params.project_path);
  if (!exists) {
    throw new Error(
      `target_session '${params.target_session_id}' not found in project '${params.project_path}'`
    );
  }
}
```

- [ ] **Step 4: Run test, verify pass**

```bash
npx jest server/__tests__/regressions/scheduler-target-session-validation.test.ts --runInBand
```

Expected: all 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/database/scheduler.ts server/__tests__/regressions/scheduler-target-session-validation.test.ts
git commit -m "feat(scheduler): validate target_session_id at creation time"
```

---

## Task 6: `updateJob` target_session validation

**Files:**

- Modify: `server/database/scheduler.ts:165-232`
- Modify: `server/__tests__/regressions/scheduler-target-session-validation.test.ts` (append tests)

- [ ] **Step 1: Append failing tests for update path**

Append to `server/__tests__/regressions/scheduler-target-session-validation.test.ts`:

```typescript
describe('updateJob target_session validation', () => {
  const PROJECT = '/tmp/scheduler-validation-test';
  const APP_SESSION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const APP_SESSION_2 = 'ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee';

  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
    db.exec('DELETE FROM app_sessions');
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, status)
       VALUES (?, ?, 'claude', 'active'), (?, ?, 'claude', 'active')`
    ).run(APP_SESSION, PROJECT, APP_SESSION_2, PROJECT);
  });

  it('rejects update that changes target_session_id to an invalid id', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    expect(() => updateJob(job.id, { target_session_id: 'no-such-id' })).toThrow(/not found/);
  });

  it('rejects switching execution_mode to target_session without valid id', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'new_session',
    });
    expect(() =>
      updateJob(job.id, { execution_mode: 'target_session', target_session_id: 'bogus' })
    ).toThrow(/not found/);
  });

  it('accepts update that points to another valid session', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    const updated = updateJob(job.id, { target_session_id: APP_SESSION_2 });
    expect(updated!.target_session_id).toBe(APP_SESSION_2);
  });

  it('does NOT revalidate if neither execution_mode nor target_session_id changes', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    // Even if we later delete the session, updating other fields should still work
    db.exec('DELETE FROM app_sessions');
    const updated = updateJob(job.id, { name: 'new-name' });
    expect(updated!.name).toBe('new-name');
  });
});
```

- [ ] **Step 2: Run test, verify failure**

```bash
npx jest server/__tests__/regressions/scheduler-target-session-validation.test.ts --runInBand
```

Expected: 3 of the 4 new tests FAIL (the "doesn't revalidate" one passes accidentally).

- [ ] **Step 3: Add validation to `updateJob`**

In `server/database/scheduler.ts:165-232`, near the top of `updateJob` (right after `if (!job) return null;`), insert:

```typescript
// Resolve the effective execution_mode + target_session_id after this update
const effectiveMode = params.execution_mode ?? job.execution_mode;
const targetIdChanged =
  params.target_session_id !== undefined && params.target_session_id !== job.target_session_id;
const modeChangedToTarget =
  params.execution_mode === 'target_session' && job.execution_mode !== 'target_session';

if (effectiveMode === 'target_session' && (targetIdChanged || modeChangedToTarget)) {
  const effectiveId = params.target_session_id ?? job.target_session_id;
  if (!effectiveId) {
    throw new Error('target_session_id is required for target_session execution mode');
  }
  const exists = db
    .prepare('SELECT 1 FROM app_sessions WHERE app_session_id = ? AND project_path = ?')
    .get(effectiveId, job.project_path);
  if (!exists) {
    throw new Error(`target_session '${effectiveId}' not found in project '${job.project_path}'`);
  }
}
```

- [ ] **Step 4: Run test, verify pass**

```bash
npx jest server/__tests__/regressions/scheduler-target-session-validation.test.ts --runInBand
```

Expected: all 10 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/database/scheduler.ts server/__tests__/regressions/scheduler-target-session-validation.test.ts
git commit -m "feat(scheduler): validate target_session_id on updateJob"
```

---

## Task 7: `listJobs` / `getJob` return last-run runtime fields

**Files:**

- Modify: `server/database/scheduler.ts` (`ScheduledJobWithHuman`, `enrichJob`, `listJobs`, `getJob`)
- Create: `server/__tests__/regressions/scheduler-list-runtime-fields.test.ts`

- [ ] **Step 1: Write failing test**

Create `server/__tests__/regressions/scheduler-list-runtime-fields.test.ts`:

```typescript
import { jest } from '@jest/globals';

const { db } = await import('@server/database/connection');
const { createJob, createJobRun, updateJobRun, listJobs, getJob } =
  await import('@server/database/scheduler');

describe('listJobs/getJob runtime fields', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('returns last_run_status=null when no runs exist', () => {
    const job = createJob({
      name: 'r',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    const fetched = getJob(job.id)!;
    expect(fetched.last_run_status).toBeNull();
    expect(fetched.last_run_at).toBeNull();
    expect(fetched.last_run_error).toBeNull();

    const list = listJobs('/tmp/x');
    expect(list[0].last_run_status).toBeNull();
  });

  it('returns the most-recent run fields', () => {
    const job = createJob({
      name: 'r',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    const r1 = createJobRun(job.id, 'running');
    updateJobRun(r1, 'completed', 'sess-1');
    const r2 = createJobRun(job.id, 'running');
    updateJobRun(r2, 'failed', undefined, 'kaboom');

    const fetched = getJob(job.id)!;
    expect(fetched.last_run_status).toBe('failed');
    expect(fetched.last_run_error).toBe('kaboom');
    expect(fetched.last_run_at).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test, verify failure**

```bash
npx jest server/__tests__/regressions/scheduler-list-runtime-fields.test.ts --runInBand
```

Expected: FAIL — `last_run_status` is `undefined` on the returned object.

- [ ] **Step 3: Extend `ScheduledJobWithHuman` interface**

In `server/database/scheduler.ts:49-58`, modify:

```typescript
export interface ScheduledJobWithHuman extends ScheduledJob {
  cron_human: string | null;
  last_run_status: RunStatus | null;
  last_run_at: string | null;
  last_run_error: string | null;
}
```

- [ ] **Step 4: Update `enrichJob` and DB read helpers**

The clean implementation: drop `enrichJob` and do the LEFT JOIN in SQL directly. Replace `getJob` and `listJobs`:

```typescript
const SELECT_JOB_WITH_RUNTIME = `
  SELECT
    j.*,
    (SELECT status      FROM job_runs WHERE job_id = j.id ORDER BY fired_at DESC LIMIT 1) AS last_run_status,
    (SELECT fired_at    FROM job_runs WHERE job_id = j.id ORDER BY fired_at DESC LIMIT 1) AS last_run_at,
    (SELECT error       FROM job_runs WHERE job_id = j.id ORDER BY fired_at DESC LIMIT 1) AS last_run_error
  FROM scheduled_jobs j
`;

function enrichJob(
  row: ScheduledJob & {
    last_run_status: RunStatus | null;
    last_run_at: string | null;
    last_run_error: string | null;
  }
): ScheduledJobWithHuman {
  return {
    ...row,
    cron_human: row.cron_expr ? cronToHuman(row.cron_expr) : null,
  };
}

export function getJob(id: string): ScheduledJobWithHuman | null {
  const row = db.prepare(`${SELECT_JOB_WITH_RUNTIME} WHERE j.id = ?`).get(id) as
    | (ScheduledJob & {
        last_run_status: RunStatus | null;
        last_run_at: string | null;
        last_run_error: string | null;
      })
    | undefined;
  return row ? enrichJob(row) : null;
}

export function listJobs(projectPath?: string): ScheduledJobWithHuman[] {
  const rows = projectPath
    ? (db
        .prepare(`${SELECT_JOB_WITH_RUNTIME} WHERE j.project_path = ? ORDER BY j.created_at DESC`)
        .all(projectPath) as Array<
        ScheduledJob & {
          last_run_status: RunStatus | null;
          last_run_at: string | null;
          last_run_error: string | null;
        }
      >)
    : (db.prepare(`${SELECT_JOB_WITH_RUNTIME} ORDER BY j.created_at DESC`).all() as Array<
        ScheduledJob & {
          last_run_status: RunStatus | null;
          last_run_at: string | null;
          last_run_error: string | null;
        }
      >);
  return rows.map(enrichJob);
}
```

Note: the subqueries use the existing `idx_job_runs_job ON job_runs(job_id, created_at)` index. SQLite picks `fired_at` ORDER without an explicit index, which is fine for small N — acceptable given typical scheduler scale.

- [ ] **Step 5: Run test, verify pass**

```bash
npx jest server/__tests__/regressions/scheduler-list-runtime-fields.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 6: Run all previous tests to verify no breakage**

```bash
npx jest server/__tests__/regressions/scheduler-set-job-status.test.ts \
       server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts \
       server/__tests__/regressions/scheduler-target-session-validation.test.ts \
       server/__tests__/regressions/scheduler-list-runtime-fields.test.ts \
       --runInBand
```

Expected: ALL PASS.

- [ ] **Step 7: Commit**

```bash
git add server/database/scheduler.ts server/__tests__/regressions/scheduler-list-runtime-fields.test.ts
git commit -m "feat(scheduler): listJobs/getJob include last-run runtime fields"
```

---

## Task 8: Wire auto-pause into `fireJob`

**Files:**

- Modify: `server/services/scheduler.ts:204-253`
- Modify: `server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts` (append integration test)

- [ ] **Step 1: Append failing test for auto-pause behavior**

Append to `server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts`:

```typescript
describe('auto-pause after 3 consecutive failures', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('sets status=paused, paused_reason=consecutive_failures after 3 failed runs', async () => {
    // We simulate the fire loop by directly inserting failed runs + invoking the
    // post-failure logic. The actual fireJob method calls send-message HTTP which is
    // out of scope for a unit test. Instead, assert the logic in countConsecutiveFailures
    // + setJobStatus combination works as fireJob will call it.
    const { getJob, setJobStatus, createJobRun, updateJobRun, countConsecutiveFailures } =
      await import('@server/database/scheduler');

    const job = createJob({
      name: 'autopause',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'new_session',
    });

    // Simulate 3 consecutive failures
    for (let i = 0; i < 3; i++) {
      const id = createJobRun(job.id, 'running');
      updateJobRun(id, 'failed', undefined, `fail #${i}`);
    }
    const failures = countConsecutiveFailures(job.id);
    expect(failures).toBe(3);

    // Caller (fireJob) decides to auto-pause
    if (failures >= 3) {
      setJobStatus(job.id, 'paused', 'consecutive_failures');
    }
    const after = getJob(job.id)!;
    expect(after.status).toBe('paused');
    expect(after.paused_reason).toBe('consecutive_failures');
  });

  it('does NOT pause if a completed run is interleaved', () => {
    const job = createJob({
      name: 'no-autopause',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    for (let i = 0; i < 2; i++) {
      const id = createJobRun(job.id, 'running');
      updateJobRun(id, 'failed', undefined, `fail #${i}`);
    }
    const okRun = createJobRun(job.id, 'running');
    updateJobRun(okRun, 'completed', 'sess-x');
    const id2 = createJobRun(job.id, 'running');
    updateJobRun(id2, 'failed', undefined, 'fail again');

    expect(countConsecutiveFailures(job.id)).toBe(1);
  });
});
```

- [ ] **Step 2: Run test, verify it currently PASSES (it's testing pre-existing functions)**

```bash
npx jest server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts --runInBand
```

Expected: PASS (validates the building blocks). The real wiring happens in fireJob below.

- [ ] **Step 3: Read current `fireJob` and update**

Read `server/services/scheduler.ts:204-253`. Update the imports at the top of the file:

```typescript
import {
  countConsecutiveFailures,
  createJobRun,
  // ... existing imports
  setJobStatus,
  // ...
} from '@server/database/scheduler';
```

Add a constant near the top of the file (after imports):

```typescript
const FAILURE_THRESHOLD = 3;
```

Replace the catch block at `server/services/scheduler.ts:247-251`:

```typescript
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      updateJobRun(runId, 'failed', undefined, errorMsg);
      log.error('job fire failed', { jobId: job.id, name: job.name, error: errorMsg });

      // Auto-pause after N consecutive failures (spec D2/D3)
      try {
        const failures = countConsecutiveFailures(job.id);
        if (failures >= FAILURE_THRESHOLD) {
          setJobStatus(job.id, 'paused', 'consecutive_failures');
          log.warn('job auto-paused after consecutive failures', {
            jobId: job.id,
            name: job.name,
            failures,
            threshold: FAILURE_THRESHOLD,
          });
        }
      } catch (pauseErr) {
        // Never let auto-pause failure mask the original error
        log.error('auto-pause logic failed', { jobId: job.id, err: pauseErr });
      }

      throw err;
    }
```

- [ ] **Step 4: Verify all scheduler regression tests still pass**

The unit tests in Steps 1-3 (`countConsecutiveFailures` + `setJobStatus`) are the authoritative coverage for the auto-pause logic. The `fireJob` wiring is a 4-line glue change — its correctness is verified by manual smoke in Task 11 Step 4. No additional integration test is added here.

- [ ] **Step 5: Run all scheduler regression tests**

```bash
npx jest server/__tests__/regressions/scheduler- --runInBand
```

Expected: ALL PASS.

- [ ] **Step 6: Restart dev server and manually verify with the actual scheduler**

```bash
npm run dev:stop && npm run dev:start && sleep 3 && tail -50 .claude-code-ui/dev-server.log
```

Verify: server starts cleanly.

- [ ] **Step 7: Commit**

```bash
git add server/services/scheduler.ts server/__tests__/regressions/scheduler-consecutive-failure-pause.test.ts
git commit -m "feat(scheduler): auto-pause job after 3 consecutive failures"
```

---

## Task 9: Frontend type updates

**Files:**

- Modify: `src/hooks/useSchedulerJobs.ts:10-31`

- [ ] **Step 1: Update `SchedulerJob` interface**

Edit `src/hooks/useSchedulerJobs.ts:10-31`. Add new fields:

```typescript
export interface SchedulerJob {
  id: string;
  name: string;
  project_path: string;
  prompt: string;
  schedule_type: 'cron' | 'one_shot';
  cron_expr: string | null;
  cron_human: string | null;
  next_fire_time: string | null;
  execution_mode: 'new_session' | 'sticky_session' | 'target_session';
  target_session_id: string | null;
  target_session_summary?: string;
  model: string;
  permission_mode: string;
  status: 'active' | 'paused' | 'completed';
  paused_reason: 'manual' | 'consecutive_failures' | null; // NEW
  last_resumed_at: string; // NEW
  last_run_status: 'running' | 'completed' | 'failed' | 'skipped' | null; // NEW
  last_run_at: string | null; // NEW
  last_run_error: string | null; // NEW
  skip_if_running: boolean;
  expires_at: string | null;
  max_runs: number | null;
  run_count: number;
  created_at: string;
  updated_at: string;
}
```

- [ ] **Step 2: Run typecheck**

```bash
npm run typecheck
```

Expected: PASS (FloatingScheduler.tsx may emit warnings about unread new fields — acceptable since Task 10 consumes them).

- [ ] **Step 3: Commit**

```bash
git add src/hooks/useSchedulerJobs.ts
git commit -m "feat(scheduler): extend SchedulerJob type with paused_reason and runtime fields"
```

---

## Task 10: Frontend status visualization

**Files:**

- Modify: `src/components/FloatingScheduler.tsx:65-69` (statusDot) and `:203-258` (job row rendering)

- [ ] **Step 1: Read current job-row markup**

Read `src/components/FloatingScheduler.tsx:203-258` to confirm structure.

- [ ] **Step 2: Add a helper for the status dot color**

Replace the static `statusDot` object at lines 65-69 with a function. Below the `runStatusIcon` block, add:

```typescript
function getStatusDotClass(job: SchedulerJob): string {
  if (job.status === 'paused' && job.paused_reason === 'consecutive_failures') {
    return 'bg-red-500';
  }
  if (job.status === 'active' && job.last_run_status === 'failed') {
    return 'bg-orange-500';
  }
  if (job.status === 'paused') return 'bg-yellow-500';
  if (job.status === 'completed') return 'bg-gray-400';
  return 'bg-green-500'; // active + healthy
}
```

Delete the old `statusDot` const.

- [ ] **Step 3: Replace status-dot usage in `SchedulerJobRow`**

Find the line at ~209:

```typescript
<span
  className={`w-2 h-2 rounded-full shrink-0 ${statusDot[job.status] ?? 'bg-gray-400'}`}
/>
```

Replace with (and add a tooltip wrapper):

```typescript
<Tooltip
  content={
    job.status === 'paused' && job.paused_reason === 'consecutive_failures'
      ? t('scheduler.autoPausedTip', 'Auto-paused after 3 consecutive failures. Resume to retry.')
      : job.status === 'active' && job.last_run_status === 'failed'
        ? `${t('scheduler.lastRunFailed', 'Last run failed')}: ${job.last_run_error?.slice(0, 200) ?? ''}`
        : ''
  }
  position="bottom"
  delay={200}
>
  <span
    className={`w-2 h-2 rounded-full shrink-0 ${getStatusDotClass(job)}`}
  />
</Tooltip>
```

(If the empty-content case causes the Tooltip to render an empty bubble, wrap the `<span>` directly without Tooltip when content is empty — verify visually.)

- [ ] **Step 4: Add a status label badge in the second info row**

In the info row at line 245-257, after the existing schedule info, append:

```typescript
{job.status === 'paused' && job.paused_reason === 'consecutive_failures' && (
  <span className="text-red-500 font-medium">
    ⚠ {t('scheduler.autoPaused', 'Auto-paused (failures)')}
  </span>
)}
{job.status === 'active' && job.last_run_status === 'failed' && (
  <span className="text-orange-500" title={job.last_run_error ?? ''}>
    {t('scheduler.lastRunFailed', 'Last run failed')}
  </span>
)}
```

- [ ] **Step 5: Verify visually in browser**

```bash
npm run dev:status  # confirm dev server is up
```

Use `agent-browser` skill (per AGENT.md) to load the scheduler panel. Trigger:

- A target_session job pointing to a deleted session, wait for 3 fires → expect red dot + "⚠ Auto-paused (failures)".
- Manually click resume → expect green dot.

If interactive trigger is too involved, fall back to direct DB seeding:

```bash
sqlite3 server/database/auth.db "
  UPDATE scheduled_jobs SET status='paused', paused_reason='consecutive_failures'
    WHERE id = (SELECT id FROM scheduled_jobs LIMIT 1);
"
```

Refresh the panel and screenshot the result.

- [ ] **Step 6: Run frontend typecheck + lint**

```bash
npm run check
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/FloatingScheduler.tsx
git commit -m "feat(scheduler): UI status indicators for auto-paused and last-run-failed"
```

---

## Task 11: Full verification + summary

- [ ] **Step 1: Run full quality checks**

```bash
npm run check
```

Expected: PASS.

- [ ] **Step 2: Run all scheduler-related tests**

```bash
npx jest server/__tests__/regressions/scheduler- --runInBand
```

Expected: all green.

- [ ] **Step 3: Restart dev server, smoke test**

```bash
npm run dev:stop && npm run dev:start && sleep 3 && curl -s http://localhost:$(node -e 'console.log(JSON.parse(require("fs").readFileSync(".claude-code-ui/dev-server.json","utf8")).port)')/api/health
```

Expected: 200 + `{"status":"ok"}` or similar.

- [ ] **Step 4: Manual end-to-end (browser)**

Using `agent-browser` skill, run through:

1. Create a scheduled job in `target_session` mode with a real session → success
2. Create the same with a fake session id → 400 with error message visible in UI / toast
3. Force three consecutive failures (via DB seed or by deleting the session after creation, then waiting for cron) → red dot, "Auto-paused" label
4. Click resume → returns to green

- [ ] **Step 5: Final summary commit (if any docs/snapshots changed)**

```bash
git status
# if any tracked changes: git add ... && git commit -m "chore(scheduler): final cleanup"
```

- [ ] **Step 6: Report back to user**

Summary: branches `feature/scheduler-target-errors` ready. All regression tests green. Manual smoke pass. Awaiting user merge approval (per CLAUDE.md).

---

## Self-review checklist (run after completing all tasks)

- [ ] Each spec section maps to at least one task (D1–D7 covered)
- [ ] No "TBD" / "TODO" / placeholder phrases in any task
- [ ] All function signatures consistent across tasks (e.g., `setJobStatus(id, status, reason?)` used the same everywhere)
- [ ] Every code-introducing step has actual code, not prose
- [ ] Frontend type updates (Task 9) match backend response shape (Task 7)
- [ ] No call-site of `setJobStatus(_, 'paused')` left without explicit reason
