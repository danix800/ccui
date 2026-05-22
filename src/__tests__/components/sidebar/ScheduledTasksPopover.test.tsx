import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ScheduledTasksPopover from '@/components/sidebar/components/ScheduledTasksPopover';

import type { ScheduledTask } from '@/hooks/useScheduledTasks';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id: 'task-1',
    cron: '*/5 * * * *',
    cronHuman: 'Every 5 min',
    prompt: 'check the deploy status',
    promptPreview: 'check the deploy status',
    recurring: true,
    durable: false,
    createdAt: null,
    lastFiredAt: null,
    sessionId: 'sess-1',
    sessionActive: true,
    nextFireTime: new Date(Date.now() + 300_000).toISOString(), // 5 minutes from now
    ...overrides,
  };
}

const mockT = (key: string, opts?: Record<string, unknown>) => {
  if (opts?.count !== undefined) return `${key}:${opts.count}`;
  return key;
};

const defaultProps = {
  loading: false,
  onRefresh: vi.fn().mockResolvedValue(undefined),
  t: mockT as never,
};

// ---------------------------------------------------------------------------
beforeEach(() => {
  vi.clearAllMocks();
});

// ===========================================================================
// ScheduledTasksPopover
// ===========================================================================

describe('ScheduledTasksPopover', () => {
  it('renders nothing when tasks array is empty', () => {
    const { container } = render(<ScheduledTasksPopover tasks={[]} {...defaultProps} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the trigger button when tasks exist', () => {
    const task = makeTask();
    render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    // Should render the trigger div with a title attribute
    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    expect(trigger).toBeInTheDocument();
  });

  it('shows active indicator dot when there are active sessions', () => {
    const task = makeTask({ sessionActive: true });
    const { container } = render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const dot = container.querySelector('.bg-green-500.rounded-full');
    expect(dot).toBeInTheDocument();
  });

  it('does not show active indicator dot when no sessions are active', () => {
    const task = makeTask({ sessionActive: false });
    const { container } = render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const dot = container.querySelector('.bg-green-500.rounded-full');
    expect(dot).not.toBeInTheDocument();
  });

  it('opens popover on mouse enter and shows task details', () => {
    const task = makeTask({ cronHuman: 'Every 5 min', promptPreview: 'check status' });
    render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.mouseEnter(trigger);

    // Popover should now be visible with task info
    expect(screen.getByText('scheduledTasks.title')).toBeInTheDocument();
    expect(screen.getByText('Every 5 min')).toBeInTheDocument();
    expect(screen.getByText('check status')).toBeInTheDocument();
  });

  it('shows correct status tags for active recurring durable task', () => {
    const task = makeTask({ sessionActive: true, recurring: true, durable: true });
    render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.mouseEnter(trigger);

    expect(screen.getByText('scheduledTasks.status.active')).toBeInTheDocument();
    expect(screen.getByText('scheduledTasks.tags.recurring')).toBeInTheDocument();
    expect(screen.getByText('scheduledTasks.tags.durable')).toBeInTheDocument();
  });

  it('shows suspended, one-shot, session-only tags for inactive non-recurring task', () => {
    const task = makeTask({
      sessionActive: false,
      recurring: false,
      durable: false,
    });
    render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.mouseEnter(trigger);

    expect(screen.getByText('scheduledTasks.status.suspended')).toBeInTheDocument();
    expect(screen.getByText('scheduledTasks.tags.oneShot')).toBeInTheDocument();
    expect(screen.getByText('scheduledTasks.tags.sessionOnly')).toBeInTheDocument();
  });

  it('renders multiple tasks in the popover', () => {
    const tasks = [
      makeTask({ id: 'a', cronHuman: 'Every 5 min', promptPreview: 'task A' }),
      makeTask({ id: 'b', cronHuman: 'Daily at 9:00', promptPreview: 'task B' }),
    ];
    render(<ScheduledTasksPopover tasks={tasks} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:2');
    fireEvent.mouseEnter(trigger);

    expect(screen.getByText('task A')).toBeInTheDocument();
    expect(screen.getByText('task B')).toBeInTheDocument();
  });

  it('stops click event propagation on trigger', () => {
    const task = makeTask();
    const outerClick = vi.fn();

    render(
      <div onClick={outerClick}>
        <ScheduledTasksPopover tasks={[task]} {...defaultProps} />
      </div>
    );

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.click(trigger);

    expect(outerClick).not.toHaveBeenCalled();
  });

  it('stops click event propagation on popover content', () => {
    const task = makeTask();
    const outerClick = vi.fn();

    render(
      <div onClick={outerClick}>
        <ScheduledTasksPopover tasks={[task]} {...defaultProps} />
      </div>
    );

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.mouseEnter(trigger);

    // Click on the task row inside the popover
    const promptText = screen.getByText(task.promptPreview);
    fireEvent.click(promptText.closest('div[class*="px-3"]')!);

    expect(outerClick).not.toHaveBeenCalled();
  });

  it('shows countdown for tasks with nextFireTime', () => {
    // nextFireTime is 5 minutes from now
    const task = makeTask({
      nextFireTime: new Date(Date.now() + 300_000).toISOString(),
    });
    render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.mouseEnter(trigger);

    // Should show a countdown like "5m 0s" or "4m 59s"
    const countdown = screen.getByText(/\d+m \d+s/);
    expect(countdown).toBeInTheDocument();
  });

  it('shows dash for tasks without nextFireTime', () => {
    const task = makeTask({ nextFireTime: null });
    render(<ScheduledTasksPopover tasks={[task]} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:1');
    fireEvent.mouseEnter(trigger);

    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows task count in header', () => {
    const tasks = [makeTask({ id: 'a' }), makeTask({ id: 'b' }), makeTask({ id: 'c' })];
    render(<ScheduledTasksPopover tasks={tasks} {...defaultProps} />);

    const trigger = screen.getByTitle('scheduledTasks.tooltip:3');
    fireEvent.mouseEnter(trigger);

    expect(screen.getByText('(3)')).toBeInTheDocument();
  });
});
