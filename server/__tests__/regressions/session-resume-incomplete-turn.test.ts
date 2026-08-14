/**
 * Regression test: resume must skip "interrupted" assistant turns and
 * sanitize externally-supplied `resumeSessionAt` (UI rewind) targets.
 *
 * Production bug (server.log + JSONL of a real frozen session):
 *   [ERROR] [core] SDK query error: err=Claude Code returned an error result:
 *     No message found with message.uuid of: 3b5415f2-98f0-47af-b38a-b6ab35e72f53
 *
 * Root cause: when the network drops mid-stream, the JSONL records:
 *   (a) a synthetic api_error assistant entry (`isApiErrorMessage: true`)
 *   (b) AND a *preceding* assistant entry with content=[thinking only],
 *       `stop_reason: null` — the model started generating but was cut off.
 *
 * The SDK's loadConversationForResume (`ht`) prunes BOTH kinds of turns when
 * rebuilding `w.messages`.  Our previous `getLatestLeafUuid` only filtered
 * the api_error half, so it happily returned the interrupted thinking-only
 * uuid → SDK then rejected it.  Additionally, when the user manually rewinds
 * to escape a frozen session, the explicit `resumeSessionAt` they pick may
 * itself be one of these phantom uuids → same SDK error.
 *
 * Fix:
 *   1. `getLatestLeafUuid` now also skips assistant entries whose
 *      `message.stop_reason === null`.
 *   2. New `validateResumeUuid` mirrors the same skip rules so
 *      `queryClaudeSDK` can sanitize an externally-supplied resume target,
 *      falling back to the nearest valid leaf before it.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { SessionEntryCache } = await import('@server/services/session-entry-cache');

function writeJsonlFile(filePath: string, entries: object[]): void {
  const content = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
  fs.writeFileSync(filePath, content, 'utf8');
}

/**
 * Mirrors the real JSONL tail captured from a frozen production session
 * (7a508071-1619-4616-a7cb-b18430b94e06.jsonl, lines 1530-1535):
 *   L1530 assistant tool_use      ← uuid-tool-use
 *   L1531 user      tool_result   ← uuid-tool-result  (last good leaf)
 *   L1532 attachment              ← skipped
 *   L1533 attachment              ← skipped
 *   L1534 assistant thinking-only, stop_reason:null   ← the bug — must skip
 *   L1535 assistant isApiErrorMessage:true            ← already skipped
 *
 * Plus (from 80124523-b4da-4d38-93db-893794829241.jsonl, uuid=4cb43405):
 *   assistant thinking-only, stop_reason field ABSENT ← same bug, second variant
 *
 * A completed assistant turn always ends in a `text` or `tool_use` content
 * block.  A content array that contains ONLY `thinking` blocks means the model
 * started reasoning and was cut off before producing any visible output — the
 * SDK's loadConversationForResume prunes these regardless of whether
 * `stop_reason` was written as `null` or omitted entirely.
 */
function realWorldTail(): object[] {
  return [
    {
      uuid: 'uuid-tool-use',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'tool-1', name: 'Bash', input: {} }],
        stop_reason: 'tool_use',
      },
    },
    {
      uuid: 'uuid-tool-result',
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'ok' }],
      },
    },
    { uuid: 'uuid-att-1', type: 'attachment' },
    { uuid: 'uuid-att-2', type: 'attachment' },
    {
      uuid: 'uuid-incomplete-thinking',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '', signature: 'sig' }],
        // Variant A: SDK writes stop_reason: null on interrupted turns.
        stop_reason: null,
        model: 'claude-opus-4-7',
      },
    },
    {
      uuid: 'uuid-incomplete-thinking-no-stop-reason',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '', signature: 'sig2' }],
        // Variant B: some SDK versions omit stop_reason entirely on interrupted
        // turns.  The content shape (thinking-only) is still the ground truth.
        model: 'claude-opus-4-7',
      },
    },
    {
      uuid: 'uuid-api-error',
      type: 'assistant',
      isApiErrorMessage: true,
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'API Error: terminated' }],
        stop_reason: 'stop_sequence',
        model: '<synthetic>',
      },
    },
  ];
}

