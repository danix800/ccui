// server/services/conductor/spawner.ts
//
// S5 §9 — single-shot Claude SDK call. NOT a CCUI session: no DB row, no
// SSE plumbing, no MCP injection. Mirrors task-extraction.ts:556-563
// for the cached-Anthropic + dynamic-import pattern.
//
// §9 patch: each call gets a fresh AbortController; controller is added to
// a module-level Set<AbortController> and removed in a `finally` clause —
// long-running servers must not leak controllers. stopConductor (§14)
// iterates the survivors and calls .abort() on each, then races settlement
// against cfg.shutdown_grace_seconds via inflightSettled().

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseTriagePayload } from '@server/services/conductor/parser';
import { batchSeverity } from '@server/services/conductor/severity';
import { createLogger } from '@server/utils/logger';

import type Anthropic from '@anthropic-ai/sdk';
import type { ConductorConfig } from '@server/services/conductor/config';
import type { ConductorContext, TriagePayload } from '@server/services/conductor/types';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROMPT_PATH = path.join(__dirname, 'prompts', 'triage.md');

let cachedPrompt: string | null = null;
function loadPrompt(): string {
  if (cachedPrompt !== null) return cachedPrompt;
  cachedPrompt = fs.readFileSync(PROMPT_PATH, 'utf8');
  return cachedPrompt;
}

let cachedAnthropic: Anthropic | null = null;
async function getOrCreateAnthropic(): Promise<Anthropic | null> {
  if (cachedAnthropic) return cachedAnthropic;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  // Dynamic import — keeps cold-start cheap when ANTHROPIC_API_KEY is unset
  // (e.g. local dev without LLM access). Mirrors task-extraction.ts:561.
  const { default: AnthropicSdk } = await import('@anthropic-ai/sdk');
  cachedAnthropic = new AnthropicSdk({ apiKey });
  return cachedAnthropic;
}

// In-flight tracker — see §9 + §14 shutdown grace.
//
// Invariant: every spawnTriageSession call MUST appear in `inflight` for at
// most the duration of its messages.create() promise. The finally block
// guarantees removal on success / failure / abort. Violations leak
// AbortControllers and break stopConductor's shutdown wait.
const inflight = new Set<AbortController>();

export function inflightCount(): number {
  return inflight.size;
}

export function abortAllInflight(): void {
  for (const c of inflight) {
    try {
      c.abort();
    } catch {
      // ignore — controller already aborted or in a torn-down state
    }
  }
}

/**
 * Resolve when the inflight Set drains. Used by stopConductor (§14) inside
 * a Promise.race with a shutdown_grace_seconds sleep so a hung Anthropic
 * request doesn't block server shutdown.
 *
 * We don't hold the messages.create() promises themselves — polling is the
 * simplest way to react to the finally-driven Set drain. 25ms is fine
 * because shutdown grace is on the order of seconds.
 */
export function inflightSettled(): Promise<unknown[]> {
  return new Promise((resolve) => {
    const tick = (): void => {
      if (inflight.size === 0) {
        resolve([]);
        return;
      }
      setTimeout(tick, 25).unref?.();
    };
    tick();
  });
}

function renderPrompt(ctx: ConductorContext, latest_source_signal_id: number): string {
  const tpl = loadPrompt();
  const sessionMissingMarker = ctx.session_missing
    ? 'NOTE: the target session no longer exists in the database. It may have been deleted while this signal was pending. Recommend `recommended_action: "other"` with a rationale explaining the orphan signal.'
    : '';
  return tpl
    .replace(/\{\{TARGET_SESSION_ID\}\}/g, ctx.target_session_id)
    .replace(/\{\{LATEST_SOURCE_SIGNAL_ID\}\}/g, String(latest_source_signal_id))
    .replace(/\{\{BATCH_JSON\}\}/g, JSON.stringify(ctx.batch, null, 2))
    .replace(/\{\{EVENTS_JSON\}\}/g, JSON.stringify(ctx.recent_events, null, 2))
    .replace(
      /\{\{FL_JSON\}\}/g,
      ctx.fl_snapshot ? JSON.stringify(ctx.fl_snapshot, null, 2) : 'none'
    )
    .replace(/\{\{CHAT_JSON\}\}/g, JSON.stringify(ctx.chat_tail, null, 2))
    .replace(/\{\{#IF SESSION_MISSING\}\}[\s\S]*?\{\{\/IF\}\}/g, sessionMissingMarker);
}

export async function spawnTriageSession(
  ctx: ConductorContext,
  cfg: ConductorConfig
): Promise<TriagePayload | null> {
  // Trial test-mode shims (vc-17, vc-35). NEVER active in production.
  const spyPath =
    process.env.NODE_ENV !== 'production' ? process.env.CONDUCTOR_SPAWNER_SPY : undefined;
  const stubPath =
    process.env.NODE_ENV !== 'production' ? process.env.CONDUCTOR_LLM_STUB : undefined;

  const severity = batchSeverity(ctx.batch);
  const model = severity === 'high' ? cfg.model_high : cfg.model_normal;
  const latest = ctx.batch.length > 0 ? ctx.batch[ctx.batch.length - 1].source_signal_id : 0;
  const lastSignalType = ctx.batch.length > 0 ? ctx.batch[ctx.batch.length - 1].payload_type : '';
  const prompt = renderPrompt(ctx, latest);

  if (spyPath) {
    try {
      const ctxHash = crypto.createHash('sha1').update(prompt).digest('hex').slice(0, 12);
      fs.appendFileSync(
        spyPath,
        JSON.stringify({ ts: Date.now(), model, ctx_hash: ctxHash, signal_type: lastSignalType }) +
          '\n'
      );
      log.info('conductor.spawner.spy_activated', { spyPath, model });
    } catch (err) {
      log.warn('conductor.spawner.spy_write_failed', { err: (err as Error).message });
    }
  }

  if (stubPath) {
    try {
      const stubText = fs.readFileSync(stubPath, 'utf8');
      log.info('conductor.spawner.stub_activated', { stubPath });
      return parseTriagePayload(stubText, {
        target_session_id: ctx.target_session_id,
        source_signal_id: latest,
      });
    } catch (err) {
      log.warn('conductor.spawner.stub_read_failed', { err: (err as Error).message });
      return null;
    }
  }

  const anthropic = await getOrCreateAnthropic();
  if (!anthropic) {
    log.warn('conductor.spawner: ANTHROPIC_API_KEY missing, skipping triage');
    return null;
  }

  const ctrl = new AbortController();
  inflight.add(ctrl);

  try {
    type ClientCreateArgs = Parameters<Anthropic['messages']['create']>[0];
    const params = {
      model,
      max_tokens: 2048,
      system: prompt,
      messages: [{ role: 'user' as const, content: 'Please produce the triage JSON now.' }],
    } as unknown as ClientCreateArgs;

    const response = await anthropic.messages.create(params, { signal: ctrl.signal });
    const msg = response as unknown as { content: Array<{ type: string; text?: string }> };
    const firstText = msg.content.find((b) => b.type === 'text')?.text ?? '';
    return parseTriagePayload(firstText, {
      target_session_id: ctx.target_session_id,
      source_signal_id: latest,
    });
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'AbortError') {
      log.info('conductor.spawner: aborted during shutdown grace', {
        target_session_id: ctx.target_session_id,
      });
    } else {
      log.warn('conductor.spawner: messages.create failed', {
        err: (err as Error).message,
        target_session_id: ctx.target_session_id,
      });
    }
    return null;
  } finally {
    inflight.delete(ctrl);
  }
}
