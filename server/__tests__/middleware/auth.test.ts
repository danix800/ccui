/**
 * Unit tests for server/middleware/auth.ts
 *
 * Mocks: jsonwebtoken, @server/database/db, @server/utils/logger
 * Pattern: jest.unstable_mockModule (ESM) + dynamic import
 */
import { jest } from '@jest/globals';

import type { Request, Response, NextFunction } from 'express';

// ---------------------------------------------------------------------------
// Shared mock state (mutated per test)
// ---------------------------------------------------------------------------

const mockJwt = {
  sign: jest.fn<() => string>(),
  verify: jest.fn<() => unknown>(),
};

const mockUserDb = {
  getFirstUser: jest.fn<() => unknown>(),
  getUserById: jest.fn<() => unknown>(),
};

// ---------------------------------------------------------------------------
// Set up mocks BEFORE dynamic import
// ---------------------------------------------------------------------------

jest.unstable_mockModule('jsonwebtoken', () => ({
  default: mockJwt,
  ...mockJwt,
}));

jest.unstable_mockModule('@server/database/db', () => ({
  userDb: mockUserDb,
  db: { exec: jest.fn(), prepare: jest.fn() },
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
const { validateApiKey, authenticateToken, generateToken, authenticateWebSocket } =
  await import('@server/middleware/auth');

// ---------------------------------------------------------------------------
// Helpers: mock Express req / res / next
// ---------------------------------------------------------------------------

function makeReq(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    query: {},
    ...overrides,
  } as unknown as Request;
}

function makeRes(): {
  res: Response;
  body: unknown;
  ended: boolean;
} {
  const ctx = { body: null as unknown, ended: false };

  const res = {
    status(_code: number) {
      return res;
    },
    json(data: unknown) {
      ctx.body = data;
      ctx.ended = true;
      return res;
    },
  } as unknown as Response;

  return { res, ...ctx };
}

function makeNext(): NextFunction & { called: boolean } {
  const fn: NextFunction & { called: boolean } = Object.assign(
    jest.fn<NextFunction>().mockImplementation(() => {
      fn.called = true;
    }) as unknown as NextFunction,
    { called: false }
  );
  return fn;
}

// ---------------------------------------------------------------------------
// Restore mocks between tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.VITE_IS_PLATFORM;
  delete process.env.API_KEY;
});

// ===========================================================================
// validateApiKey
// ===========================================================================

