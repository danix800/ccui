/**
 * Unit tests for server/services/indexer.ts
 *
 * The MessageIndexer class is exported as a singleton `default`.
 * We mock all I/O and database dependencies.
 *
 * Mocks: fs (promises + createReadStream), readline, os, @server/database/db, @server/utils/logger
 */
import { EventEmitter } from 'events';

import { jest } from '@jest/globals';

// ---------------------------------------------------------------------------
// Mock state shared across tests
// ---------------------------------------------------------------------------

const mockMessageIndexDb = {
  getIndexStatus: jest.fn<() => unknown>(),
  updateIndexStatus: jest.fn<() => void>(),
  indexMessages: jest.fn<() => number>(),
  getIndexStats: jest.fn<() => unknown>(),
};

const mockDb = {
  exec: jest.fn<() => void>(),
};

// We capture the mock readline interface factory
let mockRlLines: string[] = [];

const mockRlInterface = {
  [Symbol.asyncIterator]: jest.fn<() => AsyncIterator<string>>(),
};

const mockCreateInterface = jest.fn<() => typeof mockRlInterface>(() => mockRlInterface);

const mockFsPromises = {
  readdir: jest.fn<() => Promise<unknown>>(),
  access: jest.fn<() => Promise<void>>(),
  mkdir: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
};

const mockCreateReadStream = jest.fn<() => EventEmitter>(() => new EventEmitter());

// ---------------------------------------------------------------------------
// Register mocks BEFORE any dynamic import
// ---------------------------------------------------------------------------

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

jest.unstable_mockModule('@server/database/db', () => ({
  messageIndexDb: mockMessageIndexDb,
  db: mockDb,
  userDb: {},
}));

jest.unstable_mockModule('readline', () => ({
  createInterface: mockCreateInterface,
}));

jest.unstable_mockModule('fs', () => ({
  promises: mockFsPromises,
  createReadStream: mockCreateReadStream,
  default: {
    promises: mockFsPromises,
    createReadStream: mockCreateReadStream,
  },
}));

// Helper — rebuild the async iterator from `mockRlLines` on each call
function setupRlLines(lines: string[]): void {
  mockRlLines = lines;
  mockRlInterface[Symbol.asyncIterator].mockImplementation(function* () {
    for (const line of mockRlLines) {
      yield line;
    }
  } as unknown as () => AsyncIterator<string>);
  mockCreateInterface.mockReturnValue(mockRlInterface as unknown as typeof mockRlInterface);
}

// Dynamic import AFTER mocks
const indexerModule = await import('@server/services/indexer');
const indexer = indexerModule.default;

// ---------------------------------------------------------------------------
// Reset between tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  setupRlLines([]);
  // Ensure indexer is not in a mid-indexing state: access private via cast
  (indexer as unknown as Record<string, unknown>).isIndexing = false;
  (indexer as unknown as Record<string, unknown>).indexInterval = null;
});

afterEach(() => {
  indexer.stop();
});

// ===========================================================================
// getStats
// ===========================================================================

describe('getStats', () => {
  it('delegates to messageIndexDb.getIndexStats', () => {
    const stats = { totalMessages: 5, totalSessions: 2, totalProjects: 1 };
    mockMessageIndexDb.getIndexStats.mockReturnValue(stats);

    expect(indexer.getStats()).toEqual(stats);
    expect(mockMessageIndexDb.getIndexStats).toHaveBeenCalledTimes(1);
  });
});

// ===========================================================================
// stop
// ===========================================================================

describe('stop', () => {
  it('clears the interval when started', () => {
    const origNodeEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    try {
      indexer.start();
      expect((indexer as unknown as Record<string, unknown>).indexInterval).not.toBeNull();

      indexer.stop();
      expect((indexer as unknown as Record<string, unknown>).indexInterval).toBeNull();
    } finally {
      process.env.NODE_ENV = origNodeEnv;
    }
  });

  it('is safe to call when not started', () => {
    expect(() => indexer.stop()).not.toThrow();
  });
});

// ===========================================================================
// getProjectDirectories
// ===========================================================================

