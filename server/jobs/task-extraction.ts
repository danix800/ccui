/**
 * Unified Task Layer S2 — LLM task extractor (pure function).
 *
 * Extracts ad-hoc tasks from a session's recent conversation tail using Haiku
 * 4.5 with prompt caching. The system prompt + few-shot examples are cached
 * (cache_control: ephemeral) so repeated extractions across sessions only pay
 * input-token cost for the small dynamic suffix (existing-tasks JSON +
 * conversation tail).
 *
 * Pure / injectable: the Anthropic client is a parameter, not a module-level
 * singleton. Tests pass a mocked client. Production callers construct one
 * client per process and reuse it.
 *
 * Error isolation:
 *   - JSON parse failure → returns { tasks: [], parse_error: true }, no throw.
 *     Caller (archaeology pipeline) logs and continues.
 *   - Confidence < 0.6 → silently dropped per spec.
 *   - Empty/missing tasks key → returns empty array.
 *
 * Reference: docs/superpowers/specs/2026-06-04-unified-task-layer-design.md
 * Appendix A (prompt body verbatim).
 */

import { createLogger } from '@server/utils/logger';

import type Anthropic from '@anthropic-ai/sdk';

const log = createLogger(import.meta.url);

// ============================================================================
// Public types
// ============================================================================

export type ExtractedStatus = 'pending' | 'in_progress' | 'completed' | 'abandoned';

export interface ExtractedTask {
  content: string;
  active_form: string;
  status: ExtractedStatus;
  ordinal: number;
  confidence: number;
}

export interface MessageTailEntry {
  role: 'user' | 'assistant' | 'human';
  content: string;
}

export interface ExtractArgs {
  session_id: string;
  project_path: string;
  /** Most recent N conversation turns (caller decides N — spec default 30). */
  message_tail: MessageTailEntry[];
  /**
   * JSON-encoded array of summaries the LLM should NOT re-extract.
   * Pass '[]' if no prior tasks. Caller is responsible for de-duplication
   * downstream too (DB insert is idempotent on (session_id, content)).
   */
  existing_tasks_json: string;
  /** Injected Anthropic SDK client. */
  anthropic: Anthropic;
  /** Optional override; defaults to claude-haiku-4-5. */
  model?: string;
  /** Max output tokens; defaults to 2048 per spec. */
  max_tokens?: number;
}

export interface ExtractResult {
  tasks: ExtractedTask[];
  /** True if LLM output did not parse as JSON; caller can log and skip. */
  parse_error?: boolean;
  /** Pass-through usage for caching evidence / cost accounting. */
  usage?: {
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    input_tokens?: number;
    output_tokens?: number;
  };
}

// ============================================================================
// Prompt blocks (cached on every call via cache_control: ephemeral)
// ============================================================================

/**
 * SYSTEM_PROMPT — stable across all extraction calls. Cached as the last block
 * of `system` so cache_read fires for every subsequent extraction in a 5-min
 * window.
 */
export const SYSTEM_PROMPT = `You are a task extraction assistant for Claude Code UI. Given a tail of conversation
between a human user and Claude, identify discrete, user-facing work items (tasks)
that the user is asking Claude to do or that Claude has committed to doing.

Output STRICT JSON matching this schema:
{
  "tasks": [
    {
      "content": "imperative form, <= 80 chars (e.g. 'Fix login redirect bug')",
      "active_form": "present continuous form, <= 80 chars (e.g. 'Fixing login redirect bug')",
      "status": "pending" | "in_progress" | "completed" | "abandoned",
      "ordinal": <integer, 0-indexed in the order tasks appear>,
      "confidence": <float 0..1, your confidence this is a real task vs noise>
    }
  ]
}

Rules:
- A task is a concrete action with a recognizable completion criterion.
  GOOD: "Add dark mode toggle to settings page"
  BAD:  "Discuss UI improvements" (too vague, not actionable)
- If Claude has already completed an action in the visible conversation, mark status='completed'.
- If Claude is mid-investigation, mark status='in_progress'.
- If the user asked but Claude hasn't started, mark status='pending'.
- If the user changed their mind or cancelled, mark status='abandoned'.
- Confidence < 0.6 means borderline; the caller will drop those.
- Do NOT invent tasks. Better to return empty than to hallucinate.
- Do NOT include tasks already present in the EXISTING_TASKS list below
  (they were extracted by previous runs; you only add NEW ones).
- Output ONLY the JSON object. No prose, no markdown fences.`;

/**
 * FEW_SHOT_BLOCK — stable few-shot examples cached on the first user message.
 * Kept separate from SYSTEM_PROMPT so the two breakpoints make full use of the
 * 4-breakpoint cache_control budget.
 */
export const FEW_SHOT_BLOCK = `FEW-SHOT EXAMPLE 1:
Input messages:
  user: "登录后跳错页了，能修一下吗"
  assistant: "我看了一下，问题在 src/auth/redirect.ts line 42，已经改了。要不要顺便加个测试？"
  user: "加吧"
  assistant: "好的，写测试中..."

Expected output:
{
  "tasks": [
    {"content":"Fix login redirect bug in auth/redirect.ts","active_form":"Fixing login redirect bug","status":"completed","ordinal":0,"confidence":0.95},
    {"content":"Add regression test for login redirect fix","active_form":"Adding regression test","status":"in_progress","ordinal":1,"confidence":0.9}
  ]
}

FEW-SHOT EXAMPLE 2 (noise → empty):
Input messages:
  user: "今天天气真好"
  assistant: "确实，最近降温了"

Expected output:
{ "tasks": [] }

FEW-SHOT EXAMPLE 3 (cancelled task):
Input messages:
  user: "把日志改成 JSON 格式"
  assistant: "开始改..."
  user: "等等，先不改了，业务那边还没决定"

Expected output:
{
  "tasks": [
    {"content":"Switch logger output to JSON format","active_form":"Switching logger output to JSON","status":"abandoned","ordinal":0,"confidence":0.85}
  ]
}`;

