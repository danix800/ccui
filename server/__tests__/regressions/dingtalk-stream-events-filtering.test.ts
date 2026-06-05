/**
 * Regression: stream channel must respect per-event toggles.
 *
 * Before this fix, server/notifications/events.ts gated the stream markdown
 * send on a hardcoded `event.type !== 'permission_request'`, ignoring user
 * preferences entirely. After the fix, the stream markdown for permission_request
 * is sent iff streamConfig.events.permission_request is true.
 *
 * This test reuses the same mocking pattern as
 * server/__tests__/notifications/events.test.ts.
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';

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

jest.unstable_mockModule('@server/notifications/dingtalk', () => ({
  sendDingTalkNotification: jest.fn(async () => undefined),
}));
jest.unstable_mockModule('@server/notifications/ntfy', () => ({
  sendNotification: jest.fn(async () => undefined),
}));
jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { notifyPermissionRequest } = await import('@server/notifications/events');

const BASE = {
  id: 1,
  dingtalk_app_key: 'AK',
  dingtalk_app_secret: 'AS',
  dingtalk_stream_enabled: 1,
  dingtalk_card_template_id: null,
  dingtalk_conversation_id: 'cid',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGetFirstNtfyConfig.mockReturnValue(undefined);
  mockGetFirstDingTalkConfig.mockReturnValue(undefined);
});

describe('Regression: stream permission_request markdown gating', () => {
  it('sends markdown when permission_request:true', async () => {
    mockGetFirstDingTalkStreamConfig.mockReturnValue({
      ...BASE,
      dingtalk_stream_events: JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: true,
        permission_card: false,
      }),
    });

    notifyPermissionRequest('s1', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('does NOT send markdown when permission_request:false (replaces old hardcode)', async () => {
    mockGetFirstDingTalkStreamConfig.mockReturnValue({
      ...BASE,
      dingtalk_stream_events: JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: false,
        permission_card: false,
      }),
    });

    notifyPermissionRequest('s2', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });
});
