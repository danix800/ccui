/**
 * Regression: Unified Task Layer S2 — task extractor pure function (Phase 3 / Task 3.2).
 *
 * extractTasksFromSession() takes a session id, project path, message tail, and
 * existing task summaries; calls Anthropic Haiku 4.5 with prompt caching on the
 * system + few-shot blocks; parses strict JSON; drops confidence < 0.6; dedupes
 * against existing tasks; returns an array of ExtractedTask.
 *
 * Anthropic client is injected (DI) — tests pass a mocked client so no real
 * network call happens.
 */
import { jest } from '@jest/globals';

import type Anthropic from '@anthropic-ai/sdk';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { extractTasksFromSession, SYSTEM_PROMPT, FEW_SHOT_BLOCK } =
  await import('@server/jobs/task-extraction');

interface MockUsage {
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
}

interface MockTextBlock {
  type: 'text';
  text: string;
}

function mockAnthropicReturning(
  responseJson: string,
  usage: MockUsage = {}
): { client: Anthropic; calls: jest.Mock } {
  const create = jest.fn(async () => ({
    content: [{ type: 'text', text: responseJson } satisfies MockTextBlock],
    usage: {
      cache_creation_input_tokens: usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: usage.cache_read_input_tokens ?? 0,
      input_tokens: usage.input_tokens ?? 100,
      output_tokens: usage.output_tokens ?? 50,
    },
    stop_reason: 'end_turn',
  }));
  // Minimal stub matching the shape Anthropic SDK exposes for messages.create
  const client = { messages: { create } } as unknown as Anthropic;
  return { client, calls: create };
}

describe('extractTasksFromSession — basic shape', () => {
  it('returns extracted tasks parsed from valid JSON response', async () => {
    const { client } = mockAnthropicReturning(
      JSON.stringify({
        tasks: [
          {
            content: 'Fix login redirect bug',
            active_form: 'Fixing login redirect bug',
            status: 'completed',
            ordinal: 0,
            confidence: 0.95,
          },
        ],
      })
    );
    const result = await extractTasksFromSession({
      session_id: 'sess-1',
      project_path: '/p',
      message_tail: [
        { role: 'user', content: '登录跳错页了' },
        { role: 'assistant', content: '已修复 src/auth/redirect.ts' },
      ],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].content).toBe('Fix login redirect bug');
    expect(result.tasks[0].status).toBe('completed');
  });

  it('drops tasks with confidence < 0.6', async () => {
    const { client } = mockAnthropicReturning(
      JSON.stringify({
        tasks: [
          {
            content: 'Solid task',
            active_form: 'Doing solid',
            status: 'pending',
            ordinal: 0,
            confidence: 0.9,
          },
          {
            content: 'Borderline noise',
            active_form: 'Doing noise',
            status: 'pending',
            ordinal: 1,
            confidence: 0.4,
          },
        ],
      })
    );
    const result = await extractTasksFromSession({
      session_id: 'sess-2',
      project_path: '/p',
      message_tail: [{ role: 'user', content: 'hi' }],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].content).toBe('Solid task');
  });

  it('returns empty array when LLM returns { "tasks": [] }', async () => {
    const { client } = mockAnthropicReturning('{"tasks":[]}');
    const result = await extractTasksFromSession({
      session_id: 'sess-3',
      project_path: '/p',
      message_tail: [{ role: 'user', content: '天气真好' }],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    expect(result.tasks).toHaveLength(0);
  });

  it('returns empty array and warning on JSON parse failure (does not throw)', async () => {
    const { client } = mockAnthropicReturning('not valid json {{{ ');
    const result = await extractTasksFromSession({
      session_id: 'sess-4',
      project_path: '/p',
      message_tail: [{ role: 'user', content: 'hi' }],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    expect(result.tasks).toHaveLength(0);
    expect(result.parse_error).toBe(true);
  });
});

describe('extractTasksFromSession — prompt caching evidence', () => {
  it('passes cache_control: ephemeral on the system block', async () => {
    const { client, calls } = mockAnthropicReturning('{"tasks":[]}');
    await extractTasksFromSession({
      session_id: 'sess-c1',
      project_path: '/p',
      message_tail: [{ role: 'user', content: 'hi' }],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    const callArg = calls.mock.calls[0][0] as {
      system: Array<{ type: string; text: string; cache_control?: { type: string } }>;
    };
    expect(Array.isArray(callArg.system)).toBe(true);
    // Last system block carries cache_control: ephemeral (caches system prompt)
    const last = callArg.system[callArg.system.length - 1];
    expect(last.cache_control).toEqual({ type: 'ephemeral' });
    expect(last.text).toContain('task extraction assistant');
  });

  it('passes cache_control on the few-shot block in the first user message', async () => {
    const { client, calls } = mockAnthropicReturning('{"tasks":[]}');
    await extractTasksFromSession({
      session_id: 'sess-c2',
      project_path: '/p',
      message_tail: [{ role: 'user', content: 'hi' }],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    const callArg = calls.mock.calls[0][0] as {
      messages: Array<{
        role: string;
        content: Array<{ type: string; text: string; cache_control?: { type: string } }>;
      }>;
    };
    const firstUser = callArg.messages[0];
    expect(firstUser.role).toBe('user');
    // First block (few-shot) caches; final block (dynamic) does NOT cache.
    const fewShotBlock = firstUser.content.find((c) => c.text === FEW_SHOT_BLOCK);
    expect(fewShotBlock).toBeDefined();
    expect(fewShotBlock!.cache_control).toEqual({ type: 'ephemeral' });
    const dynamicBlock = firstUser.content[firstUser.content.length - 1];
    expect(dynamicBlock.cache_control).toBeUndefined();
  });

  it('uses claude-haiku-4-5 by default', async () => {
    const { client, calls } = mockAnthropicReturning('{"tasks":[]}');
    await extractTasksFromSession({
      session_id: 'sess-c3',
      project_path: '/p',
      message_tail: [{ role: 'user', content: 'hi' }],
      existing_tasks_json: '[]',
      anthropic: client,
    });
    const callArg = calls.mock.calls[0][0] as { model: string };
    expect(callArg.model).toBe('claude-haiku-4-5');
  });
});

describe('extractTasksFromSession — sanity exports', () => {
  it('SYSTEM_PROMPT is a non-empty string mentioning JSON schema', () => {
    expect(SYSTEM_PROMPT.length).toBeGreaterThan(100);
    expect(SYSTEM_PROMPT).toMatch(/JSON/i);
    expect(SYSTEM_PROMPT).toMatch(/confidence/i);
  });

  it('FEW_SHOT_BLOCK is a non-empty string containing few-shot examples', () => {
    expect(FEW_SHOT_BLOCK.length).toBeGreaterThan(100);
    expect(FEW_SHOT_BLOCK).toMatch(/FEW-SHOT EXAMPLE/);
  });
});
