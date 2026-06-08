import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import '@/i18n/config';

import InboxRowExpanded from '@/components/inbox/InboxRowExpanded';

import type { InboxItem } from '@/types/inbox';

const baseItem: InboxItem = {
  id: 7,
  type: 'triage',
  recommended_action: 'review',
  severity_raw: 'normal',
  severity_effective: 'medium',
  priority: 'medium',
  summary: 'Test item',
  rationale: 'because',
  next_steps: [{ owner: 'human', urgency: 'soon', step: 'do thing' }],
  target_session_id: 'abc',
  target_session_exists: false,
  source_signal_id: 42,
  batch_size: 5,
  status: 'pending',
  handled_by: null,
  handled_at: null,
  created_at: '2026-06-08T00:00:00Z',
  created_at_ms: 0,
  is_unread: false,
};

describe('InboxRowExpanded i18n', () => {
  it('renders Next steps, Source interpolation, Session removed, actions via t()', () => {
    render(
      <InboxRowExpanded
        item={baseItem}
        onHandle={() => {}}
        onDismiss={() => {}}
        onGotoSession={() => {}}
      />
    );
    expect(screen.getByText('Next steps')).toBeInTheDocument();
    expect(screen.getByText('Source: sig_42 (batch of 5)')).toBeInTheDocument();
    expect(screen.getByText('Session removed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark handled' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to session →' })).toBeInTheDocument();
  });
});
