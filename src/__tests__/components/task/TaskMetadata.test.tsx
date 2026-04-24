import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import TaskMetadata from '@/components/task/TaskMetadata';

import type { Task } from '@/features/taskmaster/types';

vi.mock('@/utils/twUtils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

const mockTask: Task = {
  id: 5,
  title: 'Test task',
  description: 'A task',
  status: 'pending',
  priority: 'medium',
  dependencies: [2, 3],
};

describe('TaskMetadata', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders status label', () => {
    render(<TaskMetadata task={mockTask} />);
    expect(screen.getByText('Status')).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('renders priority label', () => {
    render(<TaskMetadata task={mockTask} />);
    expect(screen.getByText('Priority')).toBeInTheDocument();
    expect(screen.getByText(/medium/i)).toBeInTheDocument();
  });

  it('renders dependencies', () => {
    render(<TaskMetadata task={mockTask} />);
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows "No dependencies" when dependencies array is empty', () => {
    render(<TaskMetadata task={{ ...mockTask, dependencies: [] }} />);
    expect(screen.getByText('No dependencies')).toBeInTheDocument();
  });

  it('calls onTaskClick when dependency button is clicked', () => {
    const onTaskClick = vi.fn();
    render(<TaskMetadata task={mockTask} onTaskClick={onTaskClick} />);
    fireEvent.click(screen.getByText('2'));
    expect(onTaskClick).toHaveBeenCalledWith({ id: 2 });
  });

  it('disables dependency buttons when onTaskClick is not provided', () => {
    render(<TaskMetadata task={mockTask} />);
    const depButtons = screen.getAllByTitle(/Task/);
    depButtons.forEach((btn) => {
      expect(btn).toBeDisabled();
    });
  });

  it('renders done status with correct label', () => {
    render(<TaskMetadata task={{ ...mockTask, status: 'done' }} />);
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('renders in-progress status with correct label', () => {
    render(<TaskMetadata task={{ ...mockTask, status: 'in-progress' }} />);
    expect(screen.getByText('In Progress')).toBeInTheDocument();
  });

  it('renders review status with correct label', () => {
    render(<TaskMetadata task={{ ...mockTask, status: 'review' }} />);
    expect(screen.getByText('Review')).toBeInTheDocument();
  });

  it('renders deferred status with correct label', () => {
    render(<TaskMetadata task={{ ...mockTask, status: 'deferred' }} />);
    expect(screen.getByText('Deferred')).toBeInTheDocument();
  });

  it('renders cancelled status with correct label', () => {
    render(<TaskMetadata task={{ ...mockTask, status: 'cancelled' }} />);
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
  });

  it('renders high priority', () => {
    render(<TaskMetadata task={{ ...mockTask, priority: 'high' }} />);
    expect(screen.getByText(/high/i)).toBeInTheDocument();
  });

  it('renders low priority', () => {
    render(<TaskMetadata task={{ ...mockTask, priority: 'low' }} />);
    expect(screen.getByText(/low/i)).toBeInTheDocument();
  });

  it('renders "Not set" when priority is null', () => {
    render(<TaskMetadata task={{ ...mockTask, priority: null } as unknown as Task} />);
    expect(screen.getByText('Not set')).toBeInTheDocument();
  });
});
