/**
 * Tests for the mtime-based incremental cache in getSessions().
 *
 * Verifies that when the session summary cache TTL expires, getSessions()
 * checks JSONL file mtimes before re-parsing. If no file changed since the
 * cache was created, it refreshes the TTL and returns cached data.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

// ── Mocks ────────────────────────────────────────────────────────────────────

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

jest.unstable_mockModule('@server/services/session-entry-cache', () => ({
  sessionEntryCache: {
    get: jest.fn(() => null),
    set: jest.fn(),
    has: jest.fn(() => false),
  },
}));

jest.unstable_mockModule('@server/utils/message-metadata', () => ({
  stripMessageMetadata: jest.fn((entry: unknown) => entry),
}));

// ── Dynamic import after mocking ────────────────────────────────────────────

const { getSessions, clearSessionSummaryCache } = await import('@server/projects/claude-sessions');

// ── Helpers ──────────────────────────────────────────────────────────────────

let fakeHome: string;
let projectDir: string;
const PROJECT_NAME = 'test-project';
const SESSION_CACHE_TTL = 2 * 60 * 1000; // mirrors module constant

/** Write a minimal JSONL file that produces at least one parsable session. */
function writeSessionJsonl(filename: string): string {
  const filePath = path.join(projectDir, filename);
  const lines = [
    JSON.stringify({
      type: 'user',
      sessionId: `sess-${filename}`,
      uuid: `uuid-${filename}`,
      parentUuid: null,
      message: { role: 'user', content: 'hello' },
      cwd: '/tmp/test',
      timestamp: new Date().toISOString(),
    }),
    JSON.stringify({
      type: 'summary',
      sessionId: `sess-${filename}`,
      summary: `Summary for ${filename}`,
      timestamp: new Date().toISOString(),
    }),
  ];
  fs.writeFileSync(filePath, lines.join('\n') + '\n');
  return filePath;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('claude-sessions mtime cache', () => {
  let originalHomedir: () => string;

  beforeEach(() => {
    // Create a temp directory structure mimicking ~/.claude/projects/<name>/
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mtime-cache-'));
    projectDir = path.join(fakeHome, '.claude', 'projects', PROJECT_NAME);
    fs.mkdirSync(projectDir, { recursive: true });

    originalHomedir = os.homedir;
    (os as { homedir: () => string }).homedir = () => fakeHome;

    clearSessionSummaryCache();
  });

  afterEach(() => {
    (os as { homedir: () => string }).homedir = originalHomedir;
    fs.rmSync(fakeHome, { recursive: true, force: true });
    clearSessionSummaryCache();
    jest.restoreAllMocks();
  });

  it('returns cached data when no JSONL mtime changed since cache was created', async () => {
    writeSessionJsonl('session-a.jsonl');

    // First call: populates cache
    const first = await getSessions(PROJECT_NAME, 5, 0);
    expect(first.sessions.length).toBeGreaterThanOrEqual(1);

    // Advance Date.now past TTL so the cache TTL check fails,
    // but file mtimes stay the same (older than cache time).
    const realDateNow = Date.now;
    const baseTime = realDateNow.call(Date);
    Date.now = jest.fn(() => baseTime + SESSION_CACHE_TTL + 1000) as typeof Date.now;

    // Second call: mtime check should find no changes → return cached
    const second = await getSessions(PROJECT_NAME, 5, 0);
    expect(second).toEqual(first);

    Date.now = realDateNow;
  });

  it('re-parses when a JSONL file mtime is newer than cache time', async () => {
    const filePath = writeSessionJsonl('session-b.jsonl');

    // First call: populates cache
    const first = await getSessions(PROJECT_NAME, 5, 0);
    expect(first.sessions.length).toBeGreaterThanOrEqual(1);

    // Advance Date.now past TTL
    const realDateNow = Date.now;
    const baseTime = realDateNow.call(Date);
    Date.now = jest.fn(() => baseTime + SESSION_CACHE_TTL + 1000) as typeof Date.now;

    // Touch the file so its mtime is in the future relative to cache
    const futureTime = baseTime + SESSION_CACHE_TTL + 2000;
    fs.utimesSync(filePath, new Date(futureTime), new Date(futureTime));

    // Add a second session to the file to produce a different result
    const newLine = JSON.stringify({
      type: 'user',
      sessionId: 'sess-new',
      uuid: 'uuid-new',
      parentUuid: null,
      message: { role: 'user', content: 'new message' },
      cwd: '/tmp/test',
      timestamp: new Date().toISOString(),
    });
    fs.appendFileSync(filePath, newLine + '\n');

    // Re-set mtime again after appending
    const futureTime2 = baseTime + SESSION_CACHE_TTL + 3000;
    fs.utimesSync(filePath, new Date(futureTime2), new Date(futureTime2));

    // Second call: mtime check finds change → full re-parse
    const second = await getSessions(PROJECT_NAME, 5, 0);

    // The re-parsed result should have the new session
    expect(second.sessions.length).toBeGreaterThan(first.sessions.length);

    Date.now = realDateNow;
  });

  it('falls through to full re-parse when readdir fails during mtime check', async () => {
    writeSessionJsonl('session-c.jsonl');

    // First call: populates cache
    const first = await getSessions(PROJECT_NAME, 5, 0);
    expect(first.sessions.length).toBeGreaterThanOrEqual(1);

    // Advance past TTL
    const realDateNow = Date.now;
    const baseTime = realDateNow.call(Date);
    Date.now = jest.fn(() => baseTime + SESSION_CACHE_TTL + 1000) as typeof Date.now;

    // Remove the project directory so readdir fails during the mtime check
    fs.rmSync(projectDir, { recursive: true, force: true });

    // Second call: readdir fails → falls through to full re-parse → ENOENT → empty result
    const second = await getSessions(PROJECT_NAME, 5, 0);
    expect(second.sessions).toEqual([]);

    Date.now = realDateNow;
  });
});
