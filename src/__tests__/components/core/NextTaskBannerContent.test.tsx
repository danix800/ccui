import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { NextTaskBannerContent } from '@/components/NextTaskBannerContent';

import type { TaskMasterTask } from '@/features/taskmaster/services/taskMasterTaskService';

const baseTask: TaskMasterTask = {
  id: '5',
  title: 'Write unit tests',
  status: 'pending',
  priority: 'medium',
  dependencies: [],
};

describe('NextTaskBannerContent', () => {
  const setShowTaskDetail = vi.fn();

  it('renders the task title', () => {
    render(<NextTaskBannerContent nextTask={baseTask} setShowTaskDetail={setShowTaskDetail} />);
    expect(screen.getByText('Write unit tests')).toBeInTheDocument();
  });

  it('renders the task id', () => {
    render(<NextTaskBannerContent nextTask={baseTask} setShowTaskDetail={setShowTaskDetail} />);
    expect(screen.getByText(/Task 5/)).toBeInTheDocument();
  });

  it('renders "Start Task" button', () => {
    render(<NextTaskBannerContent nextTask={baseTask} setShowTaskDetail={setShowTaskDetail} />);
    expect(screen.getByText('Start Task')).toBeInTheDocument();
  });

  it('calls onStartTask when Start Task is clicked', () => {
    const onStartTask = vi.fn();
    render(
      <NextTaskBannerContent
        nextTask={baseTask}
        setShowTaskDetail={setShowTaskDetail}
        onStartTask={onStartTask}
      />
    );
    fireEvent.click(screen.getByText('Start Task'));
    expect(onStartTask).toHaveBeenCalledOnce();
  });

  it('calls setShowTaskDetail(true) when view button is clicked', () => {
    const setDetail = vi.fn();
    render(<NextTaskBannerContent nextTask={baseTask} setShowTaskDetail={setDetail} />);
    fireEvent.click(screen.getByTitle('View task details'));
    expect(setDetail).toHaveBeenCalledWith(true);
  });

  it('shows "View all tasks" button when onShowAllTasks is provided', () => {
    const onShowAll = vi.fn();
    render(
      <NextTaskBannerContent
        nextTask={baseTask}
        setShowTaskDetail={setShowTaskDetail}
        onShowAllTasks={onShowAll}
      />
    );
    const btn = screen.getByTitle('View all tasks');
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onShowAll).toHaveBeenCalledOnce();
  });

  it('does not show view-all button when onShowAllTasks is absent', () => {
    render(<NextTaskBannerContent nextTask={baseTask} setShowTaskDetail={setShowTaskDetail} />);
    expect(screen.queryByTitle('View all tasks')).not.toBeInTheDocument();
  });

  it('shows high-priority icon for high-priority tasks', () => {
    const highTask = { ...baseTask, priority: 'high' as const };
    const { container } = render(
      <NextTaskBannerContent nextTask={highTask} setShowTaskDetail={setShowTaskDetail} />
    );
    expect(container.querySelector('[title="High Priority"]')).toBeInTheDocument();
  });

  it('shows low-priority icon for low-priority tasks', () => {
    const lowTask = { ...baseTask, priority: 'low' as const };
    const { container } = render(
      <NextTaskBannerContent nextTask={lowTask} setShowTaskDetail={setShowTaskDetail} />
    );
    expect(container.querySelector('[title="Low Priority"]')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    const { container } = render(
      <NextTaskBannerContent
        nextTask={baseTask}
        setShowTaskDetail={setShowTaskDetail}
        className="my-custom"
      />
    );
    expect(container.firstChild).toHaveClass('my-custom');
  });
});
