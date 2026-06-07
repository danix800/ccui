// server/services/hub-agent/agent.ts
//
// S5b §8 — stateless one-shot Hub Agent call. Pattern mirrors
// server/services/conductor/spawner.ts:
//   - dynamic-import @anthropic-ai/sdk on first use
//   - cached client; API-key absence → null + log once
//   - module-level Set<AbortController> + try/finally cleanup
//   - shutdown helpers: abortAllInflight(), inflightCount(), inflightSettled()
//
// runAgentOnce() is the single entry point used by batch-router. It:
//   1. Loads recent history + active user signals + S1 tasks + recent
//      triage + the drained batch events
//   2. Picks a model via model-router
//   3. Builds the prompt via prompt-builder
//   4. Calls anthropic.messages.create with the AbortController
//   5. Parses the first text block as JSON (strips ```json fences if present)
//   6. Validates per §8.4
//   7. Returns { snapshot, audit } on success, null on any failure
//
// On null, ranking-writer is NOT called and the previous snapshot remains.

import fs from 'node:fs';

import { getActiveUserSignals, getRecentHistory } from '@server/database/conductor-hub-memory';
import { db } from '@server/database/connection';
import { pickModel } from '@server/services/hub-agent/model-router';
import { buildPrompt, toPromptInputTasks } from '@server/services/hub-agent/prompt-builder';
import { taskRefString, unifiedTaskService } from '@server/services/unified-task-service';
import { createLogger } from '@server/utils/logger';

import type Anthropic from '@anthropic-ai/sdk';
import type { EventRow } from '@server/services/event-bus';
import type { TriageDigest } from '@server/services/hub-agent/prompt-builder';
import type {
  AgentRawOutput,
  HistoryRow,
  HubBucket,
  HubSnapshot,
  HubTaskCard,
  RankingRow,
  TaskOrigin,
} from '@server/services/hub-agent/types';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const log = createLogger(import.meta.url);

const BUCKETS: readonly HubBucket[] = ['hot', 'warm', 'cool'] as const;

// ---- Anthropic client (lazy + cached) ----------------------------------

let cachedAnthropic: Anthropic | null = null;
async function getOrCreateAnthropic(): Promise<Anthropic | null> {
  if (cachedAnthropic) return cachedAnthropic;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const { default: AnthropicSdk } = await import('@anthropic-ai/sdk');
  cachedAnthropic = new AnthropicSdk({ apiKey });
  return cachedAnthropic;
}

// ---- inflight tracker (shutdown grace) ---------------------------------

const inflight = new Set<AbortController>();
export function inflightCount(): number {
  return inflight.size;
}
export function abortAllInflight(): void {
  for (const c of inflight) {
    try {
      c.abort();
    } catch {
      /* noop */
    }
  }
}
export function inflightSettled(): Promise<void> {
  return new Promise((resolve) => {
    const tick = (): void => {
      if (inflight.size === 0) {
        resolve();
        return;
      }
      setTimeout(tick, 25).unref?.();
    };
    tick();
  });
}

// ---- public validation (exported for tests) ----------------------------

export interface ValidationResult {
  ok: boolean;
  error?: string;
}

