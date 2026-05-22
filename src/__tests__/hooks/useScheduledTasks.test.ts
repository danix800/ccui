import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import type { ScheduledTask } from '@/hooks/useScheduledTasks';

// ---------------------------------------------------------------------------
// Mock authenticatedFetch before importing the hook
// ---------------------------------------------------------------------------

const mockAuthenticatedFetch = vi.fn<() => Promise<Response>>();

vi.mock('@/utils/api', () => ({
  authenticatedFetch: (...args: unknown[]) => mockAuthenticatedFetch(...(args as [])),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const { useScheduledTasks } = await import('@/hooks/useScheduledTasks');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id: 'task-1',
    cron: '*/5 * * * *',
    cronHuman: 'Every 5 min',
    prompt: 'check status',
    promptPreview: 'check status',
    recurring: true,
    durable: false,
    createdAt: null,
    lastFiredAt: null,
    sessionId: null,
    sessionActive: false,
    nextFireTime: null,
    ...overrides,
  };
}

function makeFetchResponse(tasks: ScheduledTask[], ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve({ tasks }),
  } as unknown as Response;
}

// ---------------------------------------------------------------------------
beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ===========================================================================
// useScheduledTasks
// ===========================================================================

describe('useScheduledTasks', () => {
  it('returns empty tasks and does not fetch when projectPath is null', async () => {
    const { result } = renderHook(() => useScheduledTasks(null));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.tasks).toEqual([]);
    expect(mockAuthenticatedFetch).not.toHaveBeenCalled();
  });

  it('returns empty tasks when projectPath is undefined', async () => {
    const { result } = renderHook(() => useScheduledTasks(undefined));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.tasks).toEqual([]);
    expect(mockAuthenticatedFetch).not.toHaveBeenCalled();
  });

  it('fetches tasks on mount when projectPath is provided', async () => {
    const task = makeTask();
    mockAuthenticatedFetch.mockResolvedValue(makeFetchResponse([task]));

    const { result } = renderHook(() => useScheduledTasks('/my/project'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
    });

    expect(result.current.tasks[0].id).toBe('task-1');
    expect(result.current.loading).toBe(false);
    expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
      '/api/internal/scheduled-tasks?projectPath=%2Fmy%2Fproject'
    );
  });

  it('sets tasks to empty array when fetch response is not ok', async () => {
    mockAuthenticatedFetch.mockResolvedValue(makeFetchResponse([], false));

    const { result } = renderHook(() => useScheduledTasks('/my/project'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.tasks).toEqual([]);
  });

  it('sets tasks to empty array when fetch throws an error', async () => {
    mockAuthenticatedFetch.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useScheduledTasks('/my/project'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.tasks).toEqual([]);
  });

  it('provides a refresh function that re-fetches tasks', async () => {
    const task = makeTask();
    mockAuthenticatedFetch.mockResolvedValue(makeFetchResponse([task]));

    const { result } = renderHook(() => useScheduledTasks('/p'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
    });

    // Clear and set up new response
    mockAuthenticatedFetch.mockClear();
    const task2 = makeTask({ id: 'task-2', prompt: 'new task' });
    mockAuthenticatedFetch.mockResolvedValue(makeFetchResponse([task, task2]));

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.tasks).toHaveLength(2);
    expect(mockAuthenticatedFetch).toHaveBeenCalledTimes(1);
  });
});
