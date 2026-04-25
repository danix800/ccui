/**
 * Tests for cursor-sessions.ts presort optimization.
 *
 * Verifies that getCursorSessions() pre-sorts session directories by
 * store.db mtime, only opens SQLite for the top 5, and skips sessions
 * where store.db doesn't exist.
 */

import crypto from 'crypto';
import { promises as realFs } from 'fs';
import os from 'os';
import path from 'path';

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

// ── Track which sessions had their SQLite opened ────────────────────────────

const openedSessions: string[] = [];

// ── Mocks ────────────────────────────────────────────────────────────────────

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

jest.unstable_mockModule('sqlite', () => ({
  open: jest.fn(async ({ filename }: { filename: string }) => {
    // Track which store.db paths are opened
    // Extract sessionId from path: .../<sessionId>/store.db
    const sessionId = path.basename(path.dirname(filename));
    openedSessions.push(sessionId);

    // Return a fake database object
    return {
      all: jest.fn(async () => [
        { key: 'title', value: Buffer.from(JSON.stringify('Test Session')).toString('hex') },
      ]),
      get: jest.fn(async () => ({ count: 3 })),
      close: jest.fn(async () => {}),
    };
  }),
}));

jest.unstable_mockModule('sqlite3', () => ({
  default: {
    Database: class {},
    OPEN_READONLY: 1,
  },
}));

// ── Dynamic import after mocking ────────────────────────────────────────────

const { getCursorSessions } = await import('@server/projects/cursor-sessions');

// ── Helpers ──────────────────────────────────────────────────────────────────

let fakeHome: string;
let cursorChatsPath: string;

/** Create a fake session directory with a store.db file at a given mtime. */
async function createFakeSession(sessionId: string, mtimeMs: number): Promise<void> {
  const sessionDir = path.join(cursorChatsPath, sessionId);
  await realFs.mkdir(sessionDir, { recursive: true });
  const storeDbPath = path.join(sessionDir, 'store.db');
  await realFs.writeFile(storeDbPath, 'fake-db');
  // Set mtime to control sort order
  const time = new Date(mtimeMs);
  await realFs.utimes(storeDbPath, time, time);
}

/** Create a fake session directory WITHOUT store.db. */
async function createFakeSessionNoDb(sessionId: string): Promise<void> {
  const sessionDir = path.join(cursorChatsPath, sessionId);
  await realFs.mkdir(sessionDir, { recursive: true });
  // No store.db file
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('cursor-sessions presort', () => {
  let originalHomedir: () => string;

  beforeEach(async () => {
    openedSessions.length = 0;

    fakeHome = await realFs.mkdtemp(path.join(os.tmpdir(), 'cursor-presort-'));
    originalHomedir = os.homedir;
    (os as { homedir: () => string }).homedir = () => fakeHome;
  });

  afterEach(async () => {
    (os as { homedir: () => string }).homedir = originalHomedir;
    await realFs.rm(fakeHome, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('only opens SQLite for the top 5 sessions sorted by mtime', async () => {
    // Use a project path that hashes to a known cwdId
    const projectPath = '/fake/project';
    const cwdId = crypto.createHash('md5').update(projectPath).digest('hex');
    cursorChatsPath = path.join(fakeHome, '.cursor', 'chats', cwdId);
    await realFs.mkdir(cursorChatsPath, { recursive: true });

    const baseTime = Date.now();

    // Create 10 sessions with decreasing mtimes (session-00 newest, session-09 oldest)
    for (let i = 0; i < 10; i++) {
      await createFakeSession(`session-${String(i).padStart(2, '0')}`, baseTime - i * 1000);
    }

    const sessions = await getCursorSessions(projectPath);

    // Should return exactly 5 sessions
    expect(sessions).toHaveLength(5);

    // Should only have opened 5 SQLite databases
    expect(openedSessions).toHaveLength(5);

    // The opened sessions should be the 5 newest (session-00 through session-04)
    const expectedOpened = ['session-00', 'session-01', 'session-02', 'session-03', 'session-04'];
    expect(openedSessions.sort()).toEqual(expectedOpened.sort());
  });

  it('skips sessions where store.db does not exist', async () => {
    const projectPath = '/fake/project-skip';
    const cwdId = crypto.createHash('md5').update(projectPath).digest('hex');
    cursorChatsPath = path.join(fakeHome, '.cursor', 'chats', cwdId);
    await realFs.mkdir(cursorChatsPath, { recursive: true });

    const baseTime = Date.now();

    // Create 3 sessions with store.db and 2 without
    await createFakeSession('has-db-1', baseTime - 1000);
    await createFakeSession('has-db-2', baseTime - 2000);
    await createFakeSession('has-db-3', baseTime - 3000);
    await createFakeSessionNoDb('no-db-1');
    await createFakeSessionNoDb('no-db-2');

    const sessions = await getCursorSessions(projectPath);

    // Should only open 3 SQLite databases (the ones that have store.db)
    expect(openedSessions).toHaveLength(3);
    expect(openedSessions.sort()).toEqual(['has-db-1', 'has-db-2', 'has-db-3'].sort());

    // Should return 3 sessions
    expect(sessions).toHaveLength(3);
  });

  it('returns sessions in mtime-descending order', async () => {
    const projectPath = '/fake/project-order';
    const cwdId = crypto.createHash('md5').update(projectPath).digest('hex');
    cursorChatsPath = path.join(fakeHome, '.cursor', 'chats', cwdId);
    await realFs.mkdir(cursorChatsPath, { recursive: true });

    const baseTime = Date.now();

    // Create sessions with known mtime order: c newest, then a, then b oldest
    await createFakeSession('session-c', baseTime);
    await createFakeSession('session-a', baseTime - 2000);
    await createFakeSession('session-b', baseTime - 4000);

    const sessions = await getCursorSessions(projectPath);

    // openedSessions should reflect mtime order (c, a, b)
    expect(openedSessions).toEqual(['session-c', 'session-a', 'session-b']);

    // Returned sessions should be in the same order (already pre-sorted)
    expect(sessions.map((s) => s.id)).toEqual(['session-c', 'session-a', 'session-b']);
  });
});