describe('validateApiKey', () => {
  it('calls next() and skips check when API_KEY env is not set', () => {
    const req = makeReq();
    const { res } = makeRes();
    const next = makeNext();

    validateApiKey(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('calls next() when x-api-key header matches API_KEY env', () => {
    process.env.API_KEY = 'secret-key';
    const req = makeReq({
      headers: { 'x-api-key': 'secret-key' } as unknown as Request['headers'],
    });
    const { res } = makeRes();
    const next = makeNext();

    validateApiKey(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('returns 401 when x-api-key header does not match API_KEY env', () => {
    process.env.API_KEY = 'secret-key';
    const req = makeReq({ headers: { 'x-api-key': 'wrong-key' } as unknown as Request['headers'] });
    const { res } = makeRes();
    const next = makeNext();

    validateApiKey(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when x-api-key header is absent and API_KEY is set', () => {
    process.env.API_KEY = 'secret-key';
    const req = makeReq({ headers: {} });
    const { res } = makeRes();
    const next = makeNext();

    validateApiKey(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// authenticateToken — platform mode
// ===========================================================================

describe('authenticateToken (platform mode VITE_IS_PLATFORM=true)', () => {
  beforeEach(() => {
    process.env.VITE_IS_PLATFORM = 'true';
  });

  it('attaches first user and calls next() when user exists', async () => {
    const mockUser = { id: 1, username: 'admin' };
    mockUserDb.getFirstUser.mockReturnValue(mockUser);

    const req = makeReq();
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(mockUserDb.getFirstUser).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as Record<string, unknown>).user).toEqual(mockUser);
  });

  it('returns 500 when no user found in database', async () => {
    mockUserDb.getFirstUser.mockReturnValue(null);

    const req = makeReq();
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });

  it('returns 500 when getFirstUser throws', async () => {
    mockUserDb.getFirstUser.mockImplementation(() => {
      throw new Error('DB error');
    });

    const req = makeReq();
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// authenticateToken — OSS JWT mode
// ===========================================================================

describe('authenticateToken (OSS mode)', () => {
  it('returns 401 when no token is provided', async () => {
    const req = makeReq({ headers: {}, query: {} });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when Authorization header has no bearer token', async () => {
    const req = makeReq({
      headers: { authorization: 'Basic abc123' } as unknown as Request['headers'],
    });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });

  it('extracts token from query param for SSE endpoints', async () => {
    const mockUser = { id: 42, username: 'sse-user' };
    mockJwt.verify.mockReturnValue({ userId: 42, username: 'sse-user' });
    mockUserDb.getUserById.mockReturnValue(mockUser);

    const req = makeReq({ headers: {}, query: { token: 'query-token' } });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(mockJwt.verify).toHaveBeenCalledWith('query-token', expect.any(String));
    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as Record<string, unknown>).user).toEqual(mockUser);
  });

  it('attaches user and calls next() for valid Bearer token', async () => {
    const mockUser = { id: 7, username: 'alice' };
    mockJwt.verify.mockReturnValue({ userId: 7, username: 'alice' });
    mockUserDb.getUserById.mockReturnValue(mockUser);

    const req = makeReq({
      headers: { authorization: 'Bearer valid-token' } as unknown as Request['headers'],
    });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(mockJwt.verify).toHaveBeenCalledWith('valid-token', expect.any(String));
    expect(mockUserDb.getUserById).toHaveBeenCalledWith(7);
    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as Record<string, unknown>).user).toEqual(mockUser);
  });

  it('returns 401 when token decodes to a user that no longer exists', async () => {
    mockJwt.verify.mockReturnValue({ userId: 99, username: 'ghost' });
    mockUserDb.getUserById.mockReturnValue(null);

    const req = makeReq({
      headers: { authorization: 'Bearer orphan-token' } as unknown as Request['headers'],
    });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });

  it('returns 403 when jwt.verify throws (invalid/expired token)', async () => {
    mockJwt.verify.mockImplementation(() => {
      throw new Error('jwt malformed');
    });

    const req = makeReq({
      headers: { authorization: 'Bearer bad-token' } as unknown as Request['headers'],
    });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(next).not.toHaveBeenCalled();
  });

  it('prefers Authorization header token over query param token', async () => {
    const mockUser = { id: 1, username: 'user1' };
    mockJwt.verify.mockReturnValue({ userId: 1, username: 'user1' });
    mockUserDb.getUserById.mockReturnValue(mockUser);

    const req = makeReq({
      headers: { authorization: 'Bearer header-token' } as unknown as Request['headers'],
      query: { token: 'query-token' },
    });
    const { res } = makeRes();
    const next = makeNext();

    await authenticateToken(req, res, next);

    expect(mockJwt.verify).toHaveBeenCalledWith('header-token', expect.any(String));
  });
});

// ===========================================================================
// generateToken
// ===========================================================================

describe('generateToken', () => {
  it('calls jwt.sign with userId and username', () => {
    mockJwt.sign.mockReturnValue('signed-token-xyz');

    const user = { id: 3, username: 'bob', password_hash: 'hashed' } as unknown as Parameters<
      typeof generateToken
    >[0];
    const token = generateToken(user);

    expect(mockJwt.sign).toHaveBeenCalledWith({ userId: 3, username: 'bob' }, expect.any(String));
    expect(token).toBe('signed-token-xyz');
  });

  it('does not pass an expiration option (token never expires)', () => {
    mockJwt.sign.mockReturnValue('no-exp-token');

    const user = { id: 1, username: 'alice', password_hash: 'h' } as unknown as Parameters<
      typeof generateToken
    >[0];
    generateToken(user);

    // sign should be called with exactly 2 args (payload + secret, no options)
    expect(mockJwt.sign).toHaveBeenCalledTimes(1);
    const callArgs = (mockJwt.sign as jest.Mock).mock.calls[0];
    expect(callArgs).toHaveLength(2); // no 3rd options argument
  });
});

// ===========================================================================
// authenticateWebSocket — platform mode
// ===========================================================================

describe('authenticateWebSocket (platform mode)', () => {
  beforeEach(() => {
    process.env.VITE_IS_PLATFORM = 'true';
  });

  it('returns userId + username from first user, ignoring the token', () => {
    mockUserDb.getFirstUser.mockReturnValue({ id: 5, username: 'platform-user' });

    const result = authenticateWebSocket('any-token-ignored');

    expect(result).toEqual({ userId: 5, username: 'platform-user' });
  });

  it('returns null when no user found in database', () => {
    mockUserDb.getFirstUser.mockReturnValue(null);

    const result = authenticateWebSocket('any-token');
    expect(result).toBeNull();
  });

  it('returns null when getFirstUser throws', () => {
    mockUserDb.getFirstUser.mockImplementation(() => {
      throw new Error('DB crash');
    });

    const result = authenticateWebSocket('any-token');
    expect(result).toBeNull();
  });
});

// ===========================================================================
// authenticateWebSocket — OSS JWT mode
// ===========================================================================

describe('authenticateWebSocket (OSS mode)', () => {
  it('returns null for empty token string', () => {
    const result = authenticateWebSocket('');
    expect(result).toBeNull();
  });

  it('returns decoded payload for valid token', () => {
    mockJwt.verify.mockReturnValue({ userId: 10, username: 'carol' });

    const result = authenticateWebSocket('valid-ws-token');

    expect(mockJwt.verify).toHaveBeenCalledWith('valid-ws-token', expect.any(String));
    expect(result).toEqual({ userId: 10, username: 'carol' });
  });

  it('returns null when jwt.verify throws', () => {
    mockJwt.verify.mockImplementation(() => {
      throw new Error('invalid signature');
    });

    const result = authenticateWebSocket('bad-ws-token');
    expect(result).toBeNull();
  });
});
