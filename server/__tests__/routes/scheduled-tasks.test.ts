/**
 * Unit tests for server/routes/internal/scheduled-tasks.ts
 *
 * Tests pure functions (parseCronField, parseCronExpression, getNextFireTime, cronToHuman)
 * and the Express route handler.
 *
 * Mocks: fs, @server/claude-sdk, @server/utils/logger
 * Pattern: jest.unstable_mockModule (ESM) + dynamic import
 */
import { jest } from '@jest/globals';

import type { Request, Response, NextFunction } from 'express';

// ---------------------------------------------------------------------------
// Shared mock state
// ---------------------------------------------------------------------------

const mockReadFile = jest.fn<(path: string, encoding: string) => Promise<string>>();

const mockGetActiveClaudeSDKSessions = jest.fn<() => Array<{ sessionId: string }>>(() => []);

// ---------------------------------------------------------------------------
// Set up mocks BEFORE dynamic import
// ---------------------------------------------------------------------------

jest.unstable_mockModule('fs', () => ({
  promises: {
    readFile: mockReadFile,
  },
}));

jest.unstable_mockModule('@server/claude-sdk', () => ({
  getActiveClaudeSDKSessions: mockGetActiveClaudeSDKSessions,
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// Dynamic import after mocks
const { parseCronField, parseCronExpression, getNextFireTime, cronToHuman } =
  await import('@server/routes/internal/scheduled-tasks');
const createScheduledTasksRouter = (await import('@server/routes/internal/scheduled-tasks'))
  .default;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    query: {},
    ...overrides,
  } as unknown as Request;
}

function makeRes() {
  const ctx = { statusCode: 200, body: null as unknown };

  const res = {
    status(code: number) {
      ctx.statusCode = code;
      return res;
    },
    json(data: unknown) {
      ctx.body = data;
      return res;
    },
  } as unknown as Response;

  return { res, ctx };
}

// ---------------------------------------------------------------------------
// Extract the route handler from the router for direct invocation
// ---------------------------------------------------------------------------

async function callHandler(query: Record<string, string> = {}) {
  const localhostOnly: (req: Request, res: Response, next: NextFunction) => void = (
    _req,
    _res,
    next
  ) => next();
  const router = createScheduledTasksRouter({ localhostOnly });

  // Extract the GET handler from the router's stack
  const layer = (
    router as unknown as {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
      stack: Array<{ route?: { path: string; stack: Array<{ handle: Function }> } }>;
    }
  ).stack.find((l) => l.route?.path === '/scheduled-tasks');
  const handler = layer?.route?.stack[layer.route.stack.length - 1]?.handle;
  if (!handler) throw new Error('Route handler not found');

  const { res, ctx } = makeRes();
  const req = makeReq({ query });
  await handler(req, res, jest.fn());
  return { statusCode: ctx.statusCode, body: ctx.body };
}

// ---------------------------------------------------------------------------
beforeEach(() => {
  jest.clearAllMocks();
  mockGetActiveClaudeSDKSessions.mockReturnValue([]);
});

// ===========================================================================
// parseCronField
// ===========================================================================

describe('parseCronField', () => {
  it('returns all values for wildcard *', () => {
    const result = parseCronField('*', 0, 5);
    expect(result).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('parses a single number', () => {
    expect(parseCronField('3', 0, 59)).toEqual([3]);
  });

  it('parses a range 1-5', () => {
    expect(parseCronField('1-5', 0, 10)).toEqual([1, 2, 3, 4, 5]);
  });

  it('parses step notation */5 within 0-59', () => {
    const result = parseCronField('*/5', 0, 14);
    expect(result).toEqual([0, 5, 10]);
  });

  it('parses step with range 1-10/3', () => {
    const result = parseCronField('1-10/3', 0, 59);
    expect(result).toEqual([1, 4, 7, 10]);
  });

  it('parses comma-separated list 1,3,5', () => {
    expect(parseCronField('1,3,5', 0, 10)).toEqual([1, 3, 5]);
  });

  it('returns sorted results for unordered list', () => {
    expect(parseCronField('5,1,3', 0, 10)).toEqual([1, 3, 5]);
  });

  it('handles mixed list with range: 1,5-7,10', () => {
    expect(parseCronField('1,5-7,10', 0, 20)).toEqual([1, 5, 6, 7, 10]);
  });

  it('ignores non-numeric values', () => {
    expect(parseCronField('abc', 0, 10)).toEqual([]);
  });

  it('handles step notation with single start value (e.g., 5/2)', () => {
    // "5/2" — stepMatch[1] = "5", not a range, so rangeStart=5, rangeEnd=max
    const result = parseCronField('5/2', 0, 10);
    expect(result).toEqual([5, 7, 9]);
  });
});

// ===========================================================================
// parseCronExpression
// ===========================================================================

describe('parseCronExpression', () => {
  it('parses a valid 5-field cron expression', () => {
    const result = parseCronExpression('30 9 * * 1-5');
    expect(result).not.toBeNull();
    expect(result!.minute).toEqual([30]);
    expect(result!.hour).toEqual([9]);
    expect(result!.dom).toHaveLength(31); // *
    expect(result!.month).toHaveLength(12); // *
    expect(result!.dow).toEqual([1, 2, 3, 4, 5]);
  });

  it('returns null for fewer than 5 fields', () => {
    expect(parseCronExpression('30 9 *')).toBeNull();
  });

  it('returns null for more than 5 fields', () => {
    expect(parseCronExpression('30 9 * * * *')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseCronExpression('')).toBeNull();
  });

  it('trims leading/trailing whitespace', () => {
    const result = parseCronExpression('  0 12 * * *  ');
    expect(result).not.toBeNull();
    expect(result!.minute).toEqual([0]);
    expect(result!.hour).toEqual([12]);
  });
});

// ===========================================================================
// getNextFireTime
// ===========================================================================

describe('getNextFireTime', () => {
  it('returns null for invalid cron expression', () => {
    expect(getNextFireTime('invalid')).toBeNull();
  });

  it('finds the next fire time for "every minute"', () => {
    const after = new Date('2024-06-15T10:30:00Z');
    const result = getNextFireTime('* * * * *', after);
    expect(result).not.toBeNull();
    // Should be 1 minute later
    expect(result!.getTime()).toBe(new Date('2024-06-15T10:31:00Z').getTime());
  });

  it('finds the next fire time for a specific hour/minute', () => {
    const after = new Date('2024-06-15T08:00:00Z');
    const result = getNextFireTime('30 9 * * *', after);
    expect(result).not.toBeNull();
    // Should be 9:30 same day (in local time)
    expect(result!.getHours()).toBe(9);
    expect(result!.getMinutes()).toBe(30);
  });

  it('returns null when no match within 366 days (impossible cron)', () => {
    // Feb 31 never exists
    const result = getNextFireTime('0 0 31 2 *', new Date('2024-01-01T00:00:00'));
    expect(result).toBeNull();
  });
});

// ===========================================================================
// cronToHuman
// ===========================================================================

describe('cronToHuman', () => {
  it('returns "Every minute" for * * * * *', () => {
    expect(cronToHuman('* * * * *')).toBe('Every minute');
  });

  it('returns "Every N min" for */N * * * *', () => {
    expect(cronToHuman('*/5 * * * *')).toBe('Every 5 min');
    expect(cronToHuman('*/15 * * * *')).toBe('Every 15 min');
  });

  it('returns "Hourly at :MM" for M * * * *', () => {
    expect(cronToHuman('7 * * * *')).toBe('Hourly at :07');
    expect(cronToHuman('30 * * * *')).toBe('Hourly at :30');
  });

  it('returns "Daily at H:MM" for M H * * *', () => {
    expect(cronToHuman('0 9 * * *')).toBe('Daily at 9:00');
    expect(cronToHuman('30 14 * * *')).toBe('Daily at 14:30');
  });

  it('returns "Weekdays at H:MM" for M H * * 1-5', () => {
    expect(cronToHuman('0 9 * * 1-5')).toBe('Weekdays at 9:00');
  });

  it('returns the raw cron for unrecognized patterns', () => {
    expect(cronToHuman('0 9 1 * *')).toBe('0 9 1 * *');
  });

  it('returns the raw input for invalid cron (wrong field count)', () => {
    expect(cronToHuman('too few')).toBe('too few');
  });
});

// ===========================================================================
// Route handler: GET /scheduled-tasks
// ===========================================================================

describe('GET /scheduled-tasks', () => {
  it('returns 400 when projectPath is missing', async () => {
    const { statusCode, body } = await callHandler({});
    expect(statusCode).toBe(400);
    expect(body).toEqual({ error: 'projectPath query parameter is required' });
  });

  it('returns empty tasks when file does not exist (ENOENT)', async () => {
    const err = new Error('ENOENT') as NodeJS.ErrnoException;
    err.code = 'ENOENT';
    mockReadFile.mockRejectedValue(err);

    const { statusCode, body } = await callHandler({ projectPath: '/some/project' });
    expect(statusCode).toBe(200);
    expect(body).toEqual({ tasks: [] });
  });

  it('returns 500 when file read fails with non-ENOENT error', async () => {
    const err = new Error('EACCES') as NodeJS.ErrnoException;
    err.code = 'EACCES';
    mockReadFile.mockRejectedValue(err);

    const { statusCode, body } = await callHandler({ projectPath: '/some/project' });
    expect(statusCode).toBe(500);
    expect(body).toEqual({ error: 'Failed to read scheduled tasks' });
  });

  it('returns empty tasks when file contains invalid JSON', async () => {
    mockReadFile.mockResolvedValue('not valid json{{{');

    const { statusCode, body } = await callHandler({ projectPath: '/some/project' });
    expect(statusCode).toBe(200);
    expect(body).toEqual({ tasks: [] });
  });

  it('returns empty tasks when JSON is unexpected format (e.g. a string)', async () => {
    mockReadFile.mockResolvedValue('"just a string"');

    const { statusCode, body } = await callHandler({ projectPath: '/some/project' });
    expect(statusCode).toBe(200);
    expect(body).toEqual({ tasks: [] });
  });

  it('parses bare array format', async () => {
    const tasks = [
      {
        id: 'task-1',
        cron: '*/5 * * * *',
        prompt: 'check status',
        recurring: true,
        durable: false,
      },
    ];
    mockReadFile.mockResolvedValue(JSON.stringify(tasks));

    const { statusCode, body } = await callHandler({ projectPath: '/some/project' });
    expect(statusCode).toBe(200);
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('task-1');
    expect(result[0].cronHuman).toBe('Every 5 min');
    expect(result[0].prompt).toBe('check status');
    expect(result[0].recurring).toBe(true);
    expect(result[0].durable).toBe(false);
  });

  it('parses object wrapper format { tasks: [...] }', async () => {
    const data = {
      tasks: [{ id: 'task-2', cron: '0 9 * * *', prompt: 'daily report' }],
    };
    mockReadFile.mockResolvedValue(JSON.stringify(data));

    const { statusCode, body } = await callHandler({ projectPath: '/some/project' });
    expect(statusCode).toBe(200);
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('task-2');
    expect(result[0].cronHuman).toBe('Daily at 9:00');
  });

  it('truncates prompt to 80 chars in promptPreview', async () => {
    const longPrompt = 'a'.repeat(100);
    const tasks = [{ id: 'long', cron: '* * * * *', prompt: longPrompt }];
    mockReadFile.mockResolvedValue(JSON.stringify(tasks));

    const { body } = await callHandler({ projectPath: '/p' });
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result[0].promptPreview).toBe('a'.repeat(80) + '...');
  });

  it('marks sessionActive=true when session is in active sessions list', async () => {
    mockGetActiveClaudeSDKSessions.mockReturnValue([{ sessionId: 'sess-1' }]);
    const tasks = [{ id: 't1', cron: '* * * * *', prompt: 'hi', sessionId: 'sess-1' }];
    mockReadFile.mockResolvedValue(JSON.stringify(tasks));

    const { body } = await callHandler({ projectPath: '/p' });
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result[0].sessionActive).toBe(true);
  });

  it('marks sessionActive=false when session is not active', async () => {
    mockGetActiveClaudeSDKSessions.mockReturnValue([{ sessionId: 'other' }]);
    const tasks = [{ id: 't1', cron: '* * * * *', prompt: 'hi', sessionId: 'sess-1' }];
    mockReadFile.mockResolvedValue(JSON.stringify(tasks));

    const { body } = await callHandler({ projectPath: '/p' });
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result[0].sessionActive).toBe(false);
  });

  it('defaults recurring to true when not specified', async () => {
    const tasks = [{ id: 't1', cron: '* * * * *', prompt: 'hi' }];
    mockReadFile.mockResolvedValue(JSON.stringify(tasks));

    const { body } = await callHandler({ projectPath: '/p' });
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result[0].recurring).toBe(true);
  });

  it('filters out null/non-object entries from the array', async () => {
    const tasks = [null, 'string', { id: 't1', cron: '* * * * *', prompt: 'valid' }];
    mockReadFile.mockResolvedValue(JSON.stringify(tasks));

    const { body } = await callHandler({ projectPath: '/p' });
    const result = (body as { tasks: Array<Record<string, unknown>> }).tasks;
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('t1');
  });
});
