/**
 * Unit tests for AppSessionService.
 * Mocks repositories and database modules to test business logic in isolation.
 */

import { jest, beforeEach, describe, it, expect } from '@jest/globals';

// ── Type helper ───────────────────────────────────────────────────────────────

interface DbAppSessionRow {
  app_session_id: string;
  project_path: string;
  provider: string;
  provider_session_id?: string | null;
  title?: string | null;
  summary?: string | null;
  status?: string | null;
  message_count: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  total_tokens: number;
  cost_usd: number;
  model?: string | null;
  last_activity: string;
  created_at: string;
  updated_at: string;
}

function makeRow(overrides: Partial<DbAppSessionRow> = {}): DbAppSessionRow {
  return {
    app_session_id: `app-${Math.random().toString(36).slice(2)}`,
    project_path: '/project/test',
    provider: 'claude',
    provider_session_id: null,
    title: null,
    summary: null,
    status: null,
    message_count: 0,
    input_tokens: 0,
    output_tokens: 0,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
    total_tokens: 0,
    cost_usd: 0,
    model: null,
    last_activity: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockRepoCreate = jest.fn<(data: object) => Promise<DbAppSessionRow>>();
const mockRepoFindById = jest.fn<(id: string) => Promise<DbAppSessionRow | null>>();
const mockRepoFindByProviderSessionId = jest.fn<(id: string) => Promise<DbAppSessionRow | null>>();
const mockRepoFindByProject = jest.fn<(path: string) => Promise<DbAppSessionRow[]>>();
const mockRepoUpdate = jest.fn<(id: string, data: object) => Promise<void>>();

jest.unstable_mockModule('@server/repositories/app-session', () => ({
  default: {
    create: mockRepoCreate,
    findById: mockRepoFindById,
    findByProviderSessionId: mockRepoFindByProviderSessionId,
    findByProject: mockRepoFindByProject,
    update: mockRepoUpdate,
  },
}));

const mockIsSessionArchived = jest.fn<(id: string) => boolean>().mockReturnValue(false);

jest.unstable_mockModule('@server/database/archive', () => ({
  archiveDb: {
    isSessionArchived: mockIsSessionArchived,
  },
}));

const mockIndexMessage = jest.fn<() => boolean>().mockReturnValue(true);

jest.unstable_mockModule('@server/database/sessions', () => ({
  messageIndexDb: {
    indexMessage: mockIndexMessage,
  },
}));

// ── Dynamic import after mocking ─────────────────────────────────────────────

const { default: appSessionService } = await import('@server/services/app-session-service');

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('AppSessionService', () => {
  beforeEach(() => {
    mockRepoCreate.mockReset();
    mockRepoFindById.mockReset();
    mockRepoFindByProviderSessionId.mockReset();
    mockRepoFindByProject.mockReset();
    mockRepoUpdate.mockReset();
    mockIsSessionArchived.mockReset();
    mockIndexMessage.mockReset();

    mockIsSessionArchived.mockReturnValue(false);
    mockIndexMessage.mockReturnValue(true);
  });

  // ── generateAppSessionId ────────────────────────────────────────────────────

  describe('generateAppSessionId', () => {
    it('returns a string starting with "app-"', () => {
      const id = appSessionService.generateAppSessionId();
      expect(id).toMatch(/^app-/);
    });

    it('returns unique IDs on each call', () => {
      const id1 = appSessionService.generateAppSessionId();
      const id2 = appSessionService.generateAppSessionId();
      expect(id1).not.toBe(id2);
    });

    it('returns a non-empty string', () => {
      const id = appSessionService.generateAppSessionId();
      expect(id.length).toBeGreaterThan(4);
    });
  });

  // ── createAppSession ────────────────────────────────────────────────────────

  describe('createAppSession', () => {
    it('creates and returns a new app session', async () => {
      const row = makeRow({ app_session_id: 'app-test-1', project_path: '/project/a' });
      mockRepoCreate.mockResolvedValue(row);

      const result = await appSessionService.createAppSession({ projectPath: '/project/a' });
      expect(result.app_session_id).toBe('app-test-1');
      expect(mockRepoCreate).toHaveBeenCalledTimes(1);
    });

    it('uses provided appSessionId when given', async () => {
      const row = makeRow({ app_session_id: 'app-custom-id' });
      mockRepoCreate.mockResolvedValue(row);

      await appSessionService.createAppSession({
        appSessionId: 'app-custom-id',
        projectPath: '/project/a',
      });

      const callArg = mockRepoCreate.mock.calls[0]?.[0] as { appSessionId: string };
      expect(callArg.appSessionId).toBe('app-custom-id');
    });

    it('uses default provider "claude" when not specified', async () => {
      const row = makeRow();
      mockRepoCreate.mockResolvedValue(row);

      await appSessionService.createAppSession({ projectPath: '/project/a' });

      const callArg = mockRepoCreate.mock.calls[0]?.[0] as { provider: string };
      expect(callArg.provider).toBe('claude');
    });

    it('passes optional title and summary', async () => {
      const row = makeRow({ title: 'My session', summary: 'A test' });
      mockRepoCreate.mockResolvedValue(row);

      await appSessionService.createAppSession({
        projectPath: '/project/a',
        title: 'My session',
        summary: 'A test',
      });

      const callArg = mockRepoCreate.mock.calls[0]?.[0] as {
        title: string;
        summary: string;
      };
      expect(callArg.title).toBe('My session');
      expect(callArg.summary).toBe('A test');
    });
  });

  // ── ensureAppSession ────────────────────────────────────────────────────────

  describe('ensureAppSession', () => {
    it('returns existing session when appSessionId exists in DB', async () => {
      const existing = makeRow({ app_session_id: 'app-existing' });
      mockRepoFindById.mockResolvedValue(existing);

      const result = await appSessionService.ensureAppSession({
        appSessionId: 'app-existing',
        projectPath: '/project/a',
      });
      expect(result.app_session_id).toBe('app-existing');
      expect(mockRepoCreate).not.toHaveBeenCalled();
    });

    it('creates new session when appSessionId not found in DB', async () => {
      mockRepoFindById.mockResolvedValue(null);
      const newRow = makeRow({ app_session_id: 'app-new' });
      mockRepoCreate.mockResolvedValue(newRow);

      const result = await appSessionService.ensureAppSession({
        appSessionId: 'app-unknown',
        projectPath: '/project/a',
      });
      expect(result.app_session_id).toBe('app-new');
      expect(mockRepoCreate).toHaveBeenCalledTimes(1);
    });

    it('creates new session when no appSessionId provided', async () => {
      const newRow = makeRow({ app_session_id: 'app-generated' });
      mockRepoCreate.mockResolvedValue(newRow);

      const result = await appSessionService.ensureAppSession({ projectPath: '/project/a' });
      expect(result.app_session_id).toBe('app-generated');
      expect(mockRepoCreate).toHaveBeenCalledTimes(1);
    });
  });

  // ── ensureAppSessionForProviderSession ──────────────────────────────────────

  describe('ensureAppSessionForProviderSession', () => {
    it('updates and returns existing session when provider session found', async () => {
      const existing = makeRow({
        app_session_id: 'app-existing',
        provider_session_id: 'prov-sess-1',
        summary: 'existing summary',
        message_count: 5,
      });
      mockRepoFindByProviderSessionId.mockResolvedValue(existing);
      mockRepoUpdate.mockResolvedValue(undefined);
      const refreshed = makeRow({
        app_session_id: 'app-existing',
        provider_session_id: 'prov-sess-1',
        summary: 'existing summary',
        message_count: 5,
        provider: 'claude',
      });
      mockRepoFindById.mockResolvedValue(refreshed);

      const result = await appSessionService.ensureAppSessionForProviderSession({
        providerSessionId: 'prov-sess-1',
        projectPath: '/project/a',
        provider: 'claude',
      });

      expect(result).not.toBeNull();
      expect(result!.app_session_id).toBe('app-existing');
      expect(mockRepoUpdate).toHaveBeenCalledTimes(1);
    });

    it('creates new session when provider session not found', async () => {
      mockRepoFindByProviderSessionId.mockResolvedValue(null);
      mockIsSessionArchived.mockReturnValue(false);
      const newRow = makeRow({
        app_session_id: 'app-new-for-prov',
        provider_session_id: 'prov-sess-new',
      });
      mockRepoCreate.mockResolvedValue(newRow);

      const result = await appSessionService.ensureAppSessionForProviderSession({
        providerSessionId: 'prov-sess-new',
        projectPath: '/project/b',
        provider: 'claude',
      });

      expect(result).not.toBeNull();
      expect(mockRepoCreate).toHaveBeenCalledTimes(1);
    });

    it('returns null when provider session is archived (deleted)', async () => {
      mockRepoFindByProviderSessionId.mockResolvedValue(null);
      mockIsSessionArchived.mockReturnValue(true);

      const result = await appSessionService.ensureAppSessionForProviderSession({
        providerSessionId: 'archived-prov-sess',
        projectPath: '/project/c',
        provider: 'claude',
      });

      expect(result).toBeNull();
      expect(mockRepoCreate).not.toHaveBeenCalled();
    });

    it('does not override existing summary with opencode-generated placeholder', async () => {
      const existing = makeRow({
        app_session_id: 'app-oc',
        provider_session_id: 'prov-oc',
        summary: 'Custom user summary',
        message_count: 3,
      });
      mockRepoFindByProviderSessionId.mockResolvedValue(existing);
      mockRepoUpdate.mockResolvedValue(undefined);
      mockRepoFindById.mockResolvedValue(existing);

      await appSessionService.ensureAppSessionForProviderSession({
        providerSessionId: 'prov-oc',
        projectPath: '/project/a',
        provider: 'opencode',
        summary: 'New session - 2026-01-01T00:00:00Z', // generated placeholder
      });

      const updateArg = mockRepoUpdate.mock.calls[0]?.[1] as { summary: string };
      // Should keep the existing custom summary, not the generated one
      expect(updateArg.summary).toBe('Custom user summary');
    });

    it('caches providerSessionId → appSessionId mapping in memory', async () => {
      const existing = makeRow({
        app_session_id: 'app-cached',
        provider_session_id: 'prov-cached',
      });
      mockRepoFindByProviderSessionId.mockResolvedValue(existing);
      mockRepoUpdate.mockResolvedValue(undefined);
      mockRepoFindById.mockResolvedValue(existing);

      await appSessionService.ensureAppSessionForProviderSession({
        providerSessionId: 'prov-cached',
        projectPath: '/project/a',
        provider: 'claude',
      });

      // Second lookup should use in-memory cache
      const id = await appSessionService.getAppSessionIdByProviderSession('prov-cached');
      expect(id).toBe('app-cached');
    });
  });

  // ── bindProviderSession ─────────────────────────────────────────────────────

  describe('bindProviderSession', () => {
    it('returns null when appSessionId is missing', async () => {
      const result = await appSessionService.bindProviderSession({
        appSessionId: '',
        providerSessionId: 'prov-1',
      });
      expect(result).toBeNull();
    });

    it('returns null when providerSessionId is missing', async () => {
      const result = await appSessionService.bindProviderSession({
        appSessionId: 'app-1',
        providerSessionId: '',
      });
      expect(result).toBeNull();
    });

    it('binds provider session to app session', async () => {
      const row = makeRow({ app_session_id: 'app-bind', provider_session_id: 'prov-bind' });
      // No existing binding in DB
      mockRepoFindByProviderSessionId.mockResolvedValue(null);
      mockRepoUpdate.mockResolvedValue(undefined);
      mockRepoFindById.mockResolvedValue(row);

      const result = await appSessionService.bindProviderSession({
        appSessionId: 'app-bind',
        providerSessionId: 'prov-bind',
        provider: 'claude',
      });

      expect(mockRepoUpdate).toHaveBeenCalledTimes(1);
      expect(result).not.toBeNull();
    });

    it('keeps original binding when provider session already bound to different appSession', async () => {
      const existingRow = makeRow({ app_session_id: 'app-original' });
      // Simulate provider session already bound to 'app-original' in DB
      mockRepoFindByProviderSessionId.mockResolvedValue(existingRow);
      mockRepoFindById.mockResolvedValue(existingRow);

      const result = await appSessionService.bindProviderSession({
        appSessionId: 'app-new-attempt',
        providerSessionId: 'prov-already-bound',
      });

      expect(mockRepoUpdate).not.toHaveBeenCalled();
      expect(result?.app_session_id).toBe('app-original');
    });
  });

  // ── getAppSessionById ──────────────────────────────────────────────────────

  describe('getAppSessionById', () => {
    it('returns session from repository', async () => {
      const row = makeRow({ app_session_id: 'app-lookup' });
      mockRepoFindById.mockResolvedValue(row);

      const result = await appSessionService.getAppSessionById('app-lookup');
      expect(result?.app_session_id).toBe('app-lookup');
    });

    it('returns null when session not found', async () => {
      mockRepoFindById.mockResolvedValue(null);
      const result = await appSessionService.getAppSessionById('app-not-found');
      expect(result).toBeNull();
    });
  });

  // ── getAppSessionsByProject ─────────────────────────────────────────────────

  describe('getAppSessionsByProject', () => {
    it('returns sessions for a project', async () => {
      const rows = [
        makeRow({ app_session_id: 'app-1', project_path: '/project/a' }),
        makeRow({ app_session_id: 'app-2', project_path: '/project/a' }),
      ];
      mockRepoFindByProject.mockResolvedValue(rows);

      const result = await appSessionService.getAppSessionsByProject('/project/a');
      expect(result).toHaveLength(2);
    });

    it('returns empty array when no sessions exist', async () => {
      mockRepoFindByProject.mockResolvedValue([]);
      const result = await appSessionService.getAppSessionsByProject('/no/sessions');
      expect(result).toEqual([]);
    });
  });

  // ── getAppSessionIdByProviderSession ────────────────────────────────────────

  describe('getAppSessionIdByProviderSession', () => {
    it('returns null when session not found in cache or DB', async () => {
      mockRepoFindByProviderSessionId.mockResolvedValue(null);
      const result = await appSessionService.getAppSessionIdByProviderSession('prov-not-found');
      expect(result).toBeNull();
    });

    it('returns appSessionId from DB when not cached', async () => {
      const row = makeRow({ app_session_id: 'app-from-db', provider_session_id: 'prov-db' });
      mockRepoFindByProviderSessionId.mockResolvedValue(row);

      const result = await appSessionService.getAppSessionIdByProviderSession('prov-db');
      expect(result).toBe('app-from-db');
    });
  });

  // ── peekAppSessionIdByProviderSession ──────────────────────────────────────

  describe('peekAppSessionIdByProviderSession', () => {
    it('returns null when no in-memory cache entry exists', () => {
      const result = appSessionService.peekAppSessionIdByProviderSession('prov-not-in-cache-xyz');
      expect(result).toBeNull();
    });
  });

  // ── getProviderSessionIdByAppSession ────────────────────────────────────────

  describe('getProviderSessionIdByAppSession', () => {
    it('returns null when no in-memory cache entry exists', () => {
      const result = appSessionService.getProviderSessionIdByAppSession('app-not-in-cache-xyz');
      expect(result).toBeNull();
    });
  });

  // ── resolveProviderSessionIdByAppSession ────────────────────────────────────

  describe('resolveProviderSessionIdByAppSession', () => {
    it('returns null when session not found', async () => {
      mockRepoFindById.mockResolvedValue(null);
      const result = await appSessionService.resolveProviderSessionIdByAppSession('app-xyz');
      expect(result).toBeNull();
    });

    it('returns provider session id from DB', async () => {
      const row = makeRow({
        app_session_id: 'app-resolve',
        provider_session_id: 'prov-resolved',
      });
      mockRepoFindById.mockResolvedValue(row);

      const result = await appSessionService.resolveProviderSessionIdByAppSession('app-resolve');
      expect(result).toBe('prov-resolved');
    });

    it('caches the resolved mapping', async () => {
      const row = makeRow({
        app_session_id: 'app-cache-test',
        provider_session_id: 'prov-cache-test',
      });
      mockRepoFindById.mockResolvedValue(row);

      await appSessionService.resolveProviderSessionIdByAppSession('app-cache-test');

      // Second call should use in-memory cache
      const cached = appSessionService.getProviderSessionIdByAppSession('app-cache-test');
      expect(cached).toBe('prov-cache-test');
    });
  });

  // ── recordUserMessage ──────────────────────────────────────────────────────

  describe('recordUserMessage', () => {
    it('calls messageIndexDb.indexMessage', () => {
      mockIndexMessage.mockReturnValue(true);
      mockRepoFindById.mockResolvedValue(makeRow({ app_session_id: 'app-msg', message_count: 2 }));
      mockRepoUpdate.mockResolvedValue(undefined);

      const result = appSessionService.recordUserMessage({
        appSessionId: 'app-msg',
        projectPath: '/project/a',
        role: 'user',
        content: 'Hello',
      });

      expect(result).toBe(true);
      expect(mockIndexMessage).toHaveBeenCalledTimes(1);
    });

    it('returns false when indexMessage fails', () => {
      mockIndexMessage.mockReturnValue(false);

      const result = appSessionService.recordUserMessage({
        appSessionId: 'app-msg-fail',
        projectPath: '/project/a',
        role: 'user',
        content: 'Hello',
      });

      expect(result).toBe(false);
    });

    it('uses provided messageId', () => {
      mockIndexMessage.mockReturnValue(true);
      mockRepoFindById.mockResolvedValue(makeRow({ message_count: 0 }));
      mockRepoUpdate.mockResolvedValue(undefined);

      appSessionService.recordUserMessage({
        appSessionId: 'app-msg-id',
        projectPath: '/project/a',
        messageId: 'custom-msg-id',
        role: 'user',
        content: 'Test',
      });

      const callArg = (mockIndexMessage.mock.calls[0] as unknown[])?.[2] as unknown as {
        id: string;
      };
      expect(callArg.id).toBe('custom-msg-id');
    });

    it('uses provided createdAt timestamp', () => {
      mockIndexMessage.mockReturnValue(true);
      mockRepoFindById.mockResolvedValue(makeRow({ message_count: 0 }));
      mockRepoUpdate.mockResolvedValue(undefined);

      const ts = '2026-01-01T00:00:00.000Z';
      appSessionService.recordUserMessage({
        appSessionId: 'app-ts',
        projectPath: '/project/a',
        role: 'user',
        content: 'Test',
        createdAt: ts,
      });

      const callArg = (mockIndexMessage.mock.calls[0] as unknown[])?.[2] as unknown as {
        created_at: string;
      };
      expect(callArg.created_at).toBe(ts);
    });

    it('does not update session when indexMessage returns false', () => {
      mockIndexMessage.mockReturnValue(false);

      appSessionService.recordUserMessage({
        appSessionId: 'app-no-update',
        projectPath: '/project/a',
        role: 'user',
        content: 'Fail',
      });

      // Since indexMessage returned false, update should NOT be called
      // (the async update is only triggered on success)
      expect(mockRepoUpdate).not.toHaveBeenCalled();
    });
  });
});