const DEFAULT_MODEL = 'claude-haiku-4-5';
const DEFAULT_MAX_TOKENS = 2048;
const MIN_CONFIDENCE = 0.6;

// ============================================================================
// Implementation
// ============================================================================

function formatMessageTail(tail: MessageTailEntry[]): string {
  return tail
    .map((m) => {
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      return `  ${role}: ${m.content}`;
    })
    .join('\n');
}

function parseLLMResponse(text: string): { tasks: ExtractedTask[]; ok: boolean } {
  try {
    const parsed = JSON.parse(text) as { tasks?: unknown };
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) {
      return { tasks: [], ok: true }; // valid JSON but no tasks array
    }
    const tasks: ExtractedTask[] = [];
    for (const raw of parsed.tasks) {
      if (!raw || typeof raw !== 'object') continue;
      const t = raw as Record<string, unknown>;
      if (
        typeof t.content !== 'string' ||
        typeof t.active_form !== 'string' ||
        typeof t.status !== 'string' ||
        typeof t.ordinal !== 'number' ||
        typeof t.confidence !== 'number'
      ) {
        continue;
      }
      const status = t.status as ExtractedStatus;
      if (!['pending', 'in_progress', 'completed', 'abandoned'].includes(status)) continue;
      tasks.push({
        content: t.content,
        active_form: t.active_form,
        status,
        ordinal: Math.floor(t.ordinal),
        confidence: t.confidence,
      });
    }
    return { tasks, ok: true };
  } catch {
    return { tasks: [], ok: false };
  }
}

/**
 * Extract tasks from a session's conversation tail using Haiku + prompt cache.
 *
 * Cache layout (2 of 4 breakpoints used):
 *   system   : [ SYSTEM_PROMPT     ] cache_control: ephemeral
 *   user msg : [ FEW_SHOT_BLOCK    ] cache_control: ephemeral
 *              [ dynamic suffix    ]  (no cache_control → must be last)
 *
 * On the second extraction within ~5 minutes, the LLM call sees
 * cache_read_input_tokens > 0 for SYSTEM_PROMPT + FEW_SHOT_BLOCK and only
 * pays full input cost on the small dynamic suffix.
 */
export async function extractTasksFromSession(args: ExtractArgs): Promise<ExtractResult> {
  const {
    session_id,
    project_path,
    message_tail,
    existing_tasks_json,
    anthropic,
    model = DEFAULT_MODEL,
    max_tokens = DEFAULT_MAX_TOKENS,
  } = args;

  log.debug('extractTasksFromSession.start', {
    session_id,
    project_path,
    tail_count: message_tail.length,
    existing_chars: existing_tasks_json.length,
    model,
  });

  const dynamicSuffix = `USER:
EXISTING_TASKS (already in DB, do not re-extract):
${existing_tasks_json}

CONVERSATION_TAIL (most recent ${message_tail.length} messages):
${formatMessageTail(message_tail)}

Now extract from the actual conversation above.`;

  // Anthropic SDK's static types don't include cache_control on TextBlockParam
  // in older minor versions; cast to keep TS quiet without weakening the call
  // shape. The runtime SDK ignores unknown fields gracefully and the API does
  // honor cache_control.
  type ClientCreateArgs = Parameters<Anthropic['messages']['create']>[0];
  const createParams = {
    model,
    max_tokens,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'text', text: FEW_SHOT_BLOCK, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: dynamicSuffix },
        ],
      },
    ],
  } as unknown as ClientCreateArgs;

  let response: Awaited<ReturnType<Anthropic['messages']['create']>>;
  try {
    response = await anthropic.messages.create(createParams);
  } catch (err) {
    log.warn('extractTasksFromSession.llm_error', { session_id, err: (err as Error).message });
    return { tasks: [], parse_error: false };
  }

  // SDK union: streaming response vs Message. We only call non-streaming, so
  // a Message is what comes back. Defensive narrowing for TS.
  const message = response as unknown as {
    content: Array<{ type: string; text?: string }>;
    usage?: ExtractResult['usage'];
    stop_reason?: string;
  };

  const textBlock = message.content.find((c) => c.type === 'text');
  if (!textBlock || typeof textBlock.text !== 'string') {
    log.warn('extractTasksFromSession.no_text_block', { session_id });
    return { tasks: [], parse_error: true, usage: message.usage };
  }

  const { tasks: rawTasks, ok } = parseLLMResponse(textBlock.text);
  if (!ok) {
    log.warn('extractTasksFromSession.json_parse_failed', {
      session_id,
      preview: textBlock.text.slice(0, 200),
    });
    return { tasks: [], parse_error: true, usage: message.usage };
  }

  const filtered = rawTasks.filter((t) => t.confidence >= MIN_CONFIDENCE);

  log.info('extractTasksFromSession.done', {
    session_id,
    raw_count: rawTasks.length,
    kept_count: filtered.length,
    cache_read: message.usage?.cache_read_input_tokens ?? 0,
    cache_creation: message.usage?.cache_creation_input_tokens ?? 0,
  });

  return { tasks: filtered, usage: message.usage };
}
