import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import express from 'express';

import { appSessionDb } from '@server/database/app-sessions';
import { db } from '@server/database/connection';
import { harnessDb, normalizeCompletionPayload } from '@server/harness/database/harness-db';
import { queryObservability } from '@server/harness/observability/query-router';
import { getSessionOrchestrator } from '@server/services/session-orchestrator';
import { scrubbedGitEnv } from '@server/utils/git-env';
import { createLogger } from '@server/utils/logger';

import type { PermissionPolicy } from '@server/domain/session/permission-policy';
import type {
  Criterion,
  CriterionRunResult,
  DependencyEntityType,
  FeatureStatus,
  HarnessAnalyticsGroupBy,
  HarnessEventType,
  HarnessMetricsAggregate,
  HarnessSessionStatus,
  Recommendation,
  ReportType,
} from '@shared/types/harness';
import type { Request, Response, Router, NextFunction } from 'express';

const log = createLogger(import.meta.url);

const VALID_REPORT_TYPES = new Set(['completion', 'evaluation', 'validation']);
const VALID_RECOMMENDATIONS = new Set(['approve', 'require_fix', 'human_review']);
const VALID_FEATURE_STATUSES = new Set([
  'pending',
  'in_progress',
  'completed',
  'blocked',
  'skipped',
]);
const VALID_EVENT_TYPES = new Set<HarnessEventType>([
  'feature_list_created',
  'generator_started',
  'completion_submitted',
  'partial_completion_submitted',
  'evaluator_started',
  'evaluation_submitted',
  'validator_started',
  'validation_submitted',
  'iteration_requested',
  'approved',
  'session_timeout',
  'dependency_added',
  'dependency_resolved',
  'auto_heal_triggered',
  'max_iterations_reached',
  'evaluator_handoff_stale',
  'planner_orphaned',
  'completion_after_delete',
]);
const VALID_ANALYTICS_GROUP_BY = new Set<HarnessAnalyticsGroupBy>(['session', 'day', 'week']);

/**
 * F-D2 (Sprint 4): canonical Generator role brief template mirrored from
 * `mcp-server/harness_tools.py:create_generator`. Auto-dispatched
 * Generators need the same role priming as human-dispatched ones; the
 * parity test
 * `mcp-server/test_harness_tools.py::test_generator_brief_parity_keywords_exist`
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

/**
 * F-D2 (Sprint 4): extract the "Mandatory Discipline" section from the
 * canonical `server/harness/roles/generator.md` so the auto-dispatched
 * envelope tracks edits to the role doc automatically. Falls back to
 * an empty string on any read/parse failure — the inline
 * `GENERATOR_ROLE_BRIEF` always ships as a guaranteed floor.
 */
function readGeneratorMandatoryDiscipline(): string {
  try {
    const rolePath = path.resolve(process.cwd(), 'server/harness/roles/generator.md');
    const raw = fs.readFileSync(rolePath, 'utf-8');
    // Capture the heading line + body up to (but not including) the next
    // same-or-higher-level Markdown heading. The canonical doc uses `###`
    // for "Mandatory Discipline", so the lookahead matches `## ` / `### `.
    const match = raw.match(/##+\s*Mandatory Discipline[\s\S]*?(?=\n##+\s|\n# |$)/);
    return match ? match[0].trim() : '';
  } catch (err) {
    log.warn('could not read generator.md for envelope conventions', { err });
    return '';
  }
}

interface HarnessDependencies {
  localhostOnly: (req: Request, res: Response, next: NextFunction) => void;
}

/**
 * PGE F-I4: compare dev server's running commit against a worktree's current
 * HEAD. Used both by GET /harness/dev-server-info and by the Evaluator
 * stale-source audit issue injected in POST /harness/reports.
 *
 * Returns null if dev-server.json is missing for the worktree (no running dev
 * server to compare against) — callers treat this as "drift unknown, do not
 * inject an audit issue". Returns commitsBehind=0 when the commits match;
 * commitsBehind=null when the count cannot be derived (e.g. server commit is
 * unreachable from HEAD because the user force-rebased).
 */
function readDevServerDrift(projectPath: string | null | undefined): {
  serverCommit: string | null;
  branchHead: string | null;
  commitsBehind: number | null;
  projectPath: string;
} | null {
  const resolvedPath = (projectPath && projectPath.trim()) || process.cwd();
  const stateFile = path.join(resolvedPath, '.claude-code-ui', 'dev-server.json');
  if (!fs.existsSync(stateFile)) {
    return null;
  }

  let serverCommit: string | null = null;
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      server?: { headCommit?: string | null; commitSha?: string | null };
    };
    serverCommit = raw.server?.headCommit ?? raw.server?.commitSha ?? null;
    if (typeof serverCommit === 'string') {
      serverCommit = serverCommit.trim() || null;
    }
  } catch {
    serverCommit = null;
  }

  const gitEnv: NodeJS.ProcessEnv = { ...process.env };
  // git env vars from a caller (e.g. husky pre-commit) would override `cwd`
  // and return the outer repo's HEAD instead of the worktree's. Strip them.
  delete gitEnv.GIT_DIR;
  delete gitEnv.GIT_WORK_TREE;
  delete gitEnv.GIT_INDEX_FILE;
  delete gitEnv.GIT_OBJECT_DIRECTORY;
  delete gitEnv.GIT_COMMON_DIR;
  gitEnv.GIT_OPTIONAL_LOCKS = '0';
  let branchHead: string | null = null;
  try {
    branchHead = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      cwd: resolvedPath,
      encoding: 'utf-8',
      env: gitEnv,
    }).trim();
  } catch {
    branchHead = null;
  }

  let commitsBehind: number | null = null;
  if (serverCommit && branchHead) {
    if (serverCommit === branchHead) {
      commitsBehind = 0;
    } else {
      try {
        const range = `${serverCommit}..HEAD`;
        const out = execFileSync('git', ['rev-list', '--count', range], {
          cwd: resolvedPath,
          encoding: 'utf-8',
          env: gitEnv,
        }).trim();
        const n = Number.parseInt(out, 10);
        commitsBehind = Number.isFinite(n) ? n : null;
      } catch {
        commitsBehind = null;
      }
    }
  }

  return {
    serverCommit,
    branchHead,
    commitsBehind,
    projectPath: resolvedPath,
  };
}

/**
 * PGE F-I8: notify the Planner that owns `featureListId` about feature items
 * that just became dispatchable. Called after an evaluation report with
 * `recommendation=approve` is persisted. Honours the FL's
 * `auto_dispatch_notify` flag, dedupes across the FL's completed items, and
 * never throws — failures are logged only.
 *
 * Exported so regression tests can drive it in-process without a real HTTP
 * round-trip (the fetch call inside is spied via `jest.spyOn(global, 'fetch')`).
 */
export async function notifyPlannerOfUnblockedItems(featureListId: string): Promise<void> {
  if (!harnessDb.getAutoDispatchNotify(featureListId)) {
    log.debug('auto_dispatch_notify disabled; skipping unblock notification', {
      featureListId,
    });
    return;
  }

  const fl = harnessDb.getFeatureList(featureListId);
  if (!fl) {
    log.debug('FL not found when computing unblock notification', { featureListId });
    return;
  }

  const completedItems = fl.items.filter((i) => i.status === 'completed');
  if (completedItems.length === 0) return;

  const unlockedById = new Map<string, { id: string; name: string }>();
  for (const item of completedItems) {
    let unblocked: Array<{ id: string; name: string }>;
    try {
      const rows = harnessDb.findUnblockedFeatures(featureListId, item.id);
      unblocked = rows.map((r) => ({ id: r.id, name: r.name }));
    } catch (err) {
      log.warn('findUnblockedFeatures failed for trigger item', {
        featureListId,
        triggerItemId: item.id,
        err,
      });
      continue;
    }
    for (const u of unblocked) {
      if (!unlockedById.has(u.id)) unlockedById.set(u.id, u);
    }
  }

  if (unlockedById.size === 0) {
    log.debug('no items became dispatchable on FL approval', { featureListId });
    return;
  }

  const plannerSession = appSessionDb.getAppSession(fl.sessionId);
  if (!plannerSession?.project_path) {
    log.warn('cannot notify planner: no planner project_path available', {
      featureListId,
      plannerSessionId: fl.sessionId,
    });
    return;
  }

  const idList = [...unlockedById.values()].map((u) => u.id);
  const message = `Dependency satisfied → ready to dispatch: ${idList.join(', ')}`;
  try {
    await getSessionOrchestrator().sendMessage(fl.sessionId, {
      projectPath: plannerSession.project_path,
      message,
    });
    log.info('notified planner of unblocked items', {
      featureListId,
      plannerSessionId: fl.sessionId,
      unlockedItemIds: idList,
    });
  } catch (err) {
    log.warn('planner unblock notification failed', {
      featureListId,
      plannerSessionId: fl.sessionId,
      err,
    });
  }
}