describe('getProjectDirectories', () => {
  it('returns only directories from CLAUDE_PROJECTS_PATH', async () => {
    mockFsPromises.readdir.mockResolvedValue([
      { isDirectory: () => true, name: 'project-a' },
      { isDirectory: () => false, name: 'some-file.json' },
      { isDirectory: () => true, name: 'project-b' },
    ] as unknown as Awaited<ReturnType<typeof mockFsPromises.readdir>>);

    const dirs = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<string[]>>
    ).getProjectDirectories();
    expect(dirs).toHaveLength(2);
    expect(dirs[0]).toContain('project-a');
    expect(dirs[1]).toContain('project-b');
  });

  it('returns [] and logs error when readdir fails', async () => {
    mockFsPromises.readdir.mockRejectedValue(new Error('ENOENT: directory not found'));

    const dirs = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<string[]>>
    ).getProjectDirectories();
    expect(dirs).toEqual([]);
  });
});

// ===========================================================================
// getProjectSessions
// ===========================================================================

describe('getProjectSessions', () => {
  it('returns session IDs (filename without .jsonl) for .jsonl files only', async () => {
    mockFsPromises.readdir.mockResolvedValue([
      { isFile: () => true, name: 'session-abc123.jsonl' },
      { isFile: () => true, name: 'session-xyz.jsonl' },
      { isFile: () => false, name: 'subdir' },
      { isFile: () => true, name: 'metadata.json' },
    ] as unknown as Awaited<ReturnType<typeof mockFsPromises.readdir>>);

    const sessions = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<string[]>>
    ).getProjectSessions('/projects/my-project');
    expect(sessions).toEqual(['session-abc123', 'session-xyz']);
  });

  it('returns [] and logs error when readdir fails', async () => {
    mockFsPromises.readdir.mockRejectedValue(new Error('permission denied'));

    const sessions = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<string[]>>
    ).getProjectSessions('/projects/bad');
    expect(sessions).toEqual([]);
  });
});

// ===========================================================================
// readJSONLFile
// ===========================================================================

describe('readJSONLFile', () => {
  it('parses user and assistant messages from JSONL', async () => {
    const lines = [
      JSON.stringify({
        type: 'user',
        uuid: 'u1',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'user', content: 'Hello' },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a1',
        timestamp: '2024-01-01T00:00:01Z',
        message: { role: 'assistant', content: 'Hi there' },
      }),
    ];
    setupRlLines(lines);

    const messages = await (
      indexer as unknown as Record<
        string,
        (...args: unknown[]) => Promise<Array<Record<string, string>>>
      >
    ).readJSONLFile('/some/file.jsonl');

    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ id: 'u1', role: 'user', content: 'Hello' });
    expect(messages[1]).toMatchObject({ id: 'a1', role: 'assistant', content: 'Hi there' });
  });

  it('skips entries that are not user or assistant type', async () => {
    const lines = [
      JSON.stringify({
        type: 'system',
        uuid: 's1',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'system', content: 'init' },
      }),
      JSON.stringify({ type: 'tool_result', uuid: 'tr1', timestamp: '2024-01-01T00:00:01Z' }),
    ];
    setupRlLines(lines);

    const messages = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<unknown[]>>
    ).readJSONLFile('/some/file.jsonl');
    expect(messages).toHaveLength(0);
  });

  it('skips blank lines', async () => {
    setupRlLines(['', '   ', '']);
    const messages = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<unknown[]>>
    ).readJSONLFile('/some/file.jsonl');
    expect(messages).toHaveLength(0);
  });

  it('skips malformed JSON lines without throwing', async () => {
    setupRlLines(['{bad json}', 'not-json-at-all']);
    const messages = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<unknown[]>>
    ).readJSONLFile('/some/file.jsonl');
    expect(messages).toHaveLength(0);
  });

  it('skips entries without a message body', async () => {
    setupRlLines([
      JSON.stringify({ type: 'user', uuid: 'u2', timestamp: '2024-01-01T00:00:00Z' }), // no `message`
    ]);
    const messages = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<unknown[]>>
    ).readJSONLFile('/some/file.jsonl');
    expect(messages).toHaveLength(0);
  });
});

