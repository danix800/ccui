import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import type { SchedulerJob, JobRun } from '@/hooks/useSchedulerJobs';

// ── Mocks ───────────────────────────────────────────────────

const mockUseSchedulerJobs = vi.fn();
vi.mock('@/hooks/useSchedulerJobs', () => ({
  useSchedulerJobs: () => mockUseSchedulerJobs(),
}));

vi.mock('@/hooks/useDraggable', () => ({
  useDraggable: () => ({
    isDragging: false,
    position: { x: 100, y: 100 },
    setPosition: vi.fn(),
    handlePointerDown: vi.fn(),
    adjustPositionForViewport: vi.fn(),
  }),
  useResizable: () => ({
    isResizing: false,
    size: { width: 440, height: 520 },
    setSize: vi.fn(),
    handleResizePointerDown: vi.fn(),
    handleResizeMove: vi.fn(),
  }),
}));

vi.mock('@/utils/windowZIndex', () => ({
  bringToFront: () => 1000,
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback: string) => fallback,
  }),
}));

// Lazy-import after mocks
const { default: FloatingScheduler } = await import('@/components/FloatingScheduler');

// ── Factories ───────────────────────────────────────────────

function makeJob(overrides: Partial<SchedulerJob> = {}): SchedulerJob {
  return {
    id: 'job-1',
    name: 'Daily backup',
    project_path: '/home/user/project-alpha',
    prompt: 'run backup',
    schedule_type: 'cron',
    cron_expr: '0 3 * * *',
    cron_human: 'Every day at 3am',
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
    run_count: 5,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeRun(overrides: Partial<JobRun> = {}): JobRun {
  return {
    id: 'run-1',
    job_id: 'job-1',
    fired_at: '2026-05-28T12:00:00Z',
    status: 'completed',
    session_id: 'session-abc',
    error: null,
    completed_at: '2026-05-28T12:05:00Z',
    created_at: '2026-05-28T12:00:00Z',
    ...overrides,
  };
}

function setupHookReturn(overrides: Partial<ReturnType<typeof mockUseSchedulerJobs>> = {}) {
  const defaults = {
    jobs: [] as SchedulerJob[],
    loading: false,
    refresh: vi.fn(),
    pauseJob: vi.fn(),
    resumeJob: vi.fn(),
    triggerJob: vi.fn(),
    deleteJob: vi.fn(),
    getJobRuns: vi.fn().mockResolvedValue([]),
  };
  const merged = { ...defaults, ...overrides };
  mockUseSchedulerJobs.mockReturnValue(merged);
  return merged;
}

// ── Tests ───────────────────────────────────────────────────

describe('FloatingScheduler', () => {
  beforeEach(() => {
    mockUseSchedulerJobs.mockReset();
    localStorage.clear();
  });

  it('returns null when visible is false', () => {
    setupHookReturn();
    const { container } = render(<FloatingScheduler visible={false} onClose={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders title and empty state when no jobs', () => {
    setupHookReturn();
    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    expect(screen.getByText('Scheduled Jobs')).toBeInTheDocument();
    expect(screen.getByText('No scheduled jobs')).toBeInTheDocument();
  });

  it('renders job list with job details', () => {
    const jobs = [
      makeJob({ id: 'job-1', name: 'Daily backup', status: 'active' }),
      makeJob({
        id: 'job-2',
        name: 'Weekly sync',
        status: 'paused',
        project_path: '/home/user/project-beta',
      }),
    ];
    setupHookReturn({ jobs });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    expect(screen.getByText('Daily backup')).toBeInTheDocument();
    expect(screen.getByText('Weekly sync')).toBeInTheDocument();
    // project-alpha appears in both the row and filter dropdown
    expect(screen.getAllByText('project-alpha').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('project-beta').length).toBeGreaterThanOrEqual(1);
  });

  it('shows active count badge', () => {
    const jobs = [
      makeJob({ id: 'j1', status: 'active' }),
      makeJob({ id: 'j2', status: 'active' }),
      makeJob({ id: 'j3', status: 'paused' }),
    ];
    setupHookReturn({ jobs });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText('2 active')).toBeInTheDocument();
  });

  it('shows loading indicator', () => {
    setupHookReturn({ loading: true });
    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText('loading…')).toBeInTheDocument();
  });

  // ── Filters ─────────────────────────────────────────────

  it('filters by status', () => {
    const jobs = [
      makeJob({ id: 'j1', name: 'Active job', status: 'active' }),
      makeJob({ id: 'j2', name: 'Paused job', status: 'paused' }),
    ];
    setupHookReturn({ jobs });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    // Both visible initially
    expect(screen.getByText('Active job')).toBeInTheDocument();
    expect(screen.getByText('Paused job')).toBeInTheDocument();

    // Filter to paused only
    const statusSelect = screen.getAllByRole('combobox')[0];
    fireEvent.change(statusSelect, { target: { value: 'paused' } });

    expect(screen.queryByText('Active job')).not.toBeInTheDocument();
    expect(screen.getByText('Paused job')).toBeInTheDocument();
  });

  it('filters by project', () => {
    const jobs = [
      makeJob({ id: 'j1', name: 'Alpha task', project_path: '/projects/alpha' }),
      makeJob({ id: 'j2', name: 'Beta task', project_path: '/projects/beta' }),
    ];
    setupHookReturn({ jobs });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    // Both visible initially
    expect(screen.getByText('Alpha task')).toBeInTheDocument();
    expect(screen.getByText('Beta task')).toBeInTheDocument();

    // Filter by project
    const projectSelect = screen.getAllByRole('combobox')[1];
    fireEvent.change(projectSelect, { target: { value: '/projects/alpha' } });

    expect(screen.getByText('Alpha task')).toBeInTheDocument();
    expect(screen.queryByText('Beta task')).not.toBeInTheDocument();
  });

  it('uses initialProjectFilter', () => {
    const jobs = [
      makeJob({ id: 'j1', name: 'Alpha task', project_path: '/projects/alpha' }),
      makeJob({ id: 'j2', name: 'Beta task', project_path: '/projects/beta' }),
    ];
    setupHookReturn({ jobs });

    render(
      <FloatingScheduler visible={true} onClose={vi.fn()} initialProjectFilter="/projects/alpha" />
    );

    expect(screen.getByText('Alpha task')).toBeInTheDocument();
    expect(screen.queryByText('Beta task')).not.toBeInTheDocument();
  });

  // ── Action buttons ──────────────────────────────────────

  it('calls pauseJob when pause button is clicked', () => {
    const hooks = setupHookReturn({
      jobs: [makeJob({ id: 'job-1', status: 'active' })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Pause'));
    expect(hooks.pauseJob).toHaveBeenCalledWith('job-1');
  });

  it('calls resumeJob when resume button is clicked', () => {
    const hooks = setupHookReturn({
      jobs: [makeJob({ id: 'job-1', status: 'paused' })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Resume'));
    expect(hooks.resumeJob).toHaveBeenCalledWith('job-1');
  });

  it('calls triggerJob when trigger button is clicked', () => {
    const hooks = setupHookReturn({
      jobs: [makeJob({ id: 'job-1', status: 'active' })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Trigger'));
    expect(hooks.triggerJob).toHaveBeenCalledWith('job-1');
  });

  it('calls deleteJob after confirm dialog', () => {
    const hooks = setupHookReturn({
      jobs: [makeJob({ id: 'job-1', status: 'active' })],
    });
    const confirmMock = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmMock);

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Delete'));
    expect(confirmMock).toHaveBeenCalled();
    expect(hooks.deleteJob).toHaveBeenCalledWith('job-1');

    vi.unstubAllGlobals();
  });

  it('does not call deleteJob when confirm is cancelled', () => {
    const hooks = setupHookReturn({
      jobs: [makeJob({ id: 'job-1', status: 'active' })],
    });
    const confirmMock = vi.fn(() => false);
    vi.stubGlobal('confirm', confirmMock);

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Delete'));
    expect(hooks.deleteJob).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  // ── Close / Minimize / Maximize ─────────────────────────

  it('calls onClose when close button is clicked', () => {
    setupHookReturn();
    const onClose = vi.fn();
    render(<FloatingScheduler visible={true} onClose={onClose} />);

    // Click the X button in the title bar (right side)
    const closeButtons = screen.getAllByTitle('Close');
    fireEvent.click(closeButtons[0]);
    expect(onClose).toHaveBeenCalled();
  });

  it('toggles minimized state', () => {
    setupHookReturn({ jobs: [makeJob()] });
    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    // Initially content is visible
    expect(screen.queryByText('minimized')).not.toBeInTheDocument();

    // Click minimize
    const minimizeButtons = screen.getAllByTitle('Minimize');
    fireEvent.click(minimizeButtons[0]);

    // Now should show minimized text
    expect(screen.getByText(/minimized/)).toBeInTheDocument();
  });

  // ── Expand history ──────────────────────────────────────

  it('expands job run history on click', async () => {
    const runs: JobRun[] = [makeRun({ id: 'run-1', status: 'completed', session_id: 'sess-1' })];
    const hooks = setupHookReturn({
      jobs: [makeJob({ id: 'job-1' })],
      getJobRuns: vi.fn().mockResolvedValue(runs),
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    // Click History button
    fireEvent.click(screen.getByText('History'));

    // Should call getJobRuns
    expect(hooks.getJobRuns).toHaveBeenCalledWith('job-1', 10);

    // Wait for run info to appear
    await waitFor(() => {
      expect(screen.getByText(/sess-1/)).toBeInTheDocument();
    });
  });

  it('shows empty history message when no runs', async () => {
    setupHookReturn({
      jobs: [makeJob({ id: 'job-1' })],
      getJobRuns: vi.fn().mockResolvedValue([]),
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('History'));

    await waitFor(() => {
      expect(screen.getByText('No runs yet')).toBeInTheDocument();
    });
  });

  // ── Schedule type display ───────────────────────────────

  it('shows cron schedule info', () => {
    setupHookReturn({
      jobs: [makeJob({ schedule_type: 'cron', cron_human: 'Every 5 minutes' })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText(/cron.*Every 5 minutes/)).toBeInTheDocument();
  });

  it('shows one-shot schedule info', () => {
    const fireTime = new Date(Date.now() + 60_000).toISOString();
    setupHookReturn({
      jobs: [
        makeJob({
          schedule_type: 'one_shot',
          cron_expr: null,
          cron_human: null,
          next_fire_time: fireTime,
        }),
      ],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText(/one-shot/)).toBeInTheDocument();
  });

  // ── Execution mode labels ───────────────────────────────

  it('shows execution mode labels', () => {
    setupHookReturn({
      jobs: [makeJob({ execution_mode: 'sticky_session' })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText('sticky')).toBeInTheDocument();
  });

  it('shows run count with max_runs', () => {
    setupHookReturn({
      jobs: [makeJob({ run_count: 3, max_runs: 10 })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText('3/10')).toBeInTheDocument();
  });

  it('shows run count without max_runs', () => {
    setupHookReturn({
      jobs: [makeJob({ run_count: 7, max_runs: null })],
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    expect(screen.getByText('7 runs')).toBeInTheDocument();
  });

  // ── Job run history status icons ────────────────────────

  it('renders failed run with error', async () => {
    const runs: JobRun[] = [
      makeRun({ status: 'failed', error: 'Timeout exceeded', session_id: null }),
    ];
    setupHookReturn({
      jobs: [makeJob({ id: 'job-1' })],
      getJobRuns: vi.fn().mockResolvedValue(runs),
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('History'));

    await waitFor(() => {
      expect(screen.getByText('Timeout exceeded')).toBeInTheDocument();
    });
  });

  it('navigates to session on click', async () => {
    const runs: JobRun[] = [makeRun({ session_id: 'app-session-12345678' })];
    const onNavigate = vi.fn();
    setupHookReturn({
      jobs: [makeJob({ id: 'job-1' })],
      getJobRuns: vi.fn().mockResolvedValue(runs),
    });

    render(<FloatingScheduler visible={true} onClose={vi.fn()} onNavigateToSession={onNavigate} />);

    fireEvent.click(screen.getByText('History'));

    await waitFor(() => {
      const sessionBtn = screen.getByText(/app-session/);
      fireEvent.click(sessionBtn);
      expect(onNavigate).toHaveBeenCalledWith('app-session-12345678');
    });
  });
});
