/**
 * Tests for DSH session discovery.
 *
 * Builds a throwaway DSH_HOME containing a multi-frame zstd artifact, mirroring
 * the real append format: one zstd frame per flush, concatenated.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { zstdCompressSync } from 'zlib';

import { getDshSessions, getDshSessionMessages } from '@server/projects/dsh-sessions';

const PROJECT_CWD = '/tmp/ccui-dsh-fixture-project';
const SESSION_ID = 'session-test-1';

let dshHome: string;
let projectDir: string;
let sessionDir: string;
const originalDshHome = process.env.DSH_HOME;

const SESSION_LINES = [
  JSON.stringify({
    type: 'session',
    version: 4,
    id: SESSION_ID,
    createdAt: 1700000000000,
    cwd: PROJECT_CWD,
  }),
  JSON.stringify({
    type: 'user/message',
    seq: 1,
    time: 1700000001000,
    data: {
      content: [{ type: 'text', text: 'hi' }],
      source: { kind: 'user' },
      role: 'user',
      id: 'u1',
    },
  }),
  // Injected context must not surface as a user turn.
  JSON.stringify({
    type: 'user/message',
    seq: 2,
    time: 1700000001500,
    data: {
      content: [{ type: 'text', text: '<system-reminder>ignore me' }],
      source: { kind: 'runtime-context' },
      role: 'user',
      id: 'u2',
    },
  }),
  JSON.stringify({
    type: 'session/title',
    seq: 3,
    time: 1700000002000,
    data: { title: 'Greeting' },
  }),
  JSON.stringify({
    type: 'assistant/message',
    seq: 4,
    time: 1700000003000,
    data: {
      turn: 1,
      step: 1,
      message: {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'pondering' },
          { type: 'text', text: 'hello back' },
          { type: 'tool-call', id: 'c1', name: 'bash', arguments: '{"command":"ls"}' },
        ],
      },
    },
  }),
  JSON.stringify({
    type: 'tool/result',
    seq: 5,
    time: 1700000004000,
    data: {
      message: { toolCallId: 'c1', content: [{ type: 'text', text: 'file list' }] },
    },
  }),
  JSON.stringify({
    type: 'turn/end',
    seq: 6,
    time: 1700000005000,
    data: { turn: 1, reason: { kind: 'completed' } },
  }),
];

/**
 * Encode a project path exactly like DSH's projectKey().
 */
function encodeProjectKey(cwd: string): string {
  let readable = '';
  let separatorRun = false;
  for (const ch of cwd) {
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += `~${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
      separatorRun = false;
    }
  }
  return `--${readable.replace(/^-+/, '') || 'root'}--`;
}

/**
 * Compress the fixture as several independent zstd frames, like the live store.
 */
function writeArtifact(dir: string, lines: string[]): void {
  mkdirSync(dir, { recursive: true });
  const chunkSize = 2;
  const frames: Buffer[] = [];
  for (let index = 0; index < lines.length; index += chunkSize) {
    const chunk = `${lines.slice(index, index + chunkSize).join('\n')}\n`;
    frames.push(zstdCompressSync(Buffer.from(chunk, 'utf8')));
  }
  writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), Buffer.concat(frames));
  writeFileSync(path.join(dir, 'session.lock'), '');
}

beforeAll(() => {
  dshHome = mkdtempSync(path.join(tmpdir(), 'ccui-dsh-home-'));
  projectDir = path.join(dshHome, 'sessions', encodeProjectKey(PROJECT_CWD));
  sessionDir = path.join(projectDir, SESSION_ID);
  writeArtifact(sessionDir, SESSION_LINES);
  process.env.DSH_HOME = dshHome;
});

afterAll(() => {
  if (originalDshHome === undefined) {
    delete process.env.DSH_HOME;
  } else {
    process.env.DSH_HOME = originalDshHome;
  }
  rmSync(dshHome, { recursive: true, force: true });
});

describe('getDshSessions', () => {
  it('lists sessions decoded from a multi-frame artifact', async () => {
    const sessions = await getDshSessions(PROJECT_CWD, { limit: 0 });

    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      id: SESSION_ID,
      summary: 'Greeting',
      provider: 'dsh',
      cwd: PROJECT_CWD,
    });
    // One real user turn (the runtime-context message is skipped) + one assistant turn.
    expect(sessions[0].messageCount).toBe(2);
    expect(sessions[0].lastActivity.getTime()).toBe(1700000005000);
    expect(sessions[0].createdAt.getTime()).toBe(1700000000000);
  });

  it('returns no sessions for an unrelated project path', async () => {
    const sessions = await getDshSessions('/tmp/some-other-project', { limit: 0 });
    expect(sessions).toEqual([]);
  });
});

describe('getDshSessionMessages', () => {
  it('maps durable events onto provider messages', async () => {
    const result = await getDshSessionMessages(SESSION_ID, null, 0);

    expect(result.total).toBe(5);
    expect(result.messages.map((message) => message.type)).toEqual([
      'user',
      'thinking',
      'assistant',
      'tool_use',
      'tool_result',
    ]);
    expect(result.messages[0].message).toEqual({ role: 'user', content: 'hi' });
    expect(result.messages[1].message).toEqual({ role: 'assistant', content: 'pondering' });
    expect(result.messages[2].message).toEqual({ role: 'assistant', content: 'hello back' });
    expect(result.messages[3]).toMatchObject({
      toolName: 'bash',
      toolCallId: 'c1',
      toolInput: '{"command":"ls"}',
    });
    expect(result.messages[4]).toMatchObject({ toolCallId: 'c1', output: 'file list' });
  });

  it('paginates from the newest message backward', async () => {
    const result = await getDshSessionMessages(SESSION_ID, 2, 0);

    expect(result.total).toBe(5);
    expect(result.hasMore).toBe(true);
    expect(result.messages.map((message) => message.type)).toEqual(['tool_use', 'tool_result']);
  });

  it('returns an empty result for an unknown session', async () => {
    const result = await getDshSessionMessages('session-does-not-exist', null, 0);
    expect(result).toEqual({ messages: [], total: 0, hasMore: false, offset: 0, limit: undefined });
  });
});