// ===========================================================================
// indexSession
// ===========================================================================

describe('indexSession', () => {
  const projectPath = '/projects/my-project';
  const sessionId = 'sess-001';

  it('returns 0 when JSONL file does not exist (ENOENT)', async () => {
    const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    mockFsPromises.access.mockRejectedValue(err);

    const count = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<number>>
    ).indexSession(projectPath, sessionId);
    expect(count).toBe(0);
    expect(mockMessageIndexDb.indexMessages).not.toHaveBeenCalled();
  });

  it('returns 0 when there are no new messages to index (fully up to date)', async () => {
    mockFsPromises.access.mockResolvedValue(undefined);
    mockMessageIndexDb.getIndexStatus.mockReturnValue({
      status: 'completed',
      last_message_id: 'u1',
      message_count: 1,
    });
    // File contains only the already-indexed message
    setupRlLines([
      JSON.stringify({
        type: 'user',
        uuid: 'u1',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'user', content: 'already indexed' },
      }),
    ]);

    const count = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<number>>
    ).indexSession(projectPath, sessionId);
    expect(count).toBe(0);
    expect(mockMessageIndexDb.indexMessages).not.toHaveBeenCalled();
  });

  it('indexes new messages and updates status to completed', async () => {
    mockFsPromises.access.mockResolvedValue(undefined);
    mockMessageIndexDb.getIndexStatus.mockReturnValue(null); // fresh session
    mockMessageIndexDb.indexMessages.mockReturnValue(2);

    setupRlLines([
      JSON.stringify({
        type: 'user',
        uuid: 'msg-1',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'user', content: 'Q' },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'msg-2',
        timestamp: '2024-01-01T00:00:01Z',
        message: { role: 'assistant', content: 'A' },
      }),
    ]);

    const count = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<number>>
    ).indexSession(projectPath, sessionId);

    expect(count).toBe(2);
    expect(mockMessageIndexDb.updateIndexStatus).toHaveBeenCalledWith(
      'my-project',
      sessionId,
      'indexing'
    );
    expect(mockMessageIndexDb.indexMessages).toHaveBeenCalledTimes(1);
    expect(mockMessageIndexDb.updateIndexStatus).toHaveBeenCalledWith(
      'my-project',
      sessionId,
      'completed',
      expect.objectContaining({ lastMessageId: 'msg-2', messageCount: 2 })
    );
  });

  it('only indexes messages after last_message_id (incremental)', async () => {
    mockFsPromises.access.mockResolvedValue(undefined);
    mockMessageIndexDb.getIndexStatus.mockReturnValue({
      status: 'completed',
      last_message_id: 'msg-1',
      message_count: 1,
    });
    mockMessageIndexDb.indexMessages.mockReturnValue(1);

    setupRlLines([
      JSON.stringify({
        type: 'user',
        uuid: 'msg-1',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'user', content: 'first' },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'msg-2',
        timestamp: '2024-01-01T00:00:01Z',
        message: { role: 'assistant', content: 'second' },
      }),
    ]);

    const count = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<number>>
    ).indexSession(projectPath, sessionId);
    expect(count).toBe(1);

    // Should only pass msg-2 to indexMessages
    const indexCall = (mockMessageIndexDb.indexMessages as jest.Mock).mock.calls[0];
    const messages = indexCall[2] as Array<{ id: string }>;
    expect(messages).toHaveLength(1);
    expect(messages[0].id).toBe('msg-2');
  });

  it('marks status as failed and returns 0 on non-ENOENT error', async () => {
    mockFsPromises.access.mockRejectedValue(new Error('permission denied'));

    const count = await (
      indexer as unknown as Record<string, (...args: unknown[]) => Promise<number>>
    ).indexSession(projectPath, sessionId);
    expect(count).toBe(0);
    expect(mockMessageIndexDb.updateIndexStatus).toHaveBeenCalledWith(
      'my-project',
      sessionId,
      'failed',
      expect.objectContaining({ error: expect.any(String) })
    );
  });
});

