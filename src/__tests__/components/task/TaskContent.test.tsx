import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import TaskContent from '@/components/task/TaskContent';

import type { Task } from '@/features/taskmaster/types';

const mockTask: Task = {
  id: 1,
  title: 'Build auth system',
  description: 'Implement JWT-based authentication',
  details: 'Use bcrypt for password hashing and JWT for session management.',
  testStrategy: 'Test with valid and invalid credentials.',
  status: 'pending',
  priority: 'high',
  dependencies: [],
};

describe('TaskContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders task description', () => {
    render(<TaskContent task={mockTask} />);
    expect(screen.getByText('Implement JWT-based authentication')).toBeInTheDocument();
  });

  it('shows "No description provided" when description is empty', () => {
    render(<TaskContent task={{ ...mockTask, description: '' }} />);
    expect(screen.getByText('No description provided')).toBeInTheDocument();
  });

  it('shows "No description provided" when description is undefined', () => {
    render(<TaskContent task={{ ...mockTask, description: undefined as unknown as string }} />);
    expect(screen.getByText('No description provided')).toBeInTheDocument();
  });

  it('renders Implementation Details section when details exist', () => {
    render(<TaskContent task={mockTask} />);
    expect(screen.getByText('Implementation Details')).toBeInTheDocument();
  });

  it('renders Test Strategy section when testStrategy exists', () => {
    render(<TaskContent task={mockTask} />);
    expect(screen.getByText('Test Strategy')).toBeInTheDocument();
  });

  it('does not render Implementation Details section when details is missing', () => {
    render(<TaskContent task={{ ...mockTask, details: undefined }} />);
    expect(screen.queryByText('Implementation Details')).not.toBeInTheDocument();
  });

  it('does not render Test Strategy section when testStrategy is missing', () => {
    render(<TaskContent task={{ ...mockTask, testStrategy: undefined }} />);
    expect(screen.queryByText('Test Strategy')).not.toBeInTheDocument();
  });

  it('toggles Implementation Details content on click', () => {
    render(<TaskContent task={mockTask} />);
    expect(
      screen.queryByText('Use bcrypt for password hashing and JWT for session management.')
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Implementation Details'));
    expect(
      screen.getByText('Use bcrypt for password hashing and JWT for session management.')
    ).toBeInTheDocument();
  });

  it('toggles Test Strategy content on click', () => {
    render(<TaskContent task={mockTask} />);
    expect(screen.queryByText('Test with valid and invalid credentials.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Test Strategy'));
    expect(screen.getByText('Test with valid and invalid credentials.')).toBeInTheDocument();
  });

  it('shows textarea in edit mode for description', () => {
    const editedTask = { ...mockTask, description: 'New description' };
    render(
      <TaskContent task={mockTask} editMode={true} editedTask={editedTask} onEdit={vi.fn()} />
    );
    const textareas = screen.getAllByRole('textbox');
    expect(textareas[0]).toHaveValue('New description');
  });

  it('calls onEdit when description changes in edit mode', () => {
    const onEdit = vi.fn();
    render(<TaskContent task={mockTask} editMode={true} editedTask={mockTask} onEdit={onEdit} />);
    const textarea = screen.getAllByRole('textbox')[0];
    fireEvent.change(textarea, { target: { value: 'Updated description' } });
    expect(onEdit).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Updated description' })
    );
  });
});
