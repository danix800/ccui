/**
 * Tests for the DSH outline views.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { zstdCompressSync } from 'zlib';

import {
  getDshSessionOutline,
  getDshSessionOutlineTree,
  getDshSessionRawEntries,
} from '@server/projects/dsh-outline';

const PROJECT_CWD = '/tmp/ccui-dsh-outline-project';
const SESSION_ID = 'session-outline-1';

let dshHome: string;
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

beforeAll(() => {
  dshHome = mkdtempSync(path.join(tmpdir(), 'ccui-dsh-outline-'));
  const sessionDir = path.join(dshHome, 'sessions', encodeProjectKey(PROJECT_CWD), SESSION_ID);
  mkdirSync(sessionDir, { recursive: true });

  const frames: Buffer[] = [];
  for (let index = 0; index < SESSION_LINES.length; index += 2) {
    frames.push(
      zstdCompressSync(Buffer.from(`${SESSION_LINES.slice(index, index + 2).join('\n')}\n`))
    );
  }
  writeFileSync(path.join(sessionDir, 'session.v4.jsonl.zstd'), Buffer.concat(frames));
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

describe('getDshSessionOutline', () => {
  it('returns user turns only for the default detail', async () => {
    const outline = await getDshSessionOutline(SESSION_ID, 'user_only');

    expect(outline.totalMessages).toBe(2);
    expect(outline.totalUserMessages).toBe(1);
    expect(outline.entries).toHaveLength(1);
    expect(outline.entries[0]).toMatchObject({
      content: 'hi',
      role: 'user',
      messageType: 'text',
    });
  });

  it('returns every entry in file order for full detail', async () => {
    const outline = await getDshSessionOutline(SESSION_ID, 'full');

    expect(outline.entries.map((entry) => entry.messageType)).toEqual([
      'text',
      'thinking',
      'text',
      'tool_use',
      'tool_result',
    ]);
    expect(outline.entries.map((entry) => entry.globalIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(outline.entries[3]).toMatchObject({ toolName: 'bash', content: 'tool_use: bash' });
    expect(outline.entries[4]).toMatchObject({ toolName: 'bash', content: 'file list' });
  });

  it('returns only text entries for with_all_text', async () => {
    const outline = await getDshSessionOutline(SESSION_ID, 'with_all_text');
    expect(outline.entries.map((entry) => entry.content)).toEqual(['hi', 'hello back']);
  });
});

describe('getDshSessionOutlineTree', () => {
  it('builds a single linear segment', async () => {
    const forest = await getDshSessionOutlineTree(SESSION_ID, 'full');

    expect(forest.totalSegments).toBe(1);
    expect(forest.totalBranches).toBe(0);
    expect(forest.segments[0].type).toBe('segment');
    expect(forest.segments[0].children).toHaveLength(5);
    expect(forest.segments[0].children[0]).toMatchObject({ type: 'user', content: 'hi' });
  });
});

describe('getDshSessionRawEntries', () => {
  it('exposes durable events with type filtering and pagination', async () => {
    const all = await getDshSessionRawEntries(SESSION_ID, {});
    expect(all.totalUnfiltered).toBe(7);
    expect(all.availableTypes).toEqual(
      expect.arrayContaining(['session', 'user/message', 'assistant/message', 'tool/result'])
    );
    expect(all.files[0]).toMatchObject({ id: 'zstd-jsonl', entryCount: 7 });

    const onlyUser = await getDshSessionRawEntries(SESSION_ID, { types: ['user/message'] });
    expect(onlyUser.total).toBe(2);
    expect(onlyUser.entries.every((entry) => entry.type === 'user/message')).toBe(true);

    const page = await getDshSessionRawEntries(SESSION_ID, { offset: 2, limit: 3 });
    expect(page.entries.map((entry) => entry.globalIndex)).toEqual([2, 3, 4]);
    expect(page.hasMore).toBe(true);
  });
});