// ===========================================================================
// runIndexing
// ===========================================================================

describe('runIndexing', () => {
  it('skips if already indexing (prevents concurrent runs)', async () => {
    (indexer as unknown as Record<string, unknown>).isIndexing = true;

    await (indexer as unknown as Record<string, () => Promise<void>>).runIndexing();

    expect(mockFsPromises.readdir).not.toHaveBeenCalled();

    // Restore
    (indexer as unknown as Record<string, unknown>).isIndexing = false;
  });

  it('sets isIndexing to false after completion', async () => {
    mockFsPromises.readdir.mockResolvedValue([]); // no projects

    await (indexer as unknown as Record<string, () => Promise<void>>).runIndexing();

    expect((indexer as unknown as Record<string, unknown>).isIndexing).toBe(false);
  });

  it('sets isIndexing to false even when an error occurs', async () => {
    mockFsPromises.readdir.mockRejectedValue(new Error('unexpected'));

    await (indexer as unknown as Record<string, () => Promise<void>>).runIndexing();

    expect((indexer as unknown as Record<string, unknown>).isIndexing).toBe(false);
  });

  it('indexes messages across multiple projects and sessions', async () => {
    // getProjectDirectories — two projects
    mockFsPromises.readdir
      .mockResolvedValueOnce([
        { isDirectory: () => true, name: 'proj-a' },
        { isDirectory: () => true, name: 'proj-b' },
      ] as unknown as Awaited<ReturnType<typeof mockFsPromises.readdir>>)
      // getProjectSessions for proj-a
      .mockResolvedValueOnce([{ isFile: () => true, name: 'sess-1.jsonl' }] as unknown as Awaited<
        ReturnType<typeof mockFsPromises.readdir>
      >)
      // getProjectSessions for proj-b
      .mockResolvedValueOnce([{ isFile: () => true, name: 'sess-2.jsonl' }] as unknown as Awaited<
        ReturnType<typeof mockFsPromises.readdir>
      >);

    mockFsPromises.access.mockResolvedValue(undefined);
    mockMessageIndexDb.getIndexStatus.mockReturnValue(null);
    mockMessageIndexDb.indexMessages.mockReturnValue(1);

    setupRlLines([
      JSON.stringify({
        type: 'user',
        uuid: 'm1',
        timestamp: '2024-01-01T00:00:00Z',
        message: { role: 'user', content: 'hi' },
      }),
    ]);

    await (indexer as unknown as Record<string, () => Promise<void>>).runIndexing();

    // indexMessages called for each session with a message
    expect(mockMessageIndexDb.indexMessages).toHaveBeenCalledTimes(2);
  });
});

// ===========================================================================
// clearIndex
// ===========================================================================

describe('clearIndex', () => {
  it('executes DELETE statements on all three index tables', async () => {
    await (indexer as unknown as Record<string, () => Promise<void>>).clearIndex();

    expect(mockDb.exec).toHaveBeenCalledWith('DELETE FROM message_index');
    expect(mockDb.exec).toHaveBeenCalledWith('DELETE FROM messages_fts');
    expect(mockDb.exec).toHaveBeenCalledWith('DELETE FROM index_status');
  });
});

// ===========================================================================
// reindexAll
// ===========================================================================

describe('reindexAll', () => {
  it('clears index then runs full indexing', async () => {
    mockFsPromises.readdir.mockResolvedValue([]); // no projects

    await indexer.reindexAll();

    expect(mockDb.exec).toHaveBeenCalledWith('DELETE FROM message_index');
    expect(mockDb.exec).toHaveBeenCalledWith('DELETE FROM messages_fts');
    expect(mockDb.exec).toHaveBeenCalledWith('DELETE FROM index_status');
  });

  it('re-throws errors from clearIndex', async () => {
    mockDb.exec.mockImplementation(() => {
      throw new Error('disk full');
    });

    await expect(indexer.reindexAll()).rejects.toThrow('disk full');
  });
});
