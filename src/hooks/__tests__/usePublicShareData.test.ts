/**
 * P3-1a — Failing test for usePublicShareData hook.
 *
 * Hook contract (see docs/plans/session-share-plan.md L798-L1200 and task brief):
 *   - GET /api/public/share/:token/session with NO auth header
 *   - 200 → { data: PublicShareData, error: null, loading: false }
 *   - 410 → { data: null, error: 'gone', loading: false }
 *   - 400 → { data: null, error: 'invalid_token', loading: false }
 *   - other network / fetch failures → { data: null, error: 'network', loading: false }
 *   - token undefined → { data: null, error: null, loading: false } (no fetch)
 *
 * Response body per server route (server/routes/public-share.ts):
 *   {
 *     app_session_id,
 *     shared_by,
 *     expires_at,
 *     session_metadata: { project_path, title, summary, created_at,
 *                         last_activity, message_count, model }
 *   }
 *
 * Zero-coupling requirement (task brief): the hook MUST use plain `fetch`
 * with NO Authorization header. Public viewers do not have an account.
 */

import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePublicShareData } from '@/hooks/usePublicShareData';

// Preserve original global fetch so we can restore it after each test.
const originalFetch = global.fetch;

function makeSuccessPayload() {
  return {
    app_session_id: 'app-abc-123',
    shared_by: 'alice@example.com',
    expires_at: '2026-12-31T23:59:59.000Z',
    session_metadata: {
      project_path: '/tmp/demo',
      title: 'Demo Session',
      summary: 'A demo shared session.',
      created_at: '2026-09-01T10:00:00.000Z',
      last_activity: '2026-09-10T10:00:00.000Z',
      message_count: 42,
      model: 'claude-opus-4-7',
    },
    // Heal-1 H-2a: the public route now returns a full transcript. Existing
    // tests that don't care about messages still work — normalization of []
    // yields [].
    messages: [] as unknown[],
  };
}

beforeEach(() => {
  // Replace global fetch with a spy per test.
  global.fetch = vi.fn() as unknown as typeof global.fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
  vi.clearAllMocks();
});

describe('usePublicShareData', () => {
  it('returns data on 200 with no Authorization header', async () => {
    const payload = makeSuccessPayload();
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => payload,
    } as Response);

    const { result } = renderHook(() => usePublicShareData('deadbeef'.repeat(4)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toEqual(payload);
    expect(result.current.error).toBeNull();

    // Verify fetch was called with the correct URL and NO Authorization header.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    expect(url).toBe(`/api/public/share/${'deadbeef'.repeat(4)}/session`);
    // Zero-coupling: no Authorization header must be present in the request.
    const headers = new Headers((init && init.headers) || undefined);
    expect(headers.has('Authorization')).toBe(false);
  });

  it("sets error='gone' on 410", async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 410,
      json: async () => ({ error: 'share_expired_or_missing' }),
    } as Response);

    const { result } = renderHook(() => usePublicShareData('deadbeef'.repeat(4)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe('gone');
  });

  it("sets error='invalid_token' on 400", async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ error: 'invalid_token' }),
    } as Response);

    const { result } = renderHook(() => usePublicShareData('deadbeef'.repeat(4)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe('invalid_token');
  });

  it("sets error='network' when fetch rejects", async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => usePublicShareData('deadbeef'.repeat(4)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe('network');
  });

  it("sets error='network' on unexpected 5xx", async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    } as Response);

    const { result } = renderHook(() => usePublicShareData('deadbeef'.repeat(4)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe('network');
  });

  it('does not fetch when token is undefined', async () => {
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;

    const { result } = renderHook(() => usePublicShareData(undefined));

    // Loading should be false immediately, no error, no data, no fetch.
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.data).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /**
   * Heal-1 H-2a: the hook MUST expose the transcript as `data.messages`
   * normalized into `AppChatMessage`-shape (type/content/timestamp) so the
   * PublicPresentationPage can mount <PresentationOverlay> without doing its
   * own conversion. The server returns raw provider JSONL rows shaped as
   * `{ message: { role, content }, timestamp }`; the hook is responsible for
   * running them through `convertSessionMessages` before storing them.
   */
  it('normalizes the transcript from raw provider rows into AppChatMessage[]', async () => {
    const payload = {
      ...makeSuccessPayload(),
      messages: [
        {
          id: 'm-user',
          message: { role: 'user', content: 'Hello Heal-1' },
          timestamp: '2026-09-11T00:00:00.000Z',
          session_id: 'app-abc-123',
        },
        {
          id: 'm-assistant',
          message: { role: 'assistant', content: 'Assistant reply for Heal-1' },
          timestamp: '2026-09-11T00:00:01.000Z',
          session_id: 'app-abc-123',
        },
      ],
    };
    const fetchMock = global.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => payload,
    } as Response);

    const { result } = renderHook(() => usePublicShareData('deadbeef'.repeat(4)));

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Contract: `data.messages` is a real array with the seeded turns.
    expect(Array.isArray(result.current.data?.messages)).toBe(true);
    expect(result.current.data?.messages.length).toBe(2);

    // Normalization: AppChatMessage uses `.type` (not `.role`) so the presentation
    // filter can distinguish user/assistant turns without knowing the raw shape.
    const types = (result.current.data?.messages ?? []).map((m) => m.type);
    expect(types).toEqual(['user', 'assistant']);
    // Content must survive normalization.
    const contents = (result.current.data?.messages ?? []).map((m) => m.content);
    expect(contents).toEqual(['Hello Heal-1', 'Assistant reply for Heal-1']);
  });
});
