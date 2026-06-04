/**
 * Unit tests for sendDingTalkStreamImage.
 *
 * Strategy:
 *   - Mock @server/notifications/stream-client to control config + access token
 *   - Mock @server/utils/logger to silence output
 *   - Stub global fetch per test (upload + send)
 *   - Use real temp files (avoids brittle fs mocking)
 *
 * The route layer is already covered by routes/internal/notifications.test.ts;
 * this file covers the helper itself so incremental-coverage stays above the
 * pre-commit gate.
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { jest, describe, it, expect, beforeEach, afterAll } from '@jest/globals';

// ── Mocks (must come before importing the SUT) ─────────────────────────────

const mockGetStreamConfig = jest.fn<() => { appKey: string } | null>();
const mockGetGroupConversationId = jest.fn<() => string | null>();
const mockGetAccessToken = jest.fn<() => Promise<string | null>>();

jest.unstable_mockModule('@server/notifications/stream-client', () => ({
  getStreamConfig: mockGetStreamConfig,
  getGroupConversationId: mockGetGroupConversationId,
  getAccessToken: mockGetAccessToken,
  // Unused by the image helper but referenced via the same import; provide stubs.
  getCardTemplateId: jest.fn(() => undefined),
  startStream: jest.fn(),
  stopStream: jest.fn(),
  isStreamConnected: jest.fn(() => false),
  getStreamClient: jest.fn(() => null),
  setGroupConversationId: jest.fn(),
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { sendDingTalkStreamImage } = await import('@server/notifications/stream-card-sender');

// ── Temp file helpers ──────────────────────────────────────────────────────

const tmpRoot = path.join(os.tmpdir(), `ccui-stream-image-test-${Date.now()}`);
const createdFiles: string[] = [];

async function writeTempFile(name: string, size: number): Promise<string> {
  await fs.mkdir(tmpRoot, { recursive: true });
  const p = path.join(tmpRoot, name);
  await fs.writeFile(p, Buffer.alloc(size, 1));
  createdFiles.push(p);
  return p;
}

afterAll(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

// ── Fetch stubbing ─────────────────────────────────────────────────────────

type FetchResult = { ok: boolean; status?: number; json?: unknown; text?: string };

function stubFetch(...sequence: Array<FetchResult | Error>): jest.SpiedFunction<typeof fetch> {
  const spy = jest.spyOn(global, 'fetch') as jest.SpiedFunction<typeof fetch>;
  let call = 0;
  spy.mockImplementation(async () => {
    const next = sequence[call++];
    if (!next) throw new Error(`unexpected fetch call #${call}`);
    if (next instanceof Error) throw next;
    return {
      ok: next.ok,
      status: next.status ?? (next.ok ? 200 : 500),
      json: async () => next.json,
      text: async () => next.text ?? '',
    } as unknown as Response;
  });
  return spy;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('sendDingTalkStreamImage', () => {
  beforeEach(() => {
    mockGetStreamConfig.mockReset();
    mockGetGroupConversationId.mockReset();
    mockGetAccessToken.mockReset();
    jest.restoreAllMocks();
    // Default: fully configured
    mockGetStreamConfig.mockReturnValue({ appKey: 'test-app-key' });
    mockGetGroupConversationId.mockReturnValue('conv-123');
    mockGetAccessToken.mockResolvedValue('token-abc');
  });

  it('returns error when stream is not configured', async () => {
    mockGetStreamConfig.mockReturnValue(null);
    const res = await sendDingTalkStreamImage('/any/path.png');
    expect(res).toEqual({
      success: false,
      error: 'Stream not configured or no conversationId',
    });
  });

  it('returns error when no group conversationId is registered', async () => {
    mockGetGroupConversationId.mockReturnValue(null);
    const res = await sendDingTalkStreamImage('/any/path.png');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/no conversationId/);
  });

  it('returns error when image file does not exist', async () => {
    const res = await sendDingTalkStreamImage('/no/such/file.png');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Image not found/);
  });

  it('returns error when path is a directory', async () => {
    await fs.mkdir(tmpRoot, { recursive: true });
    const res = await sendDingTalkStreamImage(tmpRoot);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Not a file/);
  });

  it('returns error when image exceeds 10 MB', async () => {
    const big = await writeTempFile('big.png', 10 * 1024 * 1024 + 1);
    const res = await sendDingTalkStreamImage(big);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/too large/);
  });

  it('returns error when image is empty', async () => {
    const empty = await writeTempFile('empty.png', 0);
    const res = await sendDingTalkStreamImage(empty);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/empty/);
  });

  it('returns error when access token is unavailable', async () => {
    mockGetAccessToken.mockResolvedValue(null);
    const small = await writeTempFile('tok.png', 16);
    const res = await sendDingTalkStreamImage(small);
    expect(res).toEqual({
      success: false,
      error: 'Failed to get DingTalk access token',
    });
  });

  it('returns error when upload responds non-2xx', async () => {
    const small = await writeTempFile('http5xx.png', 16);
    stubFetch({ ok: false, status: 502, text: 'bad gateway' });
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Upload HTTP 502/);
  });

  it('returns error when upload returns errcode != 0', async () => {
    const small = await writeTempFile('errcode.png', 16);
    stubFetch({ ok: true, json: { errcode: 40001, errmsg: 'invalid token' } });
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Upload error 40001/);
  });

  it('returns error when upload response is missing media_id', async () => {
    const small = await writeTempFile('nomedia.png', 16);
    stubFetch({ ok: true, json: { errcode: 0 } });
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/missing media_id/);
  });

  it('returns error when upload fetch throws', async () => {
    const small = await writeTempFile('uperr.png', 16);
    stubFetch(new Error('ECONNRESET'));
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toBe('ECONNRESET');
  });

  it('returns error when send responds non-2xx', async () => {
    const small = await writeTempFile('send5xx.png', 16);
    stubFetch(
      { ok: true, json: { errcode: 0, media_id: 'mid-1' } },
      { ok: false, status: 500, text: 'server error' }
    );
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/HTTP 500/);
  });

  it('returns error when send response includes error code', async () => {
    const small = await writeTempFile('sendcode.png', 16);
    stubFetch(
      { ok: true, json: { errcode: 0, media_id: 'mid-2' } },
      { ok: true, json: { code: 'X1', message: 'denied' } }
    );
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/DingTalk error X1/);
  });

  it('returns error when send fetch throws', async () => {
    const small = await writeTempFile('senderr.png', 16);
    stubFetch({ ok: true, json: { errcode: 0, media_id: 'mid-3' } }, new Error('socket hang up'));
    const res = await sendDingTalkStreamImage(small);
    expect(res.success).toBe(false);
    expect(res.error).toBe('socket hang up');
  });

  it('succeeds on the happy path and posts the correct payload', async () => {
    const small = await writeTempFile('ok.png', 32);
    const fetchSpy = stubFetch(
      { ok: true, json: { errcode: 0, media_id: 'media-happy' } },
      { ok: true, json: { processQueryKey: 'pqk' } }
    );

    const res = await sendDingTalkStreamImage(small);
    expect(res).toEqual({ success: true });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [uploadUrl, uploadInit] = fetchSpy.mock.calls[0]!;
    expect(String(uploadUrl)).toMatch(/oapi\.dingtalk\.com\/media\/upload/);
    expect(String(uploadUrl)).toMatch(/access_token=token-abc/);
    expect(String(uploadUrl)).toMatch(/type=image/);
    expect((uploadInit as RequestInit).method).toBe('POST');

    const [sendUrl, sendInit] = fetchSpy.mock.calls[1]!;
    expect(String(sendUrl)).toBe('https://api.dingtalk.com/v1.0/robot/groupMessages/send');
    const body = JSON.parse(String((sendInit as RequestInit).body));
    expect(body).toMatchObject({
      robotCode: 'test-app-key',
      openConversationId: 'conv-123',
      msgKey: 'sampleImageMsg',
    });
    expect(JSON.parse(body.msgParam)).toEqual({ photoURL: 'media-happy' });
  });
});
