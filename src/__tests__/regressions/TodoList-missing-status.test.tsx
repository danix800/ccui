/**
 * Regression: TodoList crashed with
 *   "TypeError: Cannot read properties of undefined (reading 'replace')"
 * when an item lacked a `status` field.
 *
 * Real-world trigger: streaming `TodoWrite` tool input is parsed
 * incrementally — an intermediate frame can contain `{ content: '...' }`
 * with `status` not yet emitted, and React still tries to render it.
 *
 * The component must tolerate items with missing/invalid `status` instead
 * of throwing (which crashes the whole chat view).
 */
import { render } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import TodoList from '@/components/TodoList';

import type { TodoItem } from '@/components/TodoList';

vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
}));

describe('TodoList — missing status (streaming partial input)', () => {
  it('does not throw when a todo has no status field', () => {
    // Simulates the streaming-partial TodoWrite frame: content present, status not yet.
    const partial = [{ content: 'partial item' } as unknown as TodoItem];
    expect(() => render(<TodoList todos={partial} />)).not.toThrow();
  });

  it('does not throw when status is explicitly undefined', () => {
    const partial = [{ content: 'x', status: undefined } as unknown as TodoItem];
    expect(() => render(<TodoList todos={partial} />)).not.toThrow();
  });
});