export function validateAgentOutput(
  out: AgentRawOutput,
  allowedRefs: Set<string>
): ValidationResult {
  if (!out || typeof out !== 'object') return { ok: false, error: 'output is not an object' };
  if (!out.buckets || typeof out.buckets !== 'object') {
    return { ok: false, error: 'missing buckets' };
  }
  const presentKeys = Object.keys(out.buckets);
  for (const k of presentKeys) {
    if (!(BUCKETS as readonly string[]).includes(k)) {
      return { ok: false, error: `unknown bucket: ${k}` };
    }
  }
  for (const bucket of BUCKETS) {
    const entries = out.buckets[bucket] ?? [];
    const seen = new Set<number>();
    for (const e of entries) {
      if (typeof e.task_ref !== 'string' || !allowedRefs.has(e.task_ref)) {
        return { ok: false, error: `unknown task_ref in ${bucket}: ${e.task_ref}` };
      }
      if (typeof e.rank_in_bucket !== 'number' || !Number.isInteger(e.rank_in_bucket)) {
        return { ok: false, error: `rank_in_bucket not integer in ${bucket}` };
      }
      if (seen.has(e.rank_in_bucket)) {
        return { ok: false, error: `duplicate rank_in_bucket ${e.rank_in_bucket} in ${bucket}` };
      }
      seen.add(e.rank_in_bucket);
      if (bucket === 'hot') {
        const r = (e as { rationale?: unknown }).rationale;
        if (typeof r !== 'string' || r.trim() === '') {
          return { ok: false, error: `hot entry missing rationale (task_ref=${e.task_ref})` };
        }
      }
    }
  }
  if (typeof out.notes !== 'string' || out.notes.trim() === '') {
    return { ok: false, error: 'notes is required and must be a non-empty string' };
  }
  return { ok: true };
}

// ---- JSON extraction ---------------------------------------------------

function extractJson(text: string): AgentRawOutput | null {
  // Strip ```json fences if present
  const fenced = text.match(/```(?:json)?\s*([\s\S]+?)\s*```/);
  const raw = fenced ? fenced[1] : text;
  try {
    return JSON.parse(raw.trim()) as AgentRawOutput;
  } catch {
    return null;
  }
}

// ---- triage tail loader (last 24h) -------------------------------------

function safeParse(s: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

export function loadRecentTriage(): TriageDigest[] {
  const rows = db
    .prepare(
      `
      SELECT id, type, summary AS content, details
      FROM master_messages
      WHERE type LIKE 'triage:%'
        AND created_at > datetime('now','-1 day')
      ORDER BY created_at DESC
      LIMIT 50
    `
    )
    .all() as Array<{ id: number; type: string; content: string; details: string | null }>;
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    summary: r.content,
    details: r.details ? safeParse(r.details) : undefined,
  }));
}

// ---- the call ----------------------------------------------------------

export interface AgentOutcome {
  snapshot: HubSnapshot;
  rankingRows: RankingRow[];
  audit: HistoryRow;
}