describe('regression: session-resume-incomplete-turn', () => {
  let cache: InstanceType<typeof SessionEntryCache>;
  let tempDir: string;
  const projectName = 'regression-incomplete-turn';

  beforeEach(() => {
    cache = new SessionEntryCache();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-incomplete-'));
  });

  afterEach(() => {
    cache.destroy();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('getLatestLeafUuid (direct resume path)', () => {
    it('skips interrupted assistant turn (stop_reason: null) and api_error, returns last good leaf', async () => {
      const sessionId = 'sess-frozen';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), realWorldTail());

      const result = await cache.getLatestLeafUuid(tempDir, projectName, sessionId);
      expect(result).toBe('uuid-tool-result');
    });

    it('does NOT skip assistant turns whose stop_reason is set (e.g. end_turn)', async () => {
      const sessionId = 'sess-clean';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), [
        {
          uuid: 'uuid-clean',
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'done' }],
            stop_reason: 'end_turn',
          },
        },
      ]);

      const result = await cache.getLatestLeafUuid(tempDir, projectName, sessionId);
      expect(result).toBe('uuid-clean');
    });

    it('does NOT skip assistant turns where stop_reason field is absent (older entries)', async () => {
      const sessionId = 'sess-legacy';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), [
        {
          uuid: 'uuid-legacy',
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'legacy entry' }],
            // no stop_reason field at all
          },
        },
      ]);

      const result = await cache.getLatestLeafUuid(tempDir, projectName, sessionId);
      expect(result).toBe('uuid-legacy');
    });

    it('skips thinking-only assistant turn whose stop_reason field is absent (interrupted variant B)', async () => {
      // Real bug from 80124523-...jsonl (uuid=4cb43405): the SDK sometimes writes
      // an interrupted turn WITHOUT any stop_reason field (rather than
      // stop_reason: null).  The tell is content=[thinking-only] with no
      // subsequent text/tool_use block — the SDK still prunes these on resume.
      const sessionId = 'sess-thinking-no-stop';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), [
        {
          uuid: 'uuid-good-text',
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'previous answer' }],
            stop_reason: 'end_turn',
          },
        },
        {
          uuid: 'uuid-thinking-only-no-stop-reason',
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'thinking', thinking: '', signature: 'sig' }],
            // no stop_reason field at all — the shape we hit in production
          },
        },
      ]);

      const result = await cache.getLatestLeafUuid(tempDir, projectName, sessionId);
      expect(result).toBe('uuid-good-text');
    });
  });

  describe('validateResumeUuid (UI rewind path)', () => {
    it('returns the candidate unchanged when it is a valid resume target', async () => {
      const sessionId = 'sess-validate-ok';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), realWorldTail());

      const result = await cache.validateResumeUuid(
        tempDir,
        projectName,
        sessionId,
        'uuid-tool-result'
      );
      expect(result).toBe('uuid-tool-result');
    });

    it('falls back to nearest valid leaf BEFORE an interrupted-turn candidate', async () => {
      const sessionId = 'sess-validate-incomplete';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), realWorldTail());

      const result = await cache.validateResumeUuid(
        tempDir,
        projectName,
        sessionId,
        'uuid-incomplete-thinking' // the phantom thinking-only turn
      );
      expect(result).toBe('uuid-tool-result');
    });

    it('falls back to nearest valid leaf BEFORE an api_error candidate', async () => {
      const sessionId = 'sess-validate-apierror';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), realWorldTail());

      const result = await cache.validateResumeUuid(
        tempDir,
        projectName,
        sessionId,
        'uuid-api-error'
      );
      expect(result).toBe('uuid-tool-result');
    });

    it('returns null when the candidate does not exist in the JSONL', async () => {
      const sessionId = 'sess-validate-missing';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), realWorldTail());

      const result = await cache.validateResumeUuid(
        tempDir,
        projectName,
        sessionId,
        'uuid-never-existed'
      );
      expect(result).toBeNull();
    });

    it('returns null when candidate is the only entry and it is invalid', async () => {
      const sessionId = 'sess-validate-only-bad';
      writeJsonlFile(path.join(tempDir, `${sessionId}.jsonl`), [
        {
          uuid: 'uuid-only',
          type: 'assistant',
          isApiErrorMessage: true,
          message: { role: 'assistant', content: [], stop_reason: 'stop_sequence' },
        },
      ]);

      const result = await cache.validateResumeUuid(tempDir, projectName, sessionId, 'uuid-only');
      expect(result).toBeNull();
    });
  });
});
