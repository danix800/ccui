// server/services/hub-agent/prompt-builder.ts
//
// S5b §8.1 — assemble the Anthropic SDK params for one Hub Agent call.
//
// Returns:
//   - `system`: 3 cacheable text blocks (system role, past rankings, active
//     user signals). Each marked `cache_control: { type: 'ephemeral' }` so
//     the LLM-side cache can hit on next call when only the FRESH tail
//     changes (spec §8.1, prompt cache observability via cache_read_tokens).
//   - `messages`: 1 user message containing the 3 FRESH sections (current
//     task list, recent triage rows, batch events).
//
// Templating: the system role text is loaded once from prompts/hub-rank.md
// and {{HOT_BUCKET_MAX}}/{{WARM_BUCKET_MAX}}/{{MAX_TASKS_IN_PROMPT}}
// placeholders are interpolated per call.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createLogger } from '@server/utils/logger';

import type { HistoryRow, UserSignal } from '@server/services/hub-agent/types';
import type { UnifiedTask } from '@server/services/unified-task-service';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATE_PATH = path.join(__dirname, 'prompts', 'hub-rank.md');

let cachedTemplate: string | null = null;
function loadTemplate(): string {
  if (cachedTemplate !== null) return cachedTemplate;
  cachedTemplate = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  return cachedTemplate;
}

export interface PromptInputTask {
  task_ref: string;
  task_origin: 'pge' | 'session' | 'scheduled';
  task_id: string;
  session_id: string | null;
  project_path: string | null;
  content: string;
  status: string;
  updated_at: number;
  created_at: number;
}

export interface TriageDigest {
  id: number;
  type: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface BuildPromptInput {
  cfg: HubAgentConfig;
  history: HistoryRow[];
  user_signals: UserSignal[];
  tasks: PromptInputTask[];
  recent_triage: TriageDigest[];
  batch_events: Array<{ id: number; event_type: string; payload?: unknown }>;
}

export interface PromptBlock {
  type: 'text';
  text: string;
  cache_control: { type: 'ephemeral' };
}

export interface BuiltPrompt {
  system: PromptBlock[];
  messages: Array<{ role: 'user'; content: string }>;
}

function renderSystemRole(cfg: HubAgentConfig): string {
  return loadTemplate()
    .replace(/\{\{HOT_BUCKET_MAX\}\}/g, String(cfg.hot_bucket_max))
    .replace(/\{\{WARM_BUCKET_MAX\}\}/g, String(cfg.warm_bucket_max))
    .replace(/\{\{MAX_TASKS_IN_PROMPT\}\}/g, String(cfg.max_tasks_in_prompt));
}

function safeParse(s: string | null): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

function summarizeHistory(history: HistoryRow[]): string {
  if (history.length === 0) return '## Past rankings (none yet)';
  const items = history.map((h) => ({
    v: h.version,
    ran_at: h.ran_at,
    model: h.model_used,
    summary: safeParse(h.ranking_summary),
    notes: h.notes,
  }));
  return `## Past rankings (last ${history.length})\n${JSON.stringify(items, null, 2)}`;
}

function summarizeUserSignals(signals: UserSignal[]): string {
  if (signals.length === 0) return '## Active user signals (none)';
  return `## Active user signals (current)\n${JSON.stringify(signals, null, 2)}`;
}

export function buildPrompt(input: BuildPromptInput): BuiltPrompt {
  const { cfg, history, user_signals, tasks, recent_triage, batch_events } = input;

  const systemRole = renderSystemRole(cfg);
  const historyBlock = summarizeHistory(history);
  const signalsBlock = summarizeUserSignals(user_signals);

  const cappedTasks = tasks
    .slice() // don't mutate caller
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, cfg.max_tasks_in_prompt);

  const freshUser = [
    `## Recent triage rows (last 24h)\n${JSON.stringify(recent_triage, null, 2)}`,
    `## Batch events that triggered this run\n${JSON.stringify(batch_events, null, 2)}`,
    `## Current task list (max ${cfg.max_tasks_in_prompt}, sorted by updated_at desc)\n${JSON.stringify(cappedTasks, null, 2)}`,
  ].join('\n\n');

  log.debug('hub.prompt: built', {
    tasks_in: tasks.length,
    tasks_capped: cappedTasks.length,
    history_in: history.length,
    user_signals: user_signals.length,
    batch_events: batch_events.length,
  });

  return {
    system: [
      { type: 'text', text: systemRole, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: historyBlock, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: signalsBlock, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: freshUser }],
  };
}

/** Adapter for callers holding raw UnifiedTask[] from S1. */
export function toPromptInputTasks(
  tasks: UnifiedTask[],
  taskRef: (t: UnifiedTask) => string
): PromptInputTask[] {
  return tasks.map((t) => ({
    task_ref: taskRef(t),
    task_origin: t.origin,
    task_id: t.id,
    session_id: t.session_id,
    project_path: t.project_path,
    content: t.content,
    status: t.status,
    updated_at: t.updated_at,
    created_at: t.created_at,
  }));
}