/**
 * PGE Plan C (2026-06-04 notify-deadlock fix): notify the Planner that owns
 * `featureListId` after a Generator's `report_gen` (completion) is persisted.
 * Modeled after `notifyPlannerOfUnblockedItems` above: it reads the FL row,
 * looks up the Planner's `app_session.project_path`, and invokes
 * `getSessionOrchestrator().sendMessage(plannerSid, { projectPath, message })`.
 *
 * Why server-side: Plans A and B fix the SDK-side root cause where a stale
 * `activeSessions.input` Pushable left over from a reaped persistent query
 * silently swallows the Generator's own client-side `send_msg`. This Plan C
 * notification is the defensive outer layer — even if the Generator's
 * `send_msg` is dropped (or its session is reaped before it fires), the
 * harness itself advances the Planner so the PGE pipeline never deadlocks.
 *
 * Exported so the regression test
 * `harness-report-gen-notifies-planner.test.ts` can drive it in-process with
 * a mocked session-orchestrator (the test-server process is unaffected by
 * the module mock, so direct invocation is the only meaningful contract
 * check).
 *
 * Never throws — failures are logged and swallowed so the report_gen route
 * handler's response is never rolled back.
 */
export async function notifyPlannerOfCompletion(input: {
  featureListId: string;
  generatorSessionId: string;
  reportSummary?: string;
  eventId?: number | null;
}): Promise<void> {
  const { featureListId, generatorSessionId, reportSummary, eventId } = input;

  const fl = harnessDb.getFeatureList(featureListId);
  if (!fl) {
    log.debug('FL not found when notifying planner of completion', { featureListId });
    return;
  }

  const plannerSession = appSessionDb.getAppSession(fl.sessionId);
  if (!plannerSession?.project_path) {
    log.warn('cannot notify planner of completion: no planner project_path available', {
      featureListId,
      plannerSessionId: fl.sessionId,
    });
    return;
  }

  const summaryLine =
    reportSummary && reportSummary.trim().length > 0 ? ` — ${reportSummary.trim()}` : '';
  // Task 5: append the `completion_submitted` event id as the LAST line so the
  // Planner can dedupe between this server-side notify and the Generator's own
  // client-side send_msg (both fire on the same completion). Tail-line parse on
  // the Planner side is reliable because the line is always last and always in
  // the literal form `(event_id=<int>)`.
  const eventIdLine = typeof eventId === 'number' ? `\n(event_id=${eventId})` : '';
  const message =
    `Generator ${generatorSessionId} submitted completion report for ${featureListId}${summaryLine}. ` +
    `Please review (server-side notify; original Generator send_msg may have been dropped by SDK idle reap).` +
    eventIdLine;

  try {
    await getSessionOrchestrator().sendMessage(fl.sessionId, {
      projectPath: plannerSession.project_path,
      message,
    });
    log.info('notified planner of generator completion', {
      featureListId,
      plannerSessionId: fl.sessionId,
      generatorSessionId,
      eventId: eventId ?? null,
    });
  } catch (err) {
    log.warn('planner completion notification failed', {
      featureListId,
      plannerSessionId: fl.sessionId,
      generatorSessionId,
      err,
    });
  }
}

/**
 * F-I8-2: dispatch a Generator session for an auto-dispatch eligible feature
 * item. Posts to the same `/api/internal/sessions/create` endpoint that the
 * MCP `new_generator` tool drives, with a role-tagged initial message built
 * from the feature item's `dispatch_brief`. Returns the new session ID
 * on success; throws on HTTP error so the caller can fall back to notify-only.
 *
 * F-D2 (Sprint 4): the envelope now mirrors the Python `create_generator`
 * brief shape — 4 sections (Conventions / Role Brief / Fix Context /
 * Task) — so auto-dispatched Generators get the same role priming as
 * human-dispatched ones. Parity is pinned by
 * `mcp-server/test_harness_tools.py::test_generator_brief_parity_keywords_exist`
 * and the regression
 * `server/__tests__/regressions/harness-auto-dispatch-envelope.test.ts`.
 */
export async function dispatchAutoGenerator(input: {
  featureListId: string;
  featureItemId: string;
  brief: string;
  parentSessionId: string;
  projectPath: string;
}): Promise<string | null> {
  // F-D2: enrich envelope with conventions + role-brief + fix-context + dispatch brief
  const item = harnessDb.getFeatureItemFull(input.featureItemId);
  const scopeFiles: string[] = Array.isArray(item?.scope_files) ? item!.scope_files! : [];
  const itemBrief: string = item?.brief ?? '';

  const conventions = readGeneratorMandatoryDiscipline() || GENERATOR_ROLE_BRIEF;
  const fixContext = [
    `Feature item: ${input.featureItemId}`,
    `Feature list: ${input.featureListId}`,
    itemBrief ? `Feature brief: ${itemBrief}` : null,
    scopeFiles.length
      ? `Scope files (modify ONLY these):\n${scopeFiles.map((f) => `  - ${f}`).join('\n')}`
      : `Scope files: (none declared on feature item — fall back to dispatch brief contents)`,
  ]
    .filter(Boolean)
    .join('\n');
  const dispatchBriefSection = `Dispatch brief (from feature_items.dispatch_brief):\n${input.brief}`;

  const initialMessage = [
    '<role>generator</role>',
    `<feature-list>${input.featureListId}</feature-list>`,
    `<assigned-items>${input.featureItemId}</assigned-items>`,
    '## Conventions',
    conventions,
    '## Role Brief',
    GENERATOR_ROLE_BRIEF,
    '## Fix Context',
    fixContext,
    '## Task',
    dispatchBriefSection,
  ].join('\n\n');

  // F-D3 (Sprint 4): wire the auto-dispatched Generator back to its Planner
  // so the spawned session can `send_msg` to the right parent and the UI
  // nests the new spawn under the parent. `linkedSessionIds` always
  // includes the Planner (when present) so cross-session knowledge sharing
  // works; `parentAppSessionId` mirrors what human-spawned Generators get.
  const linkedSessionIds: string[] = input.parentSessionId ? [input.parentSessionId] : [];
  const requestBody: Record<string, unknown> = {
    projectPath: input.projectPath,
    message: initialMessage,
    model: 'claude-opus-4-7',
    permissionPolicy: { mode: 'bypass_all' },
    fromProjectPath: input.projectPath,
    linkedSessionIds,
  };
  if (input.parentSessionId) {
    requestBody.parentAppSessionId = input.parentSessionId;
  }
  const result = await getSessionOrchestrator().createSession({
    projectPath: requestBody.projectPath as string,
    message: requestBody.message as string,
    model: requestBody.model as string,
    permissionPolicy: requestBody.permissionPolicy as PermissionPolicy,
    fromProjectPath: requestBody.fromProjectPath as string,
    linkedSessionIds: requestBody.linkedSessionIds as string[],
    parentSessionId: requestBody.parentAppSessionId as string | undefined,
  });
  log.info('auto-dispatched generator', {
    featureListId: input.featureListId,
    featureItemId: input.featureItemId,
    sessionId: result.appSessionId,
  });
  return result.appSessionId;
}

/**
 * F-D3 (Sprint 4): given an item that just resolved (status=completed +
 * dependency resolution applied), find unblocked dependents flagged for
 * `auto_dispatch` and dispatch each at most once per cycle. Designed to
 * be called from both the per-item evaluation approve path AND any
 * future FL-level path; the in-cycle dedupe Set keeps them safe to
 * combine.
 *
 * Per-item dispatch failures fall back silently to notify-only (Sprint 2
 * F-I8) — the Planner can still see and dispatch the candidate manually.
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
      log.debug('auto-dispatch skip: already dispatched this cycle', {
        featureItemId: c.featureId,
        featureListId,
      });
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

/**
 * MI-010 (V2 release blockers): FL-level analogue of
 * `dispatchAutoForResolvedItem`. Triggered when an entire feature list is
 * approved/resolved as a dependency target. Auto-dispatch candidates whose
 * source is itself an FL are computed by `computeAutoDispatchCandidates`
 * (which already targets the first pending item of the source FL); this
 * helper resolves the owning FL for each candidate and routes to
 * `dispatchAutoGenerator`.
 */
