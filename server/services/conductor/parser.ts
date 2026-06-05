// server/services/conductor/parser.ts
//
// S5 §10 — strict JSON schema validation of the triage SDK output.
//
// The LLM's first text block is expected to be a JSON object matching
// TriagePayload. We strip markdown fences defensively (some models wrap
// output despite the prompt asking them not to), then validate:
//   - severity in SEVERITIES
//   - recommended_action in RECOMMENDED_ACTIONS
//   - target_session_id + source_signal_id echo the input context exactly
//     (anti-confabulation guard)
//   - rationale non-empty
//   - next_steps non-empty array, every entry shape-valid

import {
  RECOMMENDED_ACTIONS,
  SEVERITIES,
  type RecommendedAction,
  type Severity,
  type TriageNextStep,
  type TriagePayload,
} from '@server/services/conductor/types';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const VALID_OWNERS = new Set(['user', 'agent', 'system']);
const VALID_URGENCIES = new Set(['now', 'soon', 'later']);

export interface EchoFields {
  target_session_id: string;
  source_signal_id: number;
}

function stripFences(text: string): string {
  let t = text.trim();
  if (t.startsWith('```')) {
    // Drop leading fence line (```json or ```)
    const firstNl = t.indexOf('\n');
    if (firstNl !== -1) t = t.slice(firstNl + 1);
    if (t.endsWith('```')) t = t.slice(0, -3);
  }
  return t.trim();
}

function isTriageNextStep(v: unknown): v is TriageNextStep {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.step === 'string' &&
    o.step.length > 0 &&
    typeof o.owner === 'string' &&
    VALID_OWNERS.has(o.owner) &&
    typeof o.urgency === 'string' &&
    VALID_URGENCIES.has(o.urgency)
  );
}

export function parseTriagePayload(text: string, echo: EchoFields): TriagePayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFences(text));
  } catch (err) {
    log.warn('conductor.parser: JSON.parse failed', { err, head: text.slice(0, 200) });
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;

  if (typeof o.severity !== 'string' || !(SEVERITIES as readonly string[]).includes(o.severity)) {
    log.warn('conductor.parser: invalid severity', { severity: o.severity });
    return null;
  }
  if (
    typeof o.recommended_action !== 'string' ||
    !(RECOMMENDED_ACTIONS as readonly string[]).includes(o.recommended_action)
  ) {
    log.warn('conductor.parser: invalid recommended_action', { action: o.recommended_action });
    return null;
  }
  if (o.target_session_id !== echo.target_session_id) {
    log.warn('conductor.parser: target_session_id mismatch', {
      got: o.target_session_id,
      want: echo.target_session_id,
    });
    return null;
  }
  if (o.source_signal_id !== echo.source_signal_id) {
    log.warn('conductor.parser: source_signal_id mismatch', {
      got: o.source_signal_id,
      want: echo.source_signal_id,
    });
    return null;
  }
  if (typeof o.rationale !== 'string' || o.rationale.length === 0) return null;
  if (!Array.isArray(o.next_steps) || o.next_steps.length === 0) return null;
  if (!o.next_steps.every(isTriageNextStep)) return null;

  return {
    severity: o.severity as Severity,
    recommended_action: o.recommended_action as RecommendedAction,
    target_session_id: o.target_session_id,
    source_signal_id: o.source_signal_id,
    rationale: o.rationale,
    next_steps: o.next_steps as TriageNextStep[],
  };
}
