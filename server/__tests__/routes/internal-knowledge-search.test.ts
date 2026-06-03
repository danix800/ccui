/**
 * Tests for /api/internal/knowledge/session-links/search response mapping.
 *
 * Confirms that the route forwards the extended fields added in Task 2
 * (last_user_message, branch) as camelCase JSON keys (lastUserMessage,
 * branch) without rounding/truncating client-side.
 *
 * Strategy: ESM-mock @server/database/app-sessions with a stub, then mount
 * the knowledge router on a bare Express app and drive it via supertest.
 * This isolates the route handler from real DB state and the rest of the
 * dependency tree (the router factory imports appSessionDb directly).
 */

import { describe, it, expect, jest, beforeAll } from '@jest/globals';
import express from 'express';
import request from 'supertest';

import type { Express, NextFunction, Request, Response } from 'express';

// ── Stub appSessionDb so the route returns a known shape ──────────────────
const stubRows = [
  {
    app_session_id: 'app-1',
    project_path: '/repo/a',
    provider: 'claude',
    provider_session_id: 'prov-1',
    title: null,
    summary: 'A summary',
    status: null,
    message_count: 0,
    input_tokens: 0,
    output_tokens: 0,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
    total_tokens: 0,
    cost_usd: 0,
    model: null,
    last_activity: '2026-06-04T10:00:00Z',
    created_at: '2026-06-04T10:00:00Z',
    updated_at: '2026-06-04T10:00:00Z',
    last_user_message: 'hello from user',
    branch: 'main',
  },
  {
    app_session_id: 'app-2',
    project_path: '/repo/b',
    provider: 'claude',
    provider_session_id: 'prov-2',
    title: null,
    summary: 'Another',
    status: null,
    message_count: 0,
    input_tokens: 0,
    output_tokens: 0,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
    total_tokens: 0,
    cost_usd: 0,
    model: null,
    last_activity: '2026-06-03T10:00:00Z',
    created_at: '2026-06-03T10:00:00Z',
    updated_at: '2026-06-03T10:00:00Z',
    last_user_message: null,
    branch: null,
  },
];

jest.unstable_mockModule('@server/database/app-sessions', () => ({
  appSessionDb: {
    searchSessions: jest.fn(() => stubRows),
  },
}));

// Dynamic import AFTER the mock so the router factory picks up our stub.
const { default: createKnowledgeRouter } = await import('@server/routes/internal/knowledge');

function buildApp(): Express {
  const app = express();
  app.use(express.json());

  const allow = (_req: Request, _res: Response, next: NextFunction): void => next();
  const router = createKnowledgeRouter({ localhostOnly: allow });
  app.use('/api/internal', router);
  return app;
}

describe('GET /api/internal/knowledge/session-links/search response mapping', () => {
  let app: Express;
  beforeAll(() => {
    app = buildApp();
  });

  it('forwards lastUserMessage and branch on each session entry', async () => {
    const res = await request(app)
      .get('/api/internal/knowledge/session-links/search')
      .query({ q: '' })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.sessions)).toBe(true);
    expect(res.body.sessions).toHaveLength(2);

    expect(res.body.sessions[0]).toMatchObject({
      id: 'app-1',
      summary: 'A summary',
      projectPath: '/repo/a',
      projectName: 'a',
      lastActivity: '2026-06-04T10:00:00Z',
      provider: 'claude',
      lastUserMessage: 'hello from user',
      branch: 'main',
    });

    expect(res.body.sessions[1]).toMatchObject({
      id: 'app-2',
      lastUserMessage: null,
      branch: null,
    });
  });
});
