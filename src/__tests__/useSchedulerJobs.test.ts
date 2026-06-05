import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SchedulerJob, JobRun } from '@/hooks/useSchedulerJobs';

// ── Mocks ───────────────────────────────────────────────────

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Import after mocks are set up
const { authenticatedFetch } = await import('@/utils/api');
const { useSchedulerJobs } = await import('@/hooks/useSchedulerJobs');

const mockFetch = vi.mocked(authenticatedFetch);

// ── Factories ───────────────────────────────────────────────

function makeJob(overrides: Partial<SchedulerJob> = {}): SchedulerJob {
  return {
    id: 'job-1',
    name: 'Test Job',
    project_path: '/test/project',
    prompt: 'do something',
    schedule_type: 'cron',
    cron_expr: '*/5 * * * *',
    cron_human: 'Every 5 minutes',
    next_fire_time: new Date(Date.now() + 300_000).toISOString(),
    execution_mode: 'new_session',
    target_session_id: null,
    model: 'claude-sonnet-4-6',
    permission_mode: 'auto_safe',
    status: 'active',
    paused_reason: null,
    last_resumed_at: '2026-01-01T00:00:00Z',
    last_run_status: null,
    last_run_at: null,
    last_run_error: null,
    skip_if_running: false,
    expires_at: null,
    max_runs: null,
    run_count: 3,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeRun(overrides: Partial<JobRun> = {}): JobRun {
  return {
    id: 'run-1',
    job_id: 'job-1',
    fired_at: '2026-01-01T12:00:00Z',
    status: 'completed',
    session_id: 'session-abc',
    error: null,
    completed_at: '2026-01-01T12:05:00Z',
    created_at: '2026-01-01T12:00:00Z',
    ...overrides,
  };
}

function mockOkResponse(data: unknown): Response {
  return { ok: true, json: () => Promise.resolve(data) } as Response;
}

function mockErrorResponse(status = 500): Response {
  return { ok: false, status, json: () => Promise.resolve({}) } as Response;
}

// ── Tests ───────────────────────────────────────────────────

describe('useSchedulerJobs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fetches jobs on mount', async () => {
    const jobs = [makeJob()];
    mockFetch.mockResolvedValue(mockOkResponse({ jobs }));

    const { result } = renderHook(() => useSchedulerJobs());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs');
    expect(result.current.jobs).toEqual(jobs);
  });

  it('sets loading true while fetching', async () => {
    let resolve!: (v: Response) => void;
    mockFetch.mockReturnValue(new Promise((r) => (resolve = r)));

    const { result } = renderHook(() => useSchedulerJobs());

    // loading should be true while fetch is pending
    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolve(mockOkResponse({ jobs: [] }));
    });

    expect(result.current.loading).toBe(false);
  });

  it('handles fetch failure gracefully', async () => {
    mockFetch.mockResolvedValue(mockErrorResponse(500));

    const { result } = renderHook(() => useSchedulerJobs());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.jobs).toEqual([]);
  });

  it('handles network error gracefully', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useSchedulerJobs());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.jobs).toEqual([]);
  });

  it('defaults to empty array when response has no jobs field', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({}));

    const { result } = renderHook(() => useSchedulerJobs());

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.jobs).toEqual([]);
  });

  it('polls every 30 seconds', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    renderHook(() => useSchedulerJobs());

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    // Advance 30s for the interval
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  it('pauseJob calls API and refreshes', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [makeJob()] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockClear();
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    await act(async () => {
      await result.current.pauseJob('job-1');
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs/job-1/pause', {
      method: 'POST',
    });
    // Also triggers a refresh
    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs');
  });

  it('resumeJob calls API and refreshes', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [makeJob({ status: 'paused' })] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockClear();
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    await act(async () => {
      await result.current.resumeJob('job-1');
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs/job-1/resume', {
      method: 'POST',
    });
  });

  it('triggerJob calls API and refreshes', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [makeJob()] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockClear();
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    await act(async () => {
      await result.current.triggerJob('job-1');
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs/job-1/trigger', {
      method: 'POST',
    });
  });

  it('deleteJob calls API and refreshes', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [makeJob()] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockClear();
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    await act(async () => {
      await result.current.deleteJob('job-1');
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs/job-1', {
      method: 'DELETE',
    });
  });

  it('getJobRuns returns runs on success', async () => {
    const runs = [makeRun()];
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockResolvedValue(mockOkResponse({ runs }));

    let fetchedRuns: JobRun[] = [];
    await act(async () => {
      fetchedRuns = await result.current.getJobRuns('job-1', 5);
    });

    expect(fetchedRuns).toEqual(runs);
    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs/job-1/runs?limit=5');
  });

  it('getJobRuns uses default limit of 10', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockResolvedValue(mockOkResponse({ runs: [] }));

    await act(async () => {
      await result.current.getJobRuns('job-1');
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/internal/scheduler/jobs/job-1/runs?limit=10');
  });

  it('getJobRuns returns empty array on failure', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockResolvedValue(mockErrorResponse(500));

    let fetchedRuns: JobRun[] = [];
    await act(async () => {
      fetchedRuns = await result.current.getJobRuns('job-1');
    });

    expect(fetchedRuns).toEqual([]);
  });

  it('getJobRuns returns empty array on network error', async () => {
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [] }));

    const { result } = renderHook(() => useSchedulerJobs());
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockFetch.mockRejectedValue(new Error('Network error'));

    let fetchedRuns: JobRun[] = [];
    await act(async () => {
      fetchedRuns = await result.current.getJobRuns('job-1');
    });

    expect(fetchedRuns).toEqual([]);
  });

  it('smart refresh triggers when next_fire_time is near', async () => {
    // Job fires in 5 seconds (< 30s threshold)
    const nearJob = makeJob({
      next_fire_time: new Date(Date.now() + 5_000).toISOString(),
      status: 'active',
    });
    mockFetch.mockResolvedValue(mockOkResponse({ jobs: [nearJob] }));

    renderHook(() => useSchedulerJobs());

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    // Advance past the fire time + 2s grace
    await act(async () => {
      vi.advanceTimersByTime(8_000);
    });

    // Should have triggered a smart refresh
    await waitFor(() => {
      expect(mockFetch.mock.calls.length).toBeGreaterThan(1);
    });
  });
});
