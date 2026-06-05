/**
 * Unit tests for trySendEvent's interaction with DingTalkStreamEvents toggles.
 *
 * Strategy:
 *   - Mock @server/database/users to control the resolved Stream config
 *   - Mock the senders (ntfy / webhook / stream markdown) and assert call counts
 *   - One test per matrix case from the spec
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';

// ── Mocks (must come before importing the SUT) ─────────────────────────────

const mockGetFirstDingTalkStreamConfig = jest.fn();
const mockGetFirstDingTalkConfig = jest.fn();
const mockGetFirstNtfyConfig = jest.fn();

jest.unstable_mockModule('@server/database/users', () => ({
  userDb: {
    getFirstDingTalkStreamConfig: mockGetFirstDingTalkStreamConfig,
    getFirstDingTalkConfig: mockGetFirstDingTalkConfig,
    getFirstNtfyConfig: mockGetFirstNtfyConfig,
  },
}));

jest.unstable_mockModule('@server/database/app-sessions', () => ({
  appSessionDb: {
    getAppSessionByProviderSession: jest.fn(() => null),
  },
}));

const mockSendDingTalkStreamMarkdown = jest.fn<(title: string, text: string) => Promise<void>>(
  async () => undefined
);
jest.unstable_mockModule('@server/notifications/stream-card-sender', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
  sendDingTalkCard: jest.fn(async () => undefined),
}));

const mockSendDingTalkNotification = jest.fn(async () => undefined);
jest.unstable_mockModule('@server/notifications/dingtalk', () => ({
  sendDingTalkNotification: mockSendDingTalkNotification,
}));

const mockSendNtfyNotification = jest.fn(async () => undefined);
jest.unstable_mockModule('@server/notifications/ntfy', () => ({
  sendNotification: mockSendNtfyNotification,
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
const { notifySessionCompleted, notifySessionError, notifyPermissionRequest } =
  await import('@server/notifications/events');

const STREAM_BASE = {
  id: 1,
  dingtalk_app_key: 'AK',
  dingtalk_app_secret: 'AS',
  dingtalk_stream_enabled: 1,
  dingtalk_card_template_id: null,
  dingtalk_conversation_id: 'cid',
};

function setStreamEvents(eventsJson: string | null) {
  mockGetFirstDingTalkStreamConfig.mockReturnValue({
    ...STREAM_BASE,
    dingtalk_stream_events: eventsJson,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  // Disable ntfy + webhook unless a test opts in.
  mockGetFirstNtfyConfig.mockReturnValue(undefined);
  mockGetFirstDingTalkConfig.mockReturnValue(undefined);
});

describe('trySendEvent — stream events matrix', () => {
  it('C1 defaults (column NULL) — completed & error → markdown; permission → no markdown', async () => {
    setStreamEvents(null);

    notifySessionCompleted('sess-1', '/p', 'ok');
    notifySessionError('sess-2', '/p', 'fail');
    notifyPermissionRequest('sess-3', '/p', 'Bash', 'echo hi');

    // Let microtasks flush
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(2); // completed + error
    // formatDingTalk titles don't carry the event type marker (the body does),
    // so assert on the markdown text body (call[1]) which carries "会话完成" / "会话出错".
    const bodies = mockSendDingTalkStreamMarkdown.mock.calls.map((c) => String(c[1]));
    expect(bodies.some((t) => /会话完成|completed/i.test(t))).toBe(true);
    expect(bodies.some((t) => /会话出错|error/i.test(t))).toBe(true);
  });

  it('C2 all on — permission triggers a markdown', async () => {
    setStreamEvents(
      JSON.stringify({
        session_completed: true,
        session_error: true,
        permission_request: true,
        permission_card: true,
      })
    );

    notifyPermissionRequest('sess-A', '/p', 'Bash', 'echo hi');

    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('C3 all off — Stream silent for all three event types', async () => {
    setStreamEvents(
      JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: false,
        permission_card: false,
      })
    );

    notifySessionCompleted('s1', '/p', 'ok');
    notifySessionError('s2', '/p', 'fail');
    notifyPermissionRequest('s3', '/p', 'Bash', 'echo hi');

    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('C5 markdown only, card off — permission gets markdown', async () => {
    setStreamEvents(
      JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: true,
        permission_card: false,
      })
    );

    notifyPermissionRequest('s4', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('C6 malformed JSON — falls back to defaults', async () => {
    setStreamEvents('{this is not json');

    notifySessionCompleted('s5', '/p', 'ok');
    notifyPermissionRequest('s6', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    // session_completed default = true → 1 markdown; permission default = false → 0
    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('does not call webhook/ntfy senders when those configs are missing', async () => {
    setStreamEvents(null);
    notifySessionCompleted('s7', '/p', 'ok');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkNotification).not.toHaveBeenCalled();
    expect(mockSendNtfyNotification).not.toHaveBeenCalled();
  });
});
