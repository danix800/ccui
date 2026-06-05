/**
 * Regression: SchedulerJobRow must render
 *   1. an Info icon next to the job name (the hover-prompt affordance)
 *   2. a clickable session link for execution_mode === 'target_session' jobs
 *      that calls onNavigateToSession with the target session id when clicked
 *   3. NO session link for new_session or sticky_session modes
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SchedulerJobRow } from '@/components/FloatingScheduler';

import type { JobRun, SchedulerJob } from '@/hooks/useSchedulerJobs';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, fb: string) => fb }),
}));

const t = (_k: string, fb: string) => fb;

function makeJob(overrides: Partial<SchedulerJob> = {}): SchedulerJob {
  return {
    id: 'job-1',
    name: 'check-feat-barn-merged',
    project_path: '/Users/x/proj',
    prompt: 'check whether feat/barn is merged into main',
    schedule_type: 'cron',
    cron_expr: '*/10 * * * *',
    cron_human: 'every 10 minutes',
    next_fire_time: new Date(Date.now() + 60_000).toISOString(),
    execution_mode: 'new_session',
    target_session_id: null,
    model: 'claude-sonnet-4-6',
    permission_mode: 'bypass_all',
    status: 'active',
    paused_reason: null,
    last_resumed_at: new Date().toISOString(),
    last_run_status: null,
    last_run_at: null,
    last_run_error: null,
    skip_if_running: false,
    expires_at: null,
    max_runs: null,
    run_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

const noopGetJobRuns = async (_: string, _l?: number): Promise<JobRun[]> => [];

describe('SchedulerJobRow', () => {
  it('renders an Info icon next to the job name (prompt hover affordance)', () => {
    render(
      <SchedulerJobRow
        job={makeJob()}
        onPause={() => {}}
        onResume={() => {}}
        onTrigger={() => {}}
        onDelete={() => {}}
        getJobRuns={noopGetJobRuns}
        t={t}
      />
    );
    // The Info icon has data-testid we add in Task 7 — for now we look for the
    // accessible name "View prompt" on a button.
    expect(screen.getByLabelText('View prompt')).toBeInTheDocument();
  });

  it('renders clickable session link for target_session mode and fires onNavigateToSession', () => {
    const onNavigateToSession = vi.fn();
    render(
      <SchedulerJobRow
        job={makeJob({
          execution_mode: 'target_session',
          target_session_id: 'abcd1234-ef56-7890-abcd-1234ef567890',
          target_session_summary: 'Fix login bug',
        })}
        onPause={() => {}}
        onResume={() => {}}
        onTrigger={() => {}}
        onDelete={() => {}}
        getJobRuns={noopGetJobRuns}
        onNavigateToSession={onNavigateToSession}
        t={t}
      />
    );
    const link = screen.getByRole('button', { name: /Fix login bug/i });
    expect(link).toBeInTheDocument();
    fireEvent.click(link);
    expect(onNavigateToSession).toHaveBeenCalledWith('abcd1234-ef56-7890-abcd-1234ef567890');
  });

  it('falls back to truncated session id when summary is missing', () => {
    render(
      <SchedulerJobRow
        job={makeJob({
          execution_mode: 'target_session',
          target_session_id: 'abcd1234-ef56-7890-abcd-1234ef567890',
          target_session_summary: undefined,
        })}
        onPause={() => {}}
        onResume={() => {}}
        onTrigger={() => {}}
        onDelete={() => {}}
        getJobRuns={noopGetJobRuns}
        onNavigateToSession={vi.fn()}
        t={t}
      />
    );
    expect(screen.getByRole('button', { name: /abcd1234-e…/i })).toBeInTheDocument();
  });

  it('does NOT render a session link for new_session mode', () => {
    render(
      <SchedulerJobRow
        job={makeJob({ execution_mode: 'new_session', target_session_id: null })}
        onPause={() => {}}
        onResume={() => {}}
        onTrigger={() => {}}
        onDelete={() => {}}
        getJobRuns={noopGetJobRuns}
        onNavigateToSession={vi.fn()}
        t={t}
      />
    );
    // The mode label is rendered plain ("new session"), not as a button.
    expect(screen.queryByRole('button', { name: /session/i })).not.toBeInTheDocument();
  });

  it('does NOT render a session link for sticky_session mode (intentional)', () => {
    render(
      <SchedulerJobRow
        job={makeJob({
          execution_mode: 'sticky_session',
          target_session_id: 'someid-1234-5678-90ab-cdef00000000',
          target_session_summary: 'should be ignored',
        })}
        onPause={() => {}}
        onResume={() => {}}
        onTrigger={() => {}}
        onDelete={() => {}}
        getJobRuns={noopGetJobRuns}
        onNavigateToSession={vi.fn()}
        t={t}
      />
    );
    expect(screen.queryByRole('button', { name: /should be ignored/i })).not.toBeInTheDocument();
  });

  it('renders prompt as markdown in a portalled hover card on icon hover', async () => {
    render(
      <SchedulerJobRow
        job={makeJob({
          prompt: '## Heading\n\nRun `git status` then check `npm run check`.',
        })}
        onPause={() => {}}
        onResume={() => {}}
        onTrigger={() => {}}
        onDelete={() => {}}
        getJobRuns={noopGetJobRuns}
        t={t}
      />
    );

    // Card is not in the DOM until the user hovers the trigger.
    expect(screen.queryByRole('heading', { name: 'Heading' })).not.toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByLabelText('View prompt'));

    // After hover the card mounts (portalled to document.body, still visible to RTL).
    expect(await screen.findByRole('heading', { name: 'Heading' })).toBeInTheDocument();
    // Inline code should render as <code>, proving markdown ran (not plain text).
    expect(screen.getByText('git status').tagName).toBe('CODE');
    expect(screen.getByText('npm run check').tagName).toBe('CODE');
  });
});
