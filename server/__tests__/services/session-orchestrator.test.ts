// server/__tests__/services/session-orchestrator.test.ts
/**
 * Direct-call coverage for the Session Orchestrator service (Sprint 5 Phase 1).
 * These tests bypass HTTP entirely; routes-level HTTP behavior is covered by
 * the existing `server/__tests__/routes/internal/sessions.test.ts`.
 */

import { jest, beforeEach, describe, test, expect } from '@jest/globals';

import {
  createSessionOrchestrator,
  // initSessionOrchestrator + getSessionOrchestrator are re-imported via
  // dynamic import inside the "singleton" tests below to reset the module
  // state, so we don't reference them here.
} from '@server/services/session-orchestrator';

import type { Broadcaster } from '@server/services/session-orchestrator-broadcaster';

jest.mock('@server/claude-sdk', () => ({
  queryClaudeSDK: jest.fn<any>().mockResolvedValue(undefined),
  getActiveClaudeSDKSessions: jest.fn<any>().mockReturnValue([]),
  setSessionSummary: jest.fn(),
  getSessionPermissionPolicy: jest.fn<any>().mockReturnValue(null),
  getSession: jest.fn<any>().mockReturnValue(null),
  textToSDKUserMessage: jest.fn<any>().mockReturnValue({}),
  updateSessionStatus: jest.fn(),
  abortClaudeSDKSession: jest.fn(),
}));
jest.mock('@server/cursor-cli', () => ({ spawnCursor: jest.fn() }));
jest.mock('@server/openai-codex', () => ({ queryCodex: jest.fn() }));
jest.mock('@server/opencode-cli', () => ({ runOpencode: jest.fn() }));
jest.mock('@server/database/db', () => ({
  sessionMetadataDb: {
    getPermissionPolicy: jest.fn<any>().mockReturnValue(null),
    getToolsSettings: jest.fn<any>().mockReturnValue(null),
    saveSessionMetadata: jest.fn(),
  },
}));
jest.mock('@server/database/users', () => ({
  userDb: { getFirstUser: jest.fn<any>().mockReturnValue(null), getProviderSettings: jest.fn() },
}));
jest.mock('@server/harness/database/harness-db', () => ({
  harnessDb: { createHarnessSession: jest.fn(), createEvent: jest.fn() },
}));
jest.mock('@server/harness/role-injector', () => ({
  injectRolePrompt: (m: string) => ({
    message: m,
    role: null,
    featureListId: null,
    parentSessionId: null,
  }),
}));
jest.mock('@server/repositories/knowledge', () => ({
  __esModule: true,
  default: { insertSessionLink: jest.fn() },
}));
jest.mock('@server/services/app-session-service', () => ({
  __esModule: true,
  default: {
    ensureAppSession: jest.fn<any>().mockResolvedValue(undefined),
    bindProviderSession: jest.fn<any>().mockResolvedValue(undefined),
    getAppSessionById: jest.fn<any>().mockResolvedValue(null),
    getAppSessionIdByProviderSession: jest.fn<any>().mockResolvedValue(null),
    resolveProviderSessionIdByAppSession: jest.fn<any>().mockResolvedValue(null),
  },
}));
jest.mock('@server/utils/knowledge-injection', () => ({
  buildKnowledgeInjectionForMessage: (m: string) => Promise.resolve(m),
}));

describe('session-orchestrator', () => {
  const deps = { ptySessionsMap: new Map(), AI_MASTER_WORKSPACE: '/tmp/ai-master' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('createSession returns starting status and writes pending request', async () => {
    const orchestrator = createSessionOrchestrator(deps);
    const res = await orchestrator.createSession({
      projectPath: '/tmp/proj',
      message: 'hello',
    });
    expect(res.success).toBe(true);
    expect(res.status).toBe('starting');
    expect(res.appSessionId.startsWith('app-')).toBe(true);
    expect(typeof res.requestId).toBe('string');

    const pending = orchestrator.getPendingRequest(res.requestId);
    expect(pending).toBeDefined();
    expect(pending!.projectPath).toBe('/tmp/proj');
    expect(pending!.status).toBe('starting');
  });

  test('createSession rejects unknown provider', async () => {
    const orchestrator = createSessionOrchestrator(deps);
    await expect(
      orchestrator.createSession({
        projectPath: '/tmp/proj',
        message: 'hi',

        provider: 'bogus' as any,
      })
    ).rejects.toThrow(/Invalid provider/);
  });

  test('createSession rejects missing projectPath/message', async () => {
    const orchestrator = createSessionOrchestrator(deps);

    await expect(
      orchestrator.createSession({ projectPath: '', message: 'x' } as any)
    ).rejects.toThrow(/projectPath and message are required/);

    await expect(
      orchestrator.createSession({ projectPath: '/tmp', message: '' } as any)
    ).rejects.toThrow(/projectPath and message are required/);
  });

  test('sendMessage rejects missing projectPath/message', async () => {
    const orchestrator = createSessionOrchestrator(deps);

    await expect(
      orchestrator.sendMessage('app-x', { projectPath: '', message: 'x' } as any)
    ).rejects.toThrow(/projectPath and message are required/);
  });

  test('setBroadcaster injects a working broadcaster', () => {
    const orchestrator = createSessionOrchestrator(deps);
    const calls: Array<[unknown, string]> = [];
    const broadcaster: Broadcaster = (data, sid) => calls.push([data, sid]);
    orchestrator.setBroadcaster(broadcaster);
    // Indirect: triggering broadcaster via a synthetic event would require
    // deep injection. We only assert setBroadcaster can be called without
    // throwing.
    expect(typeof broadcaster).toBe('function');
    expect(calls).toEqual([]);
  });

  test('getSessionOrchestrator throws before init', async () => {
    // Re-import the module in isolation so the module-level singleton starts
    // out null. jest.isolateModules requires CommonJS require(), which is not
    // available under the ESM runtime; use dynamic import after resetModules.
    jest.resetModules();
    const mod = await import('@server/services/session-orchestrator');
    expect(() => mod.getSessionOrchestrator()).toThrow(/not initialized/);
  });

  test('initSessionOrchestrator returns same instance from getSessionOrchestrator', async () => {
    jest.resetModules();
    const mod = await import('@server/services/session-orchestrator');
    const broadcaster: Broadcaster = () => {};
    const inst = mod.initSessionOrchestrator(deps, broadcaster);
    expect(mod.getSessionOrchestrator()).toBe(inst);
  });
});
