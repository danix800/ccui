/**
 * useShareApi — P4-1 hook that talks to owner endpoints under
 * /api/session-share/:appSessionId.
 *
 * Six branches covered (per brief P4-1):
 *   1. Initial fetch — 200 hydrates currentShare.
 *   2. Initial fetch — 404 leaves currentShare null (no error).
 *   3. createOrRenew — POST returns share payload.
 *   4. rotate       — POST /rotate returns new token.
 *   5. revoke       — DELETE clears currentShare.
 *   6. network error — fetch rejects and error state is surfaced.
 */
import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useShareApi } from '@/hooks/useShareApi';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const makeResponse = (data: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(data),
  }) as unknown as Response;

const originalFetch = globalThis.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.setItem('auth-token', 'test-token');
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('useShareApi', () => {
  const APP_SESSION_ID = 'app-share-hook-test';
  const sharePayload = {
    shareUrl: 'http://localhost:3010/share/abc123',
    token: 'abc123',
    expiresAt: Date.now() + 60 * 60 * 1000,
  };

  it('hydrates currentShare from GET 200', async () => {
    fetchMock.mockResolvedValueOnce(makeResponse(sharePayload, 200));

    const { result } = renderHook(() => useShareApi(APP_SESSION_ID));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.currentShare).toEqual(sharePayload);
    expect(result.current.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/session-share/${APP_SESSION_ID}`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      })
    );
  });

  it('treats GET 404 as "no share" (currentShare null, no error)', async () => {
    fetchMock.mockResolvedValueOnce(makeResponse({ error: 'not found' }, 404));

    const { result } = renderHook(() => useShareApi(APP_SESSION_ID));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.currentShare).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('createOrRenew posts and updates currentShare', async () => {
    // Initial GET returns 404 (no existing share).
    fetchMock.mockResolvedValueOnce(makeResponse({ error: 'not found' }, 404));
    // createOrRenew POST returns payload.
    fetchMock.mockResolvedValueOnce(makeResponse(sharePayload, 200));

    const { result } = renderHook(() => useShareApi(APP_SESSION_ID));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let created: typeof sharePayload | undefined;
    await act(async () => {
      created = await result.current.createOrRenew();
    });

    expect(created).toEqual(sharePayload);
    expect(result.current.currentShare).toEqual(sharePayload);
    // Verify the POST call
    const postCall = fetchMock.mock.calls[1];
    expect(postCall[0]).toBe(`/api/session-share/${APP_SESSION_ID}`);
    expect(postCall[1]).toMatchObject({ method: 'POST' });
  });

  it('rotate posts to /rotate and updates currentShare', async () => {
    fetchMock.mockResolvedValueOnce(makeResponse(sharePayload, 200));
    const rotated = {
      ...sharePayload,
      token: 'newtoken',
      shareUrl: 'http://localhost:3010/share/newtoken',
    };
    fetchMock.mockResolvedValueOnce(makeResponse(rotated, 200));

    const { result } = renderHook(() => useShareApi(APP_SESSION_ID));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let out: typeof sharePayload | undefined;
    await act(async () => {
      out = await result.current.rotate();
    });

    expect(out?.token).toBe('newtoken');
    expect(result.current.currentShare?.token).toBe('newtoken');
    const rotateCall = fetchMock.mock.calls[1];
    expect(rotateCall[0]).toBe(`/api/session-share/${APP_SESSION_ID}/rotate`);
    expect(rotateCall[1]).toMatchObject({ method: 'POST' });
  });

  it('revoke sends DELETE and clears currentShare', async () => {
    fetchMock.mockResolvedValueOnce(makeResponse(sharePayload, 200));
    fetchMock.mockResolvedValueOnce(makeResponse({ success: true }, 200));

    const { result } = renderHook(() => useShareApi(APP_SESSION_ID));
    await waitFor(() => expect(result.current.currentShare).not.toBeNull());

    await act(async () => {
      await result.current.revoke();
    });

    expect(result.current.currentShare).toBeNull();
    const delCall = fetchMock.mock.calls[1];
    expect(delCall[0]).toBe(`/api/session-share/${APP_SESSION_ID}`);
    expect(delCall[1]).toMatchObject({ method: 'DELETE' });
  });

  it('surfaces network errors in error state', async () => {
    fetchMock.mockRejectedValueOnce(new Error('boom'));

    const { result } = renderHook(() => useShareApi(APP_SESSION_ID));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.error).toBe('boom');
    expect(result.current.currentShare).toBeNull();
  });
});
