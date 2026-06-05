// src/__tests__/regressions/inbox-popover-navigation.test.tsx
//
// Popover renders top 5, click navigates to the target session,
// never expands an accordion.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import InboxPopover from '@/components/inbox/InboxPopover';

import type { InboxItem } from '@/types/inbox';

const navigateMock = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => navigateMock,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

function mkItem(id: number): InboxItem {
  return {
    id,
    type: 'triage:wait',
    recommended_action: 'wait',
    severity_raw: 'low',
    severity_effective: 'low',
    priority: 'low',
    summary: `s${id}`,
    rationale: 'r',
    next_steps: [],
    target_session_id: `app-${id}`,
    target_session_exists: true,
    source_signal_id: id,
    batch_size: 1,
    status: 'pending',
    handled_by: null,
    handled_at: null,
    created_at: '2026-06-05T00:00:00Z',
    created_at_ms: 0,
    is_unread: true,
  };
}

describe('InboxPopover', () => {
  it('renders at most 5 items', () => {
    const items = Array.from({ length: 8 }, (_, i) => mkItem(i + 1));
    render(<InboxPopover items={items} onClose={vi.fn()} />);
    for (let i = 1; i <= 5; i++) expect(screen.getByText(`s${i}`)).toBeInTheDocument();
    expect(screen.queryByText('s6')).toBeNull();
  });

  it('clicking a row navigates to the target session and never renders next_steps', () => {
    const items = [
      { ...mkItem(42), next_steps: [{ step: 'foo', owner: 'agent', urgency: 'now' }] },
    ];
    render(<InboxPopover items={items} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('s42'));
    expect(navigateMock).toHaveBeenCalled();
    expect(screen.queryByText('foo')).toBeNull();
  });

  it('renders a "View all" link to /inbox', () => {
    render(<InboxPopover items={[]} onClose={vi.fn()} />);
    expect(screen.getByText('View all')).toHaveAttribute('href', '/inbox');
  });
});
