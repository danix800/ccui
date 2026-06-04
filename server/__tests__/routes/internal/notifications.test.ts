/**
 * Unit tests for the notifications internal route (POST /api/internal/notifications/dingtalk/send).
 * Mocks @server/notifications so we never touch the real DingTalk OpenAPI.
 * Mounts the router on a tiny in-process Express app and drives it with supertest.
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import express from 'express';
import request from 'supertest';

// ── Mocks ────────────────────────────────────────────────────────────────────

const mockSendDingTalkStreamMarkdown =
  jest.fn<(title: string, text: string) => Promise<{ success: boolean; error?: string }>>();
const mockSendDingTalkStreamImage =
  jest.fn<(imagePath: string) => Promise<{ success: boolean; error?: string }>>();

jest.unstable_mockModule('@server/notifications', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
  sendDingTalkStreamImage: mockSendDingTalkStreamImage,
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// ── Dynamic import after mocking ─────────────────────────────────────────────

const { default: createNotificationsRouter } =
  await import('@server/routes/internal/notifications');

// ── App builder ──────────────────────────────────────────────────────────────

function buildApp() {
  const app = express();
  app.use(express.json());
  // localhostOnly is injected; in this unit test we just pass through.
  const localhostOnly: express.RequestHandler = (_req, _res, next) => next();
  app.use('/api/internal', createNotificationsRouter({ localhostOnly }));
  return app;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('POST /api/internal/notifications/dingtalk/send', () => {
  beforeEach(() => {
    mockSendDingTalkStreamMarkdown.mockReset();
    mockSendDingTalkStreamImage.mockReset();
  });

  it('returns 200 + {success: true} when stream send succeeds', async () => {
    mockSendDingTalkStreamMarkdown.mockResolvedValueOnce({ success: true });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello', text: '### Body' })
      .expect(200);

    expect(res.body).toEqual({ success: true });
    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledWith('Hello', '### Body');
  });

  it('returns 200 + {success: false, error} when stream send fails (not 4xx)', async () => {
    mockSendDingTalkStreamMarkdown.mockResolvedValueOnce({
      success: false,
      error: 'Stream not configured or no conversationId',
    });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello', text: 'body' })
      .expect(200);

    expect(res.body).toEqual({
      success: false,
      error: 'Stream not configured or no conversationId',
    });
  });

  it('returns 400 when title is missing', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ text: 'body' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('returns 400 when text is missing', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('returns 400 when title is an empty string', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: '', text: 'body' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('routes to image branch when image_path is provided (text ignored)', async () => {
    mockSendDingTalkStreamImage.mockResolvedValueOnce({ success: true });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ title: 'Hello', text: 'will be ignored', image_path: '/tmp/screenshot.png' })
      .expect(200);

    expect(res.body).toEqual({ success: true });
    expect(mockSendDingTalkStreamImage).toHaveBeenCalledWith('/tmp/screenshot.png');
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('image branch accepts request without title/text', async () => {
    mockSendDingTalkStreamImage.mockResolvedValueOnce({ success: true });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ image_path: '/tmp/screenshot.png' })
      .expect(200);

    expect(res.body).toEqual({ success: true });
    expect(mockSendDingTalkStreamImage).toHaveBeenCalledWith('/tmp/screenshot.png');
  });

  it('returns 200 + {success:false,error} when image upload fails downstream', async () => {
    mockSendDingTalkStreamImage.mockResolvedValueOnce({
      success: false,
      error: 'Image too large: 12345678 bytes (max 10485760)',
    });

    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ image_path: '/tmp/huge.png' })
      .expect(200);

    expect(res.body).toEqual({
      success: false,
      error: 'Image too large: 12345678 bytes (max 10485760)',
    });
  });

  it('returns 400 when image_path is an empty string AND title/text are missing', async () => {
    const res = await request(buildApp())
      .post('/api/internal/notifications/dingtalk/send')
      .send({ image_path: '' })
      .expect(400);

    expect(res.body).toEqual({ error: 'title and text are required' });
    expect(mockSendDingTalkStreamImage).not.toHaveBeenCalled();
    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });
});