export async function runAgentOnce(
  cfg: HubAgentConfig,
  batch: EventRow[],
  now = Date.now()
): Promise<AgentOutcome | null> {
  // Trial test-mode spy shim (vc-36). NEVER active in production.
  const spyPath = process.env.NODE_ENV !== 'production' ? process.env.HUB_AGENT_SPY : undefined;
  if (spyPath) {
    try {
      fs.appendFileSync(
        spyPath,
        JSON.stringify({ ts: Date.now(), batch_size: batch.length, trigger_count: batch.length }) +
          '\n'
      );
      log.info('hub.agent.spy_activated', { spyPath, batch_size: batch.length });
    } catch (err) {
      log.warn('hub.agent.spy_write_failed', { err: (err as Error).message });
    }
  }

  const anthropic = await getOrCreateAnthropic();
  if (!anthropic) {
    log.warn('hub.agent: ANTHROPIC_API_KEY missing — skipping run');
    return null;
  }

  const history = getRecentHistory(cfg.history_lookback_n);
  const user_signals = getActiveUserSignals(now);
  const tasks = await unifiedTaskService.listAll({});
  const recent_triage = loadRecentTriage();
  const batch_digest = batch.map((e) => ({
    id: e.id,
    event_type: e.event_type,
    payload: e.payload,
  }));

  const tasksForPrompt = toPromptInputTasks(tasks, taskRefString);
  const allowedRefs = new Set(tasksForPrompt.map((t) => t.task_ref));

  const built = buildPrompt({
    cfg,
    history,
    user_signals,
    tasks: tasksForPrompt,
    recent_triage,
    batch_events: batch_digest,
  });

  const model = pickModel(batch, cfg);
  const ctrl = new AbortController();
  inflight.add(ctrl);
  const t0 = Date.now();

  try {
    type ClientCreateArgs = Parameters<Anthropic['messages']['create']>[0];
    const params = {
      model,
      max_tokens: 4096,
      system: built.system,
      messages: built.messages,
    } as unknown as ClientCreateArgs;
    const response = await anthropic.messages.create(params, { signal: ctrl.signal });
    const msg = response as unknown as {
      content: Array<{ type: string; text?: string }>;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_read_input_tokens?: number;
        cache_creation_input_tokens?: number;
      };
    };
    const firstText = msg.content.find((b) => b.type === 'text')?.text ?? '';
    const raw = extractJson(firstText);
    if (!raw) {
      log.warn('hub.agent: response was not parseable JSON; dropping');
      return null;
    }
    const v = validateAgentOutput(raw, allowedRefs);
    if (!v.ok) {
      log.warn('hub.agent: validation failed; dropping', { error: v.error });
      return null;
    }

    const rankedAt = Date.now();
    const taskMeta = new Map(tasksForPrompt.map((t) => [t.task_ref, t]));
    const rankingRows: RankingRow[] = [];
    const cards: { hot: HubTaskCard[]; warm: HubTaskCard[]; cool: HubTaskCard[] } = {
      hot: [],
      warm: [],
      cool: [],
    };
    for (const bucket of BUCKETS) {
      const entries = raw.buckets[bucket] ?? [];
      for (const e of entries) {
        const meta = taskMeta.get(e.task_ref);
        if (!meta) continue; // validated above; this is paranoia
        const rationale =
          bucket === 'cool' ? null : ((e as { rationale?: string }).rationale ?? null);
        rankingRows.push({
          version: 0, // assigned by writeRankingsTx
          task_ref: e.task_ref,
          task_origin: meta.task_origin as TaskOrigin,
          task_id: meta.task_id,
          session_id: meta.session_id,
          project_path: meta.project_path,
          bucket,
          rank_in_bucket: e.rank_in_bucket,
          rationale,
          signals_summary:
            raw.signals_summary && raw.signals_summary.length > 0
              ? JSON.stringify(raw.signals_summary)
              : null,
          ranked_at: rankedAt,
        });
        cards[bucket].push({
          task_ref: e.task_ref,
          task_origin: meta.task_origin as TaskOrigin,
          task_id: meta.task_id,
          session_id: meta.session_id,
          project_path: meta.project_path,
          bucket,
          rank_in_bucket: e.rank_in_bucket,
          rationale,
        });
      }
    }
    // sort by rank_in_bucket per bucket so payload is presentation-ready
    for (const b of BUCKETS) cards[b].sort((a, c) => a.rank_in_bucket - c.rank_in_bucket);

    const audit: HistoryRow = {
      version: 0, // assigned by writeRankingsTx
      ran_at: rankedAt,
      model_used: model,
      trigger_batch_size: batch.length,
      trigger_event_ids: JSON.stringify(batch.map((e) => e.id)),
      input_signal_ids: JSON.stringify(user_signals.map((s) => s.id)),
      ranking_summary: JSON.stringify({
        counts: { hot: cards.hot.length, warm: cards.warm.length, cool: cards.cool.length },
        top: [...cards.hot, ...cards.warm].slice(0, 5).map((c) => c.task_ref),
      }),
      duration_ms: Date.now() - t0,
      tokens_in: msg.usage?.input_tokens ?? null,
      tokens_out: msg.usage?.output_tokens ?? null,
      cache_read_tokens: msg.usage?.cache_read_input_tokens ?? null,
      cache_write_tokens: msg.usage?.cache_creation_input_tokens ?? null,
      notes: raw.notes,
    };

    const snapshot: HubSnapshot = { version: 0, ranked_at: rankedAt, buckets: cards };
    return { snapshot, rankingRows, audit };
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'AbortError') {
      log.info('hub.agent: aborted during shutdown grace');
    } else {
      log.warn('hub.agent: messages.create failed', { err: (err as Error).message });
    }
    return null;
  } finally {
    inflight.delete(ctrl);
  }
}
