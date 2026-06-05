// src/__tests__/regressions/inbox-row-accordion.test.tsx
//
// vc-17 — accordion expand/collapse and visible next_steps when open.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import InboxRow from '@/components/inbox/InboxRow';

import type { InboxItem } from '@/types/inbox';

const item: InboxItem = {
  id: 1,
  type: 'triage:investigate',
  recommended_action: 'investigate',
  severity_raw: 'high',
  severity_effective: 'high',
  priority: 'high',
  summary: 'A short summary line',
  rationale: 'A longer rationale here.',
  next_steps: [
    { step: 'Re-run the failing test in isolation', owner: 'agent', urgency: 'now' },
    { step: 'Notify release captain if still red after 5 min', owner: 'user', urgency: 'soon' },
  ],
  target_session_id: 'app-x',
  target_session_exists: true,
  source_signal_id: 4711,
  batch_size: 2,
  status: 'pending',
  handled_by: null,
  handled_at: null,
  created_at: '2026-06-05T07:21:09Z',
  created_at_ms: Date.parse('2026-06-05T07:21:09Z'),
  is_unread: true,
};

describe('regression: InboxRow expand (vc-17)', () => {
  it('collapsed by default — next_steps not visible', () => {
    render(<InboxRow item={item} onHandle={vi.fn()} onDismiss={vi.fn()} onGotoSession={vi.fn()} />);
    expect(screen.getByText('A short summary line')).toBeInTheDocument();
    expect(screen.queryByText('Re-run the failing test in isolation')).toBeNull();
  });

  it('click expands and shows both step strings', () => {
    render(<InboxRow item={item} onHandle={vi.fn()} onDismiss={vi.fn()} onGotoSession={vi.fn()} />);
    fireEvent.click(screen.getByText('A short summary line'));
    expect(screen.getByText('Re-run the failing test in isolation')).toBeInTheDocument();
    expect(screen.getByText('Notify release captain if still red after 5 min')).toBeInTheDocument();
  });

  it('second click collapses again', () => {
    render(<InboxRow item={item} onHandle={vi.fn()} onDismiss={vi.fn()} onGotoSession={vi.fn()} />);
    const summary = screen.getByText('A short summary line');
    fireEvent.click(summary);
    fireEvent.click(summary);
    expect(screen.queryByText('Re-run the failing test in isolation')).toBeNull();
  });
});