export async function dispatchAutoForResolvedFeatureList(resolvedFlId: string): Promise<void> {
  const { computeAutoDispatchCandidates, claimAutoDispatch } =
    await import('@server/harness/auto-dispatch');
  const candidates = computeAutoDispatchCandidates({ resolvedFeatureId: resolvedFlId });
  for (const cand of candidates) {
    if (!claimAutoDispatch(cand.featureId)) {
      log.debug('auto-dispatch skip: already dispatched this cycle', {
        featureItemId: cand.featureId,
      });
      continue;
    }
    const ownerRow = db
      .prepare('SELECT feature_list_id FROM feature_items WHERE id = ? AND deleted_at IS NULL')
      .get(cand.featureId) as { feature_list_id: string } | undefined;
    if (!ownerRow) continue;
    const fl = harnessDb.getFeatureList(ownerRow.feature_list_id);
    if (!fl) continue;
    try {
      await dispatchAutoGenerator({
        featureListId: fl.id,
        featureItemId: cand.featureId,
        brief: cand.dispatchBrief,
        parentSessionId: fl.sessionId ?? '',
        projectPath: fl.projectPath ?? '',
      });
    } catch (dispatchErr) {
      log.warn(
        `auto-dispatch failed for ${cand.featureId}: ${String(dispatchErr)} — falling back to notify-only`,
        { featureListId: fl.id, featureItemId: cand.featureId }
      );
    }
  }
}

/**
 * PGE F-I7: scrubbed git env for sandboxed subprocesses.
 *
 * The canonical implementation lives in `server/utils/git-env.ts`
 * (Sprint 4 F-U1 consolidation). This module imports it from there so
 * routes / sub-worktree / tests all share a single source of truth.
 * Without scrubbing, every `git diff` we run from a tmpdir fixture
 * would resolve against the outer repo, producing wildly wrong results
 * — and on F-I4 it once stomped on the outer repo's README. See
 * harness-dev-server-stale.test.ts for the original incident.
 */

/**
 * PGE F-I7: execute a `vc-*` validation criterion in the FL worktree.
 *
 * Per spec §I7, each criterion is dispatched by type:
 *   - automated + cmd: run `cmd` via `bash -c` inside the worktree with a
 *     5-minute timeout. Exit code 0 → pass; anything else → fail. We do NOT
 *     attempt to namespace the filesystem (no firejail/bubblewrap — those
 *     aren't reliably present on macOS dev boxes), but we DO scrub the git
 *     env so a fixture run can't escape into the outer repo.
 *   - automated + diff_filter='scope_files': expand to
 *     `git diff <merge_base>..HEAD --name-only` and check that every changed
 *     file is in FL.scopeFiles. Any file outside that set → fail.
 *   - behavioral (no executable hook): skip — Planner / human reviewer must
 *     judge.
 *   - automated without cmd or diff_filter: skip (no executable definition).
 *
 * Returns a `CriterionRunResult` with status/evidence/durationMs. Never
 * throws — execution errors are surfaced as `status='fail'` with the error
 * captured in `evidence`. Output is truncated to ~2KB so a chatty test
 * runner can't blow up the response body.
 */
function runCriterion(criterion: Criterion, projectPath: string): CriterionRunResult {
  const startedAt = Date.now();
  const declaredType = criterion.type ?? 'unknown';

  const finish = (
    status: CriterionRunResult['status'],
    evidence: string,
    type?: CriterionRunResult['type']
  ): CriterionRunResult => {
    const trimmed = evidence.length > 2048 ? `${evidence.slice(0, 2048)}…[truncated]` : evidence;
    return {
      criterionId: criterion.id,
      type: type ?? declaredType,
      status,
      evidence: trimmed,
      durationMs: Date.now() - startedAt,
    };
  };

  if (declaredType === 'behavioral') {
    return finish('skip', 'behavioral criterion — human / Planner review required', 'behavioral');
  }

  if (criterion.cmd && typeof criterion.cmd === 'string' && criterion.cmd.trim()) {
    try {
      const result = spawnSync('bash', ['-c', criterion.cmd], {
        cwd: projectPath,
        env: scrubbedGitEnv(),
        encoding: 'utf-8',
        timeout: 5 * 60 * 1000,
        maxBuffer: 4 * 1024 * 1024,
      });
      if (result.error && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
        return finish('fail', `cmd timed out after 5 minutes: ${criterion.cmd}`, 'automated');
      }
      if (result.error) {
        return finish('fail', `cmd spawn failed: ${(result.error as Error).message}`, 'automated');
      }
      const exitCode = result.status ?? -1;
      const stdoutPart = (result.stdout || '').toString();
      const stderrPart = (result.stderr || '').toString();
      const evidence =
        `exit=${exitCode}\n` +
        `cmd: ${criterion.cmd}\n` +
        (stdoutPart ? `--- stdout ---\n${stdoutPart}\n` : '') +
        (stderrPart ? `--- stderr ---\n${stderrPart}\n` : '');
      return finish(exitCode === 0 ? 'pass' : 'fail', evidence.trim(), 'automated');
    } catch (err) {
      return finish('fail', `cmd execution threw: ${(err as Error).message}`, 'automated');
    }
  }

  if (
    criterion.diffFilter &&
    typeof criterion.diffFilter === 'string' &&
    criterion.diffFilter.trim()
  ) {
    return runDiffFilterCriterion(criterion, projectPath, finish);
  }

  return finish(
    'skip',
    'automated criterion missing both `cmd` and `diffFilter` — nothing to execute',
    declaredType === 'automated' ? 'automated' : declaredType
  );
}

/**
 * PGE F-I7 helper: evaluate the `diff_filter` family of criteria.
 *
 * The only built-in filter in this sprint is `scope_files`. It computes
 * `git merge-base main HEAD` then `git diff <merge_base>..HEAD --name-only`
 * and asserts every changed file ∈ FL.scopeFiles. The FL's scope_files are
 * fetched from the route layer and stashed onto the criterion via a sidecar
 * property `_scopeFiles` (assigned by the route before calling runCriterion).
 *
 * `scopeFiles=null|[]` is treated as "no boundary defined" — pass with a
 * skip-like evidence message rather than fail, because a no-scope FL has
 * nothing to compare against.
 */
function runDiffFilterCriterion(
  criterion: Criterion & { _scopeFiles?: string[] | null },
  projectPath: string,
  finish: (
    status: CriterionRunResult['status'],
    evidence: string,
    type?: CriterionRunResult['type']
  ) => CriterionRunResult
): CriterionRunResult {
  const filter = criterion.diffFilter ?? '';
  if (filter !== 'scope_files') {
    return finish(
      'skip',
      `unknown diff_filter '${filter}' (only 'scope_files' is implemented in this sprint)`,
      'automated'
    );
  }

  const scopeFiles = criterion._scopeFiles ?? null;
  if (!scopeFiles || scopeFiles.length === 0) {
    return finish(
      'skip',
      'diff_filter=scope_files: FL has no scope_files defined — nothing to compare against',
      'automated'
    );
  }

  const env = scrubbedGitEnv();

  let mergeBase: string;
  try {
    mergeBase = execFileSync('git', ['merge-base', 'main', 'HEAD'], {
      cwd: projectPath,
      env,
      encoding: 'utf-8',
    }).trim();
  } catch (err) {
    return finish(
      'fail',
      `diff_filter=scope_files: git merge-base main HEAD failed: ${(err as Error).message}`,
      'automated'
    );
  }

  let diffOutput: string;
  try {
    diffOutput = execFileSync('git', ['diff', `${mergeBase}..HEAD`, '--name-only'], {
      cwd: projectPath,
      env,
      encoding: 'utf-8',
    });
  } catch (err) {
    return finish(
      'fail',
      `diff_filter=scope_files: git diff failed: ${(err as Error).message}`,
      'automated'
    );
  }

  const changed = diffOutput
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const allowed = new Set(scopeFiles.map((p) => path.posix.normalize(p.replace(/\\/g, '/'))));
  const outOfScope = changed.filter(
    (file) => !allowed.has(path.posix.normalize(file.replace(/\\/g, '/')))
  );

  if (outOfScope.length === 0) {
    const evidence =
      `merge_base=${mergeBase}\n` +
      `changed files: ${changed.length}\n` +
      (changed.length > 0 ? changed.map((f) => `  + ${f}`).join('\n') : '  (none)');
    return finish('pass', evidence.trim(), 'automated');
  }

  const evidence =
    `merge_base=${mergeBase}\n` +
    `changed files: ${changed.length}\n` +
    `out-of-scope files: ${outOfScope.length}\n` +
    outOfScope.map((f) => `  ✗ ${f}`).join('\n');
  return finish('fail', evidence.trim(), 'automated');
}

