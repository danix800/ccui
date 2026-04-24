import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import TodoList from '@/components/TodoList';

import type { TodoItem } from '@/components/TodoList';

// Mock Badge component
vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
}));

const baseTodo: TodoItem = { content: 'Write tests', status: 'pending' };

describe('TodoList', () => {
  it('renders null for non-array todos', () => {
    // @ts-expect-error intentional bad input
    const { container } = render(<TodoList todos={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders null for undefined todos', () => {
    // @ts-expect-error intentional bad input
    const { container } = render(<TodoList todos={undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders an empty list without crashing', () => {
    const { container } = render(<TodoList todos={[]} />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('renders todo content text', () => {
    render(<TodoList todos={[baseTodo]} />);
    expect(screen.getByText('Write tests')).toBeInTheDocument();
  });

  it('shows the count header when isResult=true', () => {
    render(<TodoList todos={[baseTodo]} isResult />);
    expect(screen.getByText(/Todo List.*1 item/)).toBeInTheDocument();
  });

  it('shows plural "items" when more than one todo', () => {
    render(<TodoList todos={[baseTodo, baseTodo]} isResult />);
    expect(screen.getByText(/2 items/)).toBeInTheDocument();
  });

  it('does not show the count header when isResult=false (default)', () => {
    render(<TodoList todos={[baseTodo]} />);
    expect(screen.queryByText(/Todo List/)).not.toBeInTheDocument();
  });

  it('renders status badge for each todo', () => {
    render(<TodoList todos={[{ content: 'x', status: 'in_progress' }]} />);
    expect(screen.getByText('in progress')).toBeInTheDocument();
  });

  it('renders priority badge when priority is set', () => {
    render(<TodoList todos={[{ content: 'x', status: 'pending', priority: 'high' }]} />);
    expect(screen.getByText('high')).toBeInTheDocument();
  });

  it('applies line-through style for completed todos', () => {
    render(<TodoList todos={[{ content: 'Done task', status: 'completed' }]} />);
    const text = screen.getByText('Done task');
    expect(text.className).toContain('line-through');
  });
});
