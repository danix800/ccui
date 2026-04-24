import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import TaskHeader from '@/components/task/TaskHeader';

import type { Task } from '@/features/taskmaster/types';

vi.mock('@/utils/twUtils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

const mockTask: Task = {
  id: 42,
  title: 'Implement OAuth',
  description: 'OAuth 2.0 integration',
  status: 'pending',
  priority: 'high',
  dependencies: [],
};

describe('TaskHeader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const clipboardMock = { writeText: vi.fn().mockResolvedValue(undefined) };
    Object.defineProperty(navigator, 'clipboard', {
      value: clipboardMock,
      writable: true,
      configurable: true,
    });
  });

  it('renders task ID and title', () => {
    render(<TaskHeader task={mockTask} />);
    expect(screen.getByText('Task 42')).toBeInTheDocument();
    expect(screen.getByText('Implement OAuth')).toBeInTheDocument();
  });

  it('shows subtask parentId when provided', () => {
    render(<TaskHeader task={{ ...mockTask, parentId: 5 }} />);
    expect(screen.getByText('Subtask of Task 5')).toBeInTheDocument();
  });

  it('does not show parentId when not provided', () => {
    render(<TaskHeader task={mockTask} />);
    expect(screen.queryByText(/Subtask of Task/)).not.toBeInTheDocument();
  });

  it('copies task ID when Task ID button is clicked', () => {
    render(<TaskHeader task={mockTask} />);
    fireEvent.click(screen.getByTitle('Click to copy task ID'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('42');
  });

  it('shows edit button when not in edit mode', () => {
    render(<TaskHeader task={mockTask} />);
    expect(screen.getByTitle('Edit task')).toBeInTheDocument();
  });

  it('calls onEdit with task when edit button is clicked', () => {
    const onEdit = vi.fn();
    render(<TaskHeader task={mockTask} onEdit={onEdit} />);
    fireEvent.click(screen.getByTitle('Edit task'));
    expect(onEdit).toHaveBeenCalledWith(mockTask);
  });

  it('shows save and cancel buttons in edit mode', () => {
    render(
      <TaskHeader
        task={mockTask}
        editMode={true}
        editedTask={mockTask}
        isSaving={false}
        onSave={vi.fn()}
        onCancelEdit={vi.fn()}
        onEdit={vi.fn()}
      />
    );
    expect(screen.getByTitle('Save changes')).toBeInTheDocument();
    expect(screen.getByTitle('Cancel editing')).toBeInTheDocument();
  });

  it('shows title input in edit mode', () => {
    render(<TaskHeader task={mockTask} editMode={true} editedTask={mockTask} onEdit={vi.fn()} />);
    expect(screen.getByDisplayValue('Implement OAuth')).toBeInTheDocument();
  });

  it('calls onSave when save button is clicked', () => {
    const onSave = vi.fn();
    render(
      <TaskHeader
        task={mockTask}
        editMode={true}
        editedTask={mockTask}
        onSave={onSave}
        onCancelEdit={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTitle('Save changes'));
    expect(onSave).toHaveBeenCalled();
  });

  it('calls onCancelEdit when cancel button is clicked', () => {
    const onCancelEdit = vi.fn();
    render(
      <TaskHeader
        task={mockTask}
        editMode={true}
        editedTask={mockTask}
        onCancelEdit={onCancelEdit}
        onSave={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTitle('Cancel editing'));
    expect(onCancelEdit).toHaveBeenCalled();
  });

  it('disables save and cancel when isSaving is true', () => {
    render(
      <TaskHeader
        task={mockTask}
        editMode={true}
        editedTask={mockTask}
        isSaving={true}
        onSave={vi.fn()}
        onCancelEdit={vi.fn()}
      />
    );
    expect(screen.getByTitle('Saving...')).toBeDisabled();
    expect(screen.getByTitle('Cancel editing')).toBeDisabled();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<TaskHeader task={mockTask} onClose={onClose} />);
    fireEvent.click(screen.getByTitle('Close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders done status icon correctly', () => {
    render(<TaskHeader task={{ ...mockTask, status: 'done' }} />);
    expect(screen.getByText('Task 42')).toBeInTheDocument();
  });

  it('renders in-progress status correctly', () => {
    render(<TaskHeader task={{ ...mockTask, status: 'in-progress' }} />);
    expect(screen.getByText('Task 42')).toBeInTheDocument();
  });
});