export default function createHarnessRouter(dependencies: HarnessDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // ── Feature Lists ──

  // POST /harness/feature-lists
  router.post(
    '/harness/feature-lists',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const {
          id,
          sessionId,
          projectPath,
          name,
          description,
          brief,
          budgetClass,
          scopeFiles,
          features,
          validationCriteria,
          maxIterations,
          autoDispatchNotify,
          specRef,
        } = req.body;
        if (!id || !sessionId || !name || !features || !Array.isArray(features)) {
          return res
            .status(400)
            .json({ error: 'id, sessionId, name, and features[] are required' });
        }
        // Validate session exists (app_sessions is the authoritative source for session IDs)
        const session = appSessionDb.getAppSession(sessionId);
        if (!session) {
          return res
            .status(400)
            .json({ error: `Session "${sessionId}" not found. Provide a valid session ID.` });
        }
        const list = harnessDb.createFeatureList({
          id,
          sessionId,
          projectPath,
          name,
          description,
          brief,
          budgetClass,
          scopeFiles,
          validationCriteria,
          maxIterations,
          autoDispatchNotify,
          specRef,
          features,
        });
        res.status(201).json({ success: true, data: list });
      } catch (error) {
        const msg = (error as Error).message;
        if (msg.includes('missing required')) {
          return res.status(400).json({ error: msg });
        }
        log.error('create feature list error', { err: error });
        res.status(500).json({ error: msg });
      }
    }
  );

  // GET /harness/feature-lists (list all — must be before :id route)
  router.get('/harness/feature-lists', localhostOnly, (req: Request, res: Response) => {
    try {
      const { status, sort, order, limit, offset } = req.query;
      const result = harnessDb.getFeatureLists({
        status: status as 'active' | 'completed' | undefined,
        sort: sort as string | undefined,
        order: order as 'asc' | 'desc' | undefined,
        limit: limit ? parseInt(limit as string, 10) : undefined,
        offset: offset ? parseInt(offset as string, 10) : undefined,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      log.error('get feature lists error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/feature-lists/:id
  router.get('/harness/feature-lists/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const status = req.query.status as string | undefined;
      const list = harnessDb.getFeatureList(id, status as FeatureStatus | undefined);
      if (!list) return res.status(404).json({ error: 'Feature list not found' });
      res.json({ success: true, data: list });
    } catch (error) {
      log.error('get feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/feature-lists/by-session/:sessionId
  router.get(
    '/harness/feature-lists/by-session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const list = harnessDb.getFeatureListBySession(req.params.sessionId);
        if (!list) return res.status(404).json({ error: 'Feature list not found for session' });
        res.json({ success: true, data: list });
      } catch (error) {
        log.error('get feature list by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/feature-lists/by-session/:sessionId/all — return ALL feature lists for a session
  router.get(
    '/harness/feature-lists/by-session/:sessionId/all',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const lists = harnessDb.getFeatureListsBySession(req.params.sessionId);
        res.json({ success: true, data: lists });
      } catch (error) {
        log.error('get feature lists by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // POST /harness/feature-lists/:id/criteria — Append validation criteria
  router.post(
    '/harness/feature-lists/:id/criteria',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const { criteria, featureId } = req.body;
        if (!criteria || !Array.isArray(criteria)) {
          return res.status(400).json({ error: 'criteria[] is required' });
        }
        const total = harnessDb.addCriteria(id, criteria, featureId);
        res.json({ success: true, criteriaCount: total });
      } catch (error) {
        const msg = (error as Error).message;
        if (msg.includes('not found')) {
          return res.status(404).json({ error: msg });
        }
        log.error('add criteria error', { err: error });
        res.status(500).json({ error: msg });
      }
    }
  );

  // POST /harness/feature-lists/:id/validate — PGE F-I7: run vc-* criteria.
  // Iterates the FL's validationCriteria and dispatches each by type:
  //   automated + cmd        → sandboxed shell command (5-min timeout)
  //   automated + diffFilter → built-in diff-based check (scope_files)
  //   behavioral             → skip (human / Planner review)
  //   automated, neither     → skip with a "nothing to execute" evidence line
  // Body (optional):
  //   projectPath: override the FL's stored projectPath for the run
  // Returns:
  //   { results: CriterionRunResult[], summary: { pass, fail, skip, total } }
  router.post(
    '/harness/feature-lists/:id/validate',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const fl = harnessDb.getFeatureList(id);
        if (!fl) {
          return res.status(404).json({ error: `Feature list "${id}" not found` });
        }
        const criteria = fl.validationCriteria ?? [];
        const overridePath =
          typeof req.body?.projectPath === 'string' && req.body.projectPath.trim()
            ? req.body.projectPath.trim()
            : null;
        const projectPath = overridePath || fl.projectPath || process.cwd();

        const results: CriterionRunResult[] = [];
        for (const raw of criteria) {
          // F-I6+I7: dispatch cmd_template='spec-drift' before falling back to runCriterion.
          // `cmd_template` is passed verbatim from harness_tools.py (snake_case preserved
          // for unknown keys), so it arrives on the criterion object as `cmd_template`.
          const cmdTemplate = (raw as Criterion & { cmd_template?: string }).cmd_template;
          if (cmdTemplate === 'spec-drift') {
            const flWithSpecRef = fl as typeof fl & { specRef?: string | null };
            const specRef = flWithSpecRef.specRef ?? null;
            if (!specRef) {
              results.push({
                criterionId: raw.id,
                type: 'automated',
                status: 'skip',
                evidence: 'no spec_ref set on FL — cmd_template=spec-drift requires it',
                durationMs: 0,
              });
              continue;
            }
            const startTs = Date.now();
            try {
              const { detectSpecDrift } = await import('@server/harness/spec-drift');
              const drifts = await detectSpecDrift({
                workdir: projectPath,
                specRef,
                sinceRef: 'main',
              });
              results.push({
                criterionId: raw.id,
                type: 'automated',
                status: drifts.length === 0 ? 'pass' : 'fail',
                evidence:
                  drifts.length === 0 ? 'no drift detected' : JSON.stringify(drifts, null, 2),
                durationMs: Date.now() - startTs,
              });
            } catch (e) {
              results.push({
                criterionId: raw.id,
                type: 'automated',
                status: 'fail',
                evidence: `spec-drift detector threw: ${(e as Error).message}`,
                durationMs: Date.now() - startTs,
              });
            }
            continue;
          }

          if (cmdTemplate === 'schema-drift') {
            // F-N4: Sprint 3 second built-in template. Diffs init.sql CREATE
            // TABLE column lists vs runtime ALTER TABLE column lists in
            // harness-db.ts and flags per-table column-set mismatches.
            // Resolves under `projectPath` (FL.projectPath ?? cwd), so works
            // for both main worktree and sub-worktree contexts.
            const startTs = Date.now();
            try {
              const { detectSchemaDrift } = await import('@server/harness/schema-drift');
              const drifts = await detectSchemaDrift({ workdir: projectPath });
              results.push({
                criterionId: raw.id,
                type: 'automated',
                status: drifts.length === 0 ? 'pass' : 'fail',
                evidence:
                  drifts.length === 0
                    ? 'init.sql ↔ runtime ALTER agree'
                    : JSON.stringify(drifts, null, 2),
                durationMs: Date.now() - startTs,
              });
            } catch (e) {
              results.push({
                criterionId: raw.id,
                type: 'automated',
                status: 'fail',
                evidence: `schema-drift detector threw: ${(e as Error).message}`,
                durationMs: Date.now() - startTs,
              });
            }
            continue;
          }

          const enriched: Criterion & { _scopeFiles?: string[] | null } = {
            ...raw,
            _scopeFiles: fl.scopeFiles ?? null,
          };
          results.push(runCriterion(enriched, projectPath));
        }

        const summary = {
          pass: results.filter((r) => r.status === 'pass').length,
          fail: results.filter((r) => r.status === 'fail').length,
          skip: results.filter((r) => r.status === 'skip').length,
          total: results.length,
        };

        log.info('fl_validate executed', {
          featureListId: id,
          projectPath,
          ...summary,
        });

        res.json({ success: true, data: { results, summary, projectPath } });
      } catch (error) {
        log.error('fl_validate route error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // POST /harness/feature-items/transfer-locks — bulk transfer locks from one session to another
  // Must be registered BEFORE parameterized /feature-items/:featureId routes
  router.post(
    '/harness/feature-items/transfer-locks',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { itemIds, fromSessionId, toSessionId } = req.body;
        if (!Array.isArray(itemIds) || !fromSessionId || !toSessionId) {
          return res
            .status(400)
            .json({ error: 'itemIds (array), fromSessionId, and toSessionId required' });
        }
        const transferred = harnessDb.transferItemLocks(itemIds, fromSessionId, toSessionId);
        return res.json({ data: { transferred, total: itemIds.length } });
      } catch (err) {
        log.error('POST /feature-items/transfer-locks failed', { err });
        return res.status(500).json({ error: 'Internal error' });
      }
    }
  );

  // PUT /harness/feature-items/:featureId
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
        // F-D1 (Sprint 4): validate dispatchBrief shape before any DB work.
        if (dispatchBrief !== undefined && dispatchBrief !== null) {
          if (typeof dispatchBrief !== 'string' || dispatchBrief.trim().length < 50) {
            return res.status(400).json({
              error:
                'dispatchBrief must be a string >= 50 characters (auto-dispatch needs a self-contained brief).',
            });
          }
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

  // PATCH /harness/feature-lists/:id/budget-class — set FL budget class
  router.patch(
    '/harness/feature-lists/:id/budget-class',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        const { budgetClass } = req.body;
        const validBudgetClasses = ['XS', 'S', 'M', 'L'];
        if (!budgetClass || !validBudgetClasses.includes(budgetClass)) {
          return res
            .status(400)
            .json({ error: `budgetClass must be one of: ${validBudgetClasses.join(', ')}` });
        }
        const updated = harnessDb.updateFeatureListBudgetClass(id, budgetClass);
        if (!updated) return res.status(404).json({ error: 'Feature list not found' });
        res.json({ success: true });
      } catch (error) {
        log.error('update feature list budget class error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // PATCH /harness/feature-items/:featureId/budget-class — set item budget class
  router.patch(
    '/harness/feature-items/:featureId/budget-class',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { featureId } = req.params;
        const { budgetClass } = req.body;
        const validBudgetClasses = ['XS', 'S', 'M', 'L'];
        if (!budgetClass || !validBudgetClasses.includes(budgetClass)) {
          return res
            .status(400)
            .json({ error: `budgetClass must be one of: ${validBudgetClasses.join(', ')}` });
        }
        const updated = harnessDb.updateFeatureItemBudgetClass(featureId, budgetClass);
        if (!updated) return res.status(404).json({ error: 'Feature item not found' });
        res.json({ success: true });
      } catch (error) {
        log.error('update feature item budget class error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // PATCH /harness/feature-items/:featureId/assign — assign item to a session
  router.patch(
    '/harness/feature-items/:featureId/assign',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { featureId } = req.params;
        const { sessionId } = req.body;
        if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
        const assigned = harnessDb.assignFeatureItem(featureId, sessionId);
        if (!assigned) {
          return res.status(404).json({ error: 'Feature item not found' });
        }
        res.json({ success: true });
      } catch (error) {
        log.error('assign feature item error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // POST /harness/feature-items/:featureId/lock — acquire lock
  router.post(
    '/harness/feature-items/:featureId/lock',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { featureId } = req.params;
        const { sessionId } = req.body;
        if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
        const locked = harnessDb.lockFeatureItem(featureId, sessionId);
        if (!locked) {
          return res
            .status(409)
            .json({ error: 'Feature item is already locked by another session' });
        }
        res.json({ success: true });
      } catch (error) {
        log.error('lock feature item error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // POST /harness/feature-items/:featureId/unlock — release lock
  router.post(
    '/harness/feature-items/:featureId/unlock',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { featureId } = req.params;
        const { sessionId } = req.body;
        if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
        const unlocked = harnessDb.unlockFeatureItem(featureId, sessionId);
        if (!unlocked) {
          return res.status(404).json({ error: 'Lock not found or not owned by this session' });
        }
        res.json({ success: true });
      } catch (error) {
        log.error('unlock feature item error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ── Dependencies ──

  // POST /harness/dependencies — add a dependency
  router.post(
    '/harness/dependencies',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id, sourceType, sourceId, dependsOnType, dependsOnId, onResolve } = req.body;
        if (!id || !sourceType || !sourceId || !dependsOnType || !dependsOnId) {
          return res
            .status(400)
            .json({ error: 'id, sourceType, sourceId, dependsOnType, dependsOnId are required' });
        }
        const validTypes = ['feature_list', 'feature_item'];
        if (!validTypes.includes(sourceType) || !validTypes.includes(dependsOnType)) {
          return res.status(400).json({
            error: `sourceType and dependsOnType must be one of: ${validTypes.join(', ')}`,
          });
        }
        const resolvedOnResolve: 'notify' | 'auto_dispatch' =
          onResolve === 'auto_dispatch' ? 'auto_dispatch' : 'notify';
        if (onResolve != null && onResolve !== 'notify' && onResolve !== 'auto_dispatch') {
          return res
            .status(400)
            .json({ error: `onResolve must be 'notify' or 'auto_dispatch', got: ${onResolve}` });
        }
        const dep = harnessDb.addDependency(
          id,
          sourceType as DependencyEntityType,
          sourceId,
          dependsOnType as DependencyEntityType,
          dependsOnId,
          resolvedOnResolve
        );
        if (!dep) {
          return res
            .status(409)
            .json({ error: `Dependency already exists: ${sourceId} → ${dependsOnId}` });
        }
        res.status(201).json({ success: true, data: dep });
      } catch (error) {
        const msg = (error as Error).message;
        if (msg.includes('not found')) {
          return res.status(400).json({ error: msg });
        }
        log.error('add dependency error', { err: error });
        res.status(500).json({ error: msg });
      }
    }
  );

  // GET /harness/dependencies — query dependencies for an entity
  router.get('/harness/dependencies', localhostOnly, (req: Request, res: Response) => {
    try {
      const { sourceType, sourceId } = req.query;
      if (!sourceType || !sourceId) {
        return res.status(400).json({ error: 'sourceType and sourceId query params are required' });
      }
      const deps = harnessDb.getDependencies(
        sourceType as DependencyEntityType,
        sourceId as string
      );
      res.json({ success: true, data: deps });
    } catch (error) {
      log.error('get dependencies error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/feature-lists/:id/stats
  router.get('/harness/feature-lists/:id/stats', localhostOnly, (req: Request, res: Response) => {
    try {
      const stats = harnessDb.getFeatureStats(req.params.id);
      res.json({ success: true, data: stats });
    } catch (error) {
      log.error('get feature stats error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/feature-lists/:id/summary
  router.get('/harness/feature-lists/:id/summary', localhostOnly, (req: Request, res: Response) => {
    try {
      const summary = harnessDb.getFeatureListSummary(req.params.id);
      if (!summary) return res.status(404).json({ error: 'Feature list not found' });
      res.json({ success: true, data: summary });
    } catch (error) {
      log.error('get feature list summary error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET dependencies for all items in a feature list
  router.get(
    '/harness/feature-lists/:featureListId/dependencies',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const { featureListId } = req.params;
        const dependencies = harnessDb.getDependenciesByFeatureList(featureListId);
        res.json({ success: true, data: dependencies });
      } catch (error) {
        log.error('get feature list dependencies error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ── Harness Reports ──

  // POST /harness/reports
  router.post(
    '/harness/reports',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      try {
        const {
          id,
          sessionId,
          type,
          payload,
          relatedSessionId,
          featureListId,
          recommendation,
          featureItemId: requestFeatureItemId,
        } = req.body;
        if (!id || !sessionId || !type || !payload) {
          return res.status(400).json({ error: 'id, sessionId, type, and payload are required' });
        }
        if (!VALID_REPORT_TYPES.has(type)) {
          return res.status(400).json({
            error: `invalid type: '${type}'. must be one of: ${[...VALID_REPORT_TYPES].join(', ')}`,
          });
        }
        if (type === 'evaluation' && !recommendation) {
          return res
            .status(400)
            .json({ error: 'recommendation is required for evaluation reports' });
        }
        if (recommendation && !VALID_RECOMMENDATIONS.has(recommendation)) {
          return res.status(400).json({
            error: `invalid recommendation: '${recommendation}'. must be one of: ${[...VALID_RECOMMENDATIONS].join(', ')}`,
          });
        }
        // Reject orphan report writes: session_id (and related_session_id, when
        // present) must reference an existing harness_sessions row. Without this
        // check, reports could attach to non-existent sessions and surface as
        // ghost rows in the UI.
        if (!harnessDb.getHarnessSession(sessionId)) {
          return res.status(404).json({ error: 'session not found', missing: 'session_id' });
        }
        if (relatedSessionId && !harnessDb.getHarnessSession(relatedSessionId)) {
          return res
            .status(404)
            .json({ error: 'session not found', missing: 'related_session_id' });
        }
        // MI-009: when `featureListId` is supplied, decide whether to accept
        // the report based on the FL's lifecycle state:
        //   - FL is live (getFeatureList returns a row): proceed normally.
        //   - FL was soft-deleted AND type === 'completion': accept the
        //     report. A Generator that already finished before the FL was
        //     torn down should be able to land its work without ghost
        //     "FL not found" failures. Emit a `completion_after_delete`
        //     event so the timeline records the after-deletion arrival.
        //   - FL was soft-deleted but type !== 'completion': reject 404.
        //     There is no live FL to evaluate / validate against.
        //   - FL id is unknown entirely (never existed): reject 404.
        let completionAfterDelete = false;
        if (featureListId) {
          const fl = harnessDb.getFeatureList(featureListId);
          if (!fl) {
            const softDeleted = harnessDb.isFeatureListSoftDeleted(featureListId);
            if (softDeleted && type === 'completion') {
              completionAfterDelete = true;
              log.warn('completion report on soft-deleted FL accepted', {
                featureListId,
                sessionId,
                reportId: id,
              });
            } else {
              return res.status(404).json({ error: 'Feature list not found' });
            }
          }
        }
        // Coverage validation: warn if evaluation is missing criteria results
        if (type === 'evaluation' && featureListId) {
          try {
            const criteria = harnessDb.getCriteria(featureListId);
            if (criteria && criteria.length > 0) {
              const results = (payload as Record<string, unknown>).criteriaResults as
                | Array<{ criterionId: string }>
                | undefined;
              const coveredIds = new Set((results ?? []).map((r) => r.criterionId));
              const missing = criteria.filter((c) => !coveredIds.has(c.id));
              if (missing.length > 0) {
                log.warn('evaluation report missing criteria coverage', {
                  featureListId,
                  missingCriteria: missing.map((c) => c.id),
                  coveredCount: coveredIds.size,
                  totalCount: criteria.length,
                });
              }
            }
          } catch (err) {
            log.warn('criteria coverage check failed', { err });
          }
        }
        const normalizedPayload =
          type === 'completion'
            ? normalizeCompletionPayload(payload as Record<string, unknown>)
            : payload;
        // PGE F-I4: inject stale-server audit issue into evaluation phase2 when
        // the dev server is running on an older commit than the FL's worktree
        // HEAD. Non-blocking; the Evaluator still owns the recommendation.
        let payloadToStore = normalizedPayload as Record<string, unknown>;
        if (type === 'evaluation' && featureListId) {
          try {
            const fl = harnessDb.getFeatureList(featureListId);
            const flProjectPath =
              fl && typeof (fl as { projectPath?: string }).projectPath === 'string'
                ? (fl as { projectPath?: string }).projectPath
                : null;
            const drift = readDevServerDrift(flProjectPath);
            if (drift && typeof drift.commitsBehind === 'number' && drift.commitsBehind > 0) {
              const cloned: Record<string, unknown> = {
                ...(payloadToStore as Record<string, unknown>),
              };
              const phase2Raw = cloned.phase2;
              const phase2: Record<string, unknown> =
                phase2Raw && typeof phase2Raw === 'object' && !Array.isArray(phase2Raw)
                  ? { ...(phase2Raw as Record<string, unknown>) }
                  : {};
              const existingIssues = Array.isArray(phase2.issues)
                ? (phase2.issues as unknown[])
                : [];
              const auditIssue = {
                severity: 'info',
                category: 'audit',
                message: `dev server is ${drift.commitsBehind} commits behind; live HTTP verifications may not reflect committed source`,
                serverCommit: drift.serverCommit,
                branchHead: drift.branchHead,
                commitsBehind: drift.commitsBehind,
              };
              phase2.issues = [...existingIssues, auditIssue];
              cloned.phase2 = phase2;
              payloadToStore = cloned;
            }
          } catch (driftErr) {
            log.warn('dev server drift check failed', { driftErr });
          }
        }
        const report = harnessDb.createReport(id, sessionId, type, payloadToStore, {
          relatedSessionId,
          featureListId,
          recommendation,
        });
        // Record PGE event for completion/evaluation submissions
        let completionEventId: number | null = null;
        try {
          const featureListIdForEvent = featureListId || report.featureListId;
          if (featureListIdForEvent) {
            const primaryEventType =
              type === 'completion'
                ? ('completion_submitted' as const)
                : type === 'evaluation'
                  ? ('evaluation_submitted' as const)
                  : type === 'validation'
                    ? ('validation_submitted' as const)
                    : null;
            if (primaryEventType) {
              const evt = harnessDb.createEvent({
                featureListId: featureListIdForEvent,
                eventType: primaryEventType,
                sessionId,
                payload: {
                  reportId: report.id,
                  ...(type === 'completion'
                    ? { status: (normalizedPayload as { status?: string })?.status }
                    : {}),
                  ...(type === 'evaluation'
                    ? { recommendation: recommendation as Recommendation }
                    : {}),
                },
              });
              if (type === 'completion') {
                completionEventId = evt.id;
              }
            }
            // For evaluation reports, also emit a semantic outcome event
            if (type === 'evaluation' && recommendation) {
              const outcomeEventType =
                recommendation === 'approve'
                  ? ('approved' as const)
                  : recommendation === 'require_fix'
                    ? ('iteration_requested' as const)
                    : null;
              if (outcomeEventType) {
                harnessDb.createEvent({
                  featureListId: featureListIdForEvent,
                  eventType: outcomeEventType,
                  sessionId,
                  payload: {
                    reportId: report.id,
                    recommendation: recommendation as Recommendation,
                  },
                });
              }
            }
          }
        } catch (eventErr) {
          log.warn('failed to record harness event for report', { eventErr });
        }
        // MI-009: emit `completion_after_delete` event so the FL timeline
        // records that a Generator completed after the FL was soft-deleted.
        // Best-effort; failures degrade to a warn log without affecting the
        // 201 response.
        if (completionAfterDelete && featureListId) {
          try {
            harnessDb.createEvent({
              featureListId,
              eventType: 'completion_after_delete',
              sessionId,
              payload: { reportId: report.id },
            });
          } catch (eventErr) {
            log.warn('failed to record completion_after_delete event', {
              featureListId,
              eventErr,
            });
          }
        }
        // Auto-resolve FL-level dependencies when evaluation approves
        if (type === 'evaluation' && recommendation === 'approve' && featureListId) {
          try {
            harnessDb.resolveAllDependentsOf('feature_list', featureListId);
          } catch (depErr) {
            log.warn('failed to auto-resolve dependencies on FL approval', {
              featureListId,
              depErr,
            });
          }
          // PGE F-I8: proactively notify the Planner about feature items that
          // just became dispatchable now that this FL is approved. We treat
          // every currently-completed item in the approved FL as a candidate
          // "just approved" trigger and ask the DB for items it unblocked.
          // The DB de-dupes by candidate; we additionally de-dupe across
          // triggers and bail out when the FL has opted out via
          // `auto_dispatch_notify=false`. Failures are logged at warn-level
          // and never block the approval response.
          try {
            notifyPlannerOfUnblockedItems(featureListId).catch((notifyErr) => {
              log.warn('failed to notify planner of unblocked items (async)', {
                featureListId,
                notifyErr,
              });
            });
          } catch (notifyErr) {
            log.warn('failed to schedule unblock notification', {
              featureListId,
              notifyErr,
            });
          }
          // F-I8-2: on_resolve='auto_dispatch' branch. The notify call above is
          // the Sprint 2 fallback; for any dep that opted into auto_dispatch,
          // also try to spawn the Generator directly. Any dispatch failure
          // catches into a warn() and intentionally leaves the notify-only
          // path (which already ran above) as the user-visible signal.
          try {
            const { computeAutoDispatchCandidates } = await import('@server/harness/auto-dispatch');
            const fl = harnessDb.getFeatureList(featureListId);
            const candidates = computeAutoDispatchCandidates({
              resolvedFeatureId: featureListId,
            });
            for (const c of candidates) {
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
          } catch (autoErr) {
            log.warn('auto-dispatch outer scan failed (non-fatal)', {
              featureListId,
              autoErr,
            });
          }
          // F-D3 (Sprint 4): per-item trigger. The FL-level scan above only
          // catches deps that target the FL itself; in practice deps are
          // almost always wired to feature_item ids. When the evaluation
          // approves a specific item (`featureItemId` is in the request body
          // OR derivable from the reviewed Generator's `assigned_items`),
          // additionally dispatch any auto_dispatch dependents of THAT item.
          // The shared `dispatchedThisCycle` Set inside auto-dispatch.ts
          // ensures FL-level + per-item firing for the same item only spawns
          // one Generator.
          try {
            let resolvedItemId: string | null =
              typeof requestFeatureItemId === 'string' && requestFeatureItemId
                ? requestFeatureItemId
                : null;
            if (!resolvedItemId && relatedSessionId) {
              const gen = harnessDb.getHarnessSession(relatedSessionId);
              const assigned = gen?.assignedItems;
              if (
                Array.isArray(assigned) &&
                assigned.length > 0 &&
                typeof assigned[0] === 'string'
              ) {
                resolvedItemId = assigned[0] as string;
              }
            }
            if (resolvedItemId) {
              const { clearAutoDispatchCycle } = await import('@server/harness/auto-dispatch');
              clearAutoDispatchCycle();
              await dispatchAutoForResolvedItem(resolvedItemId, featureListId);
            }
          } catch (perItemErr) {
            log.warn('per-item auto-dispatch failed (non-fatal)', {
              featureListId,
              perItemErr,
            });
          }
        }
        // Auto-update harness session status to 'completed' when a report is submitted
        try {
          if (type === 'completion' || type === 'evaluation' || type === 'validation') {
            harnessDb.updateHarnessSessionStatus(sessionId, 'completed');
          }
        } catch (statusErr) {
          log.warn('failed to auto-update session status on report submission', { statusErr });
        }

        // F-I2-2: cherry-pick the Generator's sub-worktree commits back to the
        // main worktree on completion submission. On success, remove the sub.
        // On conflict, leave the sub intact for the Planner to finalize via
        // POST /sub-worktree/finalize. Best-effort: failure never blocks the
        // response (the Planner will see the sub-worktree path in the warning).
        let subWorktreeWarning: string | null = null;
        if (type === 'completion') {
          try {
            const { cherryPickToMain, removeSubWorktree } =
              await import('@server/harness/sub-worktree');
            const cpResult = await cherryPickToMain({
              mainWorkdir: process.cwd(),
              sessionId,
            });
            if (cpResult.status === 'success') {
              await removeSubWorktree({ mainWorkdir: process.cwd(), sessionId });
              log.info('sub-worktree cherry-picked + cleaned', {
                sessionId,
                picked: cpResult.pickedCommits.length,
              });
            } else if (cpResult.status === 'conflict') {
              const info = harnessDb.getSubWorktreeInfo(sessionId);
              subWorktreeWarning = `Sub-worktree cherry-pick conflict at ${cpResult.conflictAt ?? 'unknown'}. Sub preserved at ${info?.subWorktreePath ?? 'unknown'}. Resolve then POST /api/internal/harness/sub-worktree/finalize {generatorSessionId:"${sessionId}"} or call finalize_sub_worktree MCP tool.`;
              log.warn('sub-worktree cherry-pick conflict (sub preserved)', {
                sessionId,
                conflictAt: cpResult.conflictAt,
                subPath: info?.subWorktreePath,
              });
            }
          } catch (cpErr) {
            log.warn('sub-worktree cherry-pick errored (non-fatal)', { sessionId, cpErr });
          }
        }

        // PGE Plan C: server-driven Planner notification on completion. Runs
        // AFTER the DB has persisted the `completion_submitted` event above
        // (line ~1478) so the Planner sees a consistent state when it
        // resumes. Fire-and-forget (void Promise + try/catch inside
        // notifyPlannerOfCompletion) so a notification failure NEVER rolls
        // back the 201 response or affects the report row. The Generator's
        // own client-side send_msg references the same Generator session,
        // so the Planner's read of `completion_submitted` is idempotent
        // regardless of which message arrives first.
        if (type === 'completion' && featureListId) {
          const summary =
            typeof (normalizedPayload as { taskDescription?: unknown })?.taskDescription ===
            'string'
              ? ((normalizedPayload as { taskDescription?: string }).taskDescription as string)
              : undefined;
          try {
            void notifyPlannerOfCompletion({
              featureListId,
              generatorSessionId: sessionId,
              reportSummary: summary,
              eventId: completionEventId,
            });
          } catch (notifyErr) {
            log.warn('planner completion notify dispatch failed (non-fatal)', {
              featureListId,
              sessionId,
              notifyErr,
            });
          }
        }

        res.status(201).json({
          success: true,
          data: report,
          ...(subWorktreeWarning ? { subWorktreeWarning } : {}),
          ...(completionAfterDelete
            ? {
                warning:
                  'feature_list was soft-deleted before this completion report arrived (MI-009: report accepted, completion_after_delete event recorded)',
              }
            : {}),
        });
      } catch (error) {
        log.error('create report error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/reports/:id
  router.get('/harness/reports/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const report = harnessDb.getReport(req.params.id);
      if (!report) return res.status(404).json({ error: 'Report not found' });
      res.json({ success: true, data: report });
    } catch (error) {
      log.error('get report error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/reports/by-session/:sessionId
  router.get(
    '/harness/reports/by-session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const reports = harnessDb.getReportsBySession(
          req.params.sessionId,
          type as ReportType | undefined
        );
        res.json({ success: true, data: reports });
      } catch (error) {
        log.error('get reports by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/reports/by-related/:relatedSessionId
  router.get(
    '/harness/reports/by-related/:relatedSessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const report = harnessDb.getReportByRelatedSession(
          req.params.relatedSessionId,
          type as ReportType | undefined
        );
        if (!report) return res.status(404).json({ error: 'Report not found' });
        res.json({ success: true, data: report });
      } catch (error) {
        log.error('get report by related session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ── Observability ──

  // GET /harness/dev-server-info
  // PGE F-I4: expose the dev server's running commit, the worktree's current
  // HEAD, and the commit drift between them. Used by the `dev_server_info` MCP
  // tool so Planners can spot stale dev-server-vs-source state without
  // restarting the server. Accepts an optional ?project_path= to inspect a
  // specific worktree; defaults to the server's own cwd. Also accepts an
  // optional ?feature_list_id= to look up the worktree via the FL's stored
  // projectPath (preferred for Evaluator audits).
  router.get('/harness/dev-server-info', localhostOnly, (req: Request, res: Response) => {
    try {
      const queryPath = req.query.project_path as string | undefined;
      const flId = req.query.feature_list_id as string | undefined;
      let projectPath = queryPath || undefined;
      if (!projectPath && flId) {
        const fl = harnessDb.getFeatureList(flId);
        if (fl && typeof (fl as { projectPath?: string }).projectPath === 'string') {
          projectPath = (fl as { projectPath?: string }).projectPath;
        }
      }
      const drift = readDevServerDrift(projectPath ?? null);
      if (!drift) {
        return res.json({
          success: true,
          data: {
            serverRunning: false,
            projectPath: projectPath ?? process.cwd(),
            serverCommit: null,
            branchHead: null,
            commitsBehind: null,
          },
        });
      }
      res.json({
        success: true,
        data: {
          serverRunning: true,
          projectPath: drift.projectPath,
          serverCommit: drift.serverCommit,
          branchHead: drift.branchHead,
          commitsBehind: drift.commitsBehind,
        },
      });
    } catch (error) {
      log.error('get dev-server-info error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // POST /harness/observability/query
  router.post(
    '/harness/observability/query',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      try {
        const { source, queryType, query, timeRange } = req.body;
        if (!queryType || !query) {
          return res.status(400).json({ error: 'queryType and query are required' });
        }
        const result = await queryObservability({ source, queryType, query, timeRange });
        res.json({ success: true, data: result });
      } catch (error) {
        log.error('observability query error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ── Harness Sessions ──

  // GET /harness/sessions/:sessionId
  router.get('/harness/sessions/:sessionId', localhostOnly, (req: Request, res: Response) => {
    try {
      const session = harnessDb.getHarnessSession(req.params.sessionId);
      if (!session) return res.status(404).json({ error: 'Harness session not found' });
      res.json({ success: true, data: session });
    } catch (error) {
      log.error('get harness session error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/sessions/by-parent/:parentId
  router.get(
    '/harness/sessions/by-parent/:parentId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const sessions = harnessDb.getHarnessSessionsByParent(req.params.parentId);
        res.json({ success: true, data: sessions });
      } catch (error) {
        log.error('get harness sessions by parent error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/sessions/by-feature-list/:id
  router.get(
    '/harness/sessions/by-feature-list/:id',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const sessions = harnessDb.getHarnessSessionsByFeatureList(req.params.id);
        res.json({ success: true, data: sessions });
      } catch (error) {
        log.error('get harness sessions by feature list error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // PATCH /harness/sessions/:sessionId — update session fields (assignedItems)
  router.patch(
    '/harness/sessions/:sessionId',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        const { assignedItems } = req.body;

        if (assignedItems && Array.isArray(assignedItems)) {
          const updated = harnessDb.updateHarnessSessionAssignedItems(sessionId, assignedItems);
          if (!updated) {
            return res.status(404).json({ error: 'Session not found' });
          }
        }

        return res.json({ data: { sessionId, updated: true } });
      } catch (err) {
        log.error('PATCH /sessions/:sessionId failed', { err });
        return res.status(500).json({ error: 'Internal error' });
      }
    }
  );

  // ── Harness Metrics ──

  // POST /harness/metrics — Create a harness metrics record
  router.post('/harness/metrics', localhostOnly, express.json(), (req: Request, res: Response) => {
    try {
      const {
        id,
        sessionId,
        featureListId,
        role,
        itemsAssigned,
        itemsCompleted,
        durationMs,
        timedOut,
        contextCompressed,
        messageCount,
        toolCallCount,
      } = req.body;
      if (!id || !sessionId || !role) {
        return res.status(400).json({ error: 'id, sessionId, and role are required' });
      }
      harnessDb.createMetrics({
        id,
        sessionId,
        featureListId: featureListId || null,
        role,
        itemsAssigned: itemsAssigned || 0,
        itemsCompleted: itemsCompleted || 0,
        durationMs: durationMs || null,
        timedOut: timedOut || false,
        contextCompressed: contextCompressed || false,
        messageCount: messageCount || 0,
        toolCallCount: toolCallCount || 0,
      });
      return res.status(201).json({ success: true, data: { id } });
    } catch (error) {
      log.error('create harness metrics error', { err: error });
      return res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/metrics/:sessionId — Get metrics for a session
  router.get('/harness/metrics/:sessionId', localhostOnly, (req: Request, res: Response) => {
    try {
      const metrics = harnessDb.getMetricsBySession(req.params.sessionId);
      if (!metrics) {
        return res.status(404).json({ error: 'No metrics found for session' });
      }
      return res.json({ success: true, data: metrics });
    } catch (error) {
      log.error('get harness metrics error', { err: error });
      return res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/metrics/by-feature-list/:id — Get all metrics for a feature list
  router.get(
    '/harness/metrics/by-feature-list/:id',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const metrics = harnessDb.getMetricsByFeatureList(req.params.id);
        return res.json({ success: true, data: metrics });
      } catch (error) {
        log.error('get metrics by feature list error', { err: error });
        return res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/analytics — Cross-FL aggregate analytics
  router.get('/harness/analytics', localhostOnly, (req: Request, res: Response) => {
    try {
      const { project_path, date_from, date_to, group_by } = req.query;
      const groupByRaw = (group_by as string | undefined) ?? 'session';
      if (!VALID_ANALYTICS_GROUP_BY.has(groupByRaw as HarnessAnalyticsGroupBy)) {
        return res.status(400).json({
          error: `invalid group_by: '${groupByRaw}'. must be one of: ${[...VALID_ANALYTICS_GROUP_BY].join(', ')}`,
        });
      }
      const analytics: HarnessMetricsAggregate = harnessDb.getAnalytics({
        projectPath: project_path as string | undefined,
        dateFrom: date_from as string | undefined,
        dateTo: date_to as string | undefined,
        groupBy: groupByRaw as HarnessAnalyticsGroupBy,
      });
      return res.json({ success: true, data: analytics });
    } catch (error) {
      log.error('get analytics error', { err: error });
      return res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Harness Events ──

  // POST /harness/events — Create a harness event
  router.post('/harness/events', localhostOnly, express.json(), (req: Request, res: Response) => {
    try {
      const { featureListId, eventType, sessionId, payload } = req.body;
      if (!featureListId || !eventType) {
        return res.status(400).json({ error: 'featureListId and eventType are required' });
      }
      if (!VALID_EVENT_TYPES.has(eventType as HarnessEventType)) {
        return res.status(400).json({
          error: `invalid eventType: '${eventType}'. must be one of: ${[...VALID_EVENT_TYPES].join(', ')}`,
        });
      }
      const event = harnessDb.createEvent({
        featureListId,
        eventType,
        sessionId: sessionId || null,
        payload: payload || null,
      });
      res.status(201).json({ success: true, data: event });
    } catch (error) {
      log.error('create harness event error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/events/:featureListId
  router.get('/harness/events/:featureListId', localhostOnly, (req: Request, res: Response) => {
    try {
      const events = harnessDb.getEventsByFeatureList(req.params.featureListId);
      res.json({ success: true, data: events });
    } catch (error) {
      log.error('get harness events error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Reports by Feature List ──

  // GET /harness/reports/by-feature-list/:featureListId
  router.get(
    '/harness/reports/by-feature-list/:featureListId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const reports = harnessDb.listReportsByFeatureList(
          req.params.featureListId,
          type as ReportType | undefined
        );
        res.json({ success: true, data: reports });
      } catch (error) {
        log.error('list reports by feature list error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ── Delete Operations (Soft Delete) ──

  // DELETE /harness/feature-lists/:id
  router.delete('/harness/feature-lists/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const result = harnessDb.softDeleteFeatureList(req.params.id);
      if (result.deleted === 0 && result.errors.length === 0) {
        return res.status(404).json({ error: 'Feature list not found or already deleted' });
      }
      if (result.errors.length > 0) {
        return res.status(500).json({ error: result.errors.join('; '), deleted: result.deleted });
      }
      res.json({ success: true, data: result });
    } catch (error) {
      log.error('delete feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // DELETE /harness/reports/:id
  router.delete('/harness/reports/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const result = harnessDb.softDeleteReport(req.params.id);
      if (result.deleted === 0 && result.errors.length === 0) {
        return res.status(404).json({ error: 'Report not found or already deleted' });
      }
      if (result.errors.length > 0) {
        return res.status(500).json({ error: result.errors.join('; '), deleted: result.deleted });
      }
      res.json({ success: true, data: result });
    } catch (error) {
      log.error('delete report error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // DELETE /harness/sessions/:sessionId
  router.delete('/harness/sessions/:sessionId', localhostOnly, (req: Request, res: Response) => {
    try {
      const result = harnessDb.softDeleteHarnessSession(req.params.sessionId);
      if (result.deleted === 0 && result.errors.length === 0) {
        return res.status(404).json({ error: 'Harness session not found or already deleted' });
      }
      if (result.errors.length > 0) {
        return res.status(500).json({ error: result.errors.join('; '), deleted: result.deleted });
      }
      res.json({ success: true, data: result });
    } catch (error) {
      log.error('delete harness session error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Existence Check ──

  // GET /harness/has-data/:sessionId
  router.get('/harness/has-data/:sessionId', localhostOnly, (req: Request, res: Response) => {
    try {
      const result = harnessDb.checkSessionHasData(req.params.sessionId);
      res.json({ success: true, data: result });
    } catch (error) {
      log.error('check session has data error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Status Updates ──

  // PATCH /harness/sessions/:sessionId/status
  router.patch(
    '/harness/sessions/:sessionId/status',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { status } = req.body;
        const validStatuses: HarnessSessionStatus[] = [
          'active',
          'completed',
          'failed',
          'timed_out',
        ];
        if (!status || !validStatuses.includes(status)) {
          return res
            .status(400)
            .json({ error: `status must be one of: ${validStatuses.join(', ')}` });
        }
        const updated = harnessDb.updateHarnessSessionStatus(req.params.sessionId, status);
        if (!updated) {
          return res.status(404).json({ error: 'Harness session not found' });
        }
        res.json({ success: true });
      } catch (error) {
        log.error('update harness session status error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // F-I2-2: POST /harness/sub-worktree/create — create an isolated sub-worktree
  // for a Generator session. Called by the MCP `new_generator` wrapper after
  // it has obtained the appSessionId. Defaults `mainWorkdir` to process.cwd()
  // so the harness server's running worktree owns the sub.
  router.post(
    '/harness/sub-worktree/create',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      try {
        const { generatorSessionId, mainWorkdir } = req.body;
        if (!generatorSessionId) {
          return res.status(400).json({ error: 'generatorSessionId required' });
        }
        const resolvedMain =
          typeof mainWorkdir === 'string' && mainWorkdir.trim() ? mainWorkdir : process.cwd();
        const { createSubWorktree } = await import('@server/harness/sub-worktree');
        const result = await createSubWorktree({
          mainWorkdir: resolvedMain,
          sessionId: generatorSessionId,
        });
        res.json({ success: true, data: result });
      } catch (e) {
        log.error('sub-worktree create failed', { err: e });
        res.status(500).json({ error: (e as Error).message });
      }
    }
  );

  // F-I2-2: POST /harness/sub-worktree/finalize — retry cherry-pick after
  // a Planner manually resolved a conflict, then clean up the sub.
  router.post(
    '/harness/sub-worktree/finalize',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      try {
        const { generatorSessionId } = req.body;
        if (!generatorSessionId) {
          return res.status(400).json({ error: 'generatorSessionId required' });
        }
        const { cherryPickToMain, removeSubWorktree } =
          await import('@server/harness/sub-worktree');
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
        res.json({ success: true, data: result });
      } catch (e) {
        log.error('sub-worktree finalize failed', { err: e });
        res.status(500).json({ error: (e as Error).message });
      }
    }
  );

  return router;
}
