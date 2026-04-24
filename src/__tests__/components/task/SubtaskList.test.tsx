import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import SubtaskList from '@/components/task/SubtaskList';

import type { Task } from '@/features/taskmaster/types';

vi.mock('@/utils/twUtils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

const mockSubtasks: Task[] = [
  {
    id: '1.1',
    title: 'Implement login form',
    description: 'Create the UI',
    status: 'done',
    priority: 'high',
    dependencies: [],
  },
  {
    id: '1.2',
    title: 'Write tests',
    description: undefined,
    status: 'in-progress',
    priority: 'medium',
    dependencies: [],
  },
  {
    id: '1.3',
    title: 'Code review',
    status: 'review',
    priority: 'low',
    dependencies: [],
  },
  {
    id: '1.4',
    title: 'Deferred task',
    status: 'deferred',
    priority: 'low',
    dependencies: [],
  },
  {
    id: '1.5',
    title: 'Cancelled task',
    status: 'cancelled',
    priority: 'low',
    dependencies: [],
  },
  {
    id: '1.6',
    title: 'Pending task',
    status: 'pending',
    priority: 'medium',
    dependencies: [],
  },
];

describe('SubtaskList', () => {
  it('renders nothing when subtasks is empty', () => {
    const { container } = render(<SubtaskList subtasks={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when subtasks is undefined', () => {
    const { container } = render(<SubtaskList />);
    expect(container.firstChild).toBeNull();
  });

  it('renders subtask count in label', () => {
    render(<SubtaskList subtasks={mockSubtasks} />);
    expect(screen.getByText(`Subtasks (${mockSubtasks.length})`)).toBeInTheDocument();
  });

  it('renders all subtask titles', () => {
    render(<SubtaskList subtasks={mockSubtasks} />);
    expect(screen.getByText('Implement login form')).toBeInTheDocument();
    expect(screen.getByText('Write tests')).toBeInTheDocument();
    expect(screen.getByText('Code review')).toBeInTheDocument();
  });

  it('renders subtask descriptions', () => {
    render(<SubtaskList subtasks={mockSubtasks} />);
    expect(screen.getByText('Create the UI')).toBeInTheDocument();
  });

  it('renders subtask IDs', () => {
    render(<SubtaskList subtasks={mockSubtasks} />);
    expect(screen.getByText('1.1')).toBeInTheDocument();
    expect(screen.getByText('1.2')).toBeInTheDocument();
  });

  it('renders subtask with done status', () => {
    render(<SubtaskList subtasks={[mockSubtasks[0]]} />);
    expect(screen.getByText('Implement login form')).toBeInTheDocument();
  });

  it('renders subtask with in-progress status', () => {
    render(<SubtaskList subtasks={[mockSubtasks[1]]} />);
    expect(screen.getByText('Write tests')).toBeInTheDocument();
  });

  it('renders subtask with review status', () => {
    render(<SubtaskList subtasks={[mockSubtasks[2]]} />);
    expect(screen.getByText('Code review')).toBeInTheDocument();
  });

  it('renders subtask with cancelled status', () => {
    render(<SubtaskList subtasks={[mockSubtasks[4]]} />);
    expect(screen.getByText('Cancelled task')).toBeInTheDocument();
  });

  it('renders subtask with pending (default) status', () => {
    render(<SubtaskList subtasks={[mockSubtasks[5]]} />);
    expect(screen.getByText('Pending task')).toBeInTheDocument();
  });

  it('does not render description when null', () => {
    render(<SubtaskList subtasks={[mockSubtasks[1]]} />);
    expect(screen.queryByText('null')).not.toBeInTheDocument();
  });
});
