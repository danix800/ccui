import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import '@/i18n/config';

import InboxRow from '@/components/inbox/InboxRow';

import type { InboxItem } from '@/types/inbox';

const baseItem: InboxItem = {
  id: 1,
  type: 'triage',
  recommended_action: 'review',
  severity_raw: 'normal',
  severity_effective: 'medium',
  priority: 'medium',
  summary: 'Test item',
  rationale: 'because',
  next_steps: [{ owner: 'human', urgency: 'soon', step: 'do thing' }],
  target_session_id: 'abc',
  target_session_exists: true,
  source_signal_id: 99,
  batch_size: 2,
  status: 'pending',
  handled_by: null,
  handled_at: null,
  created_at: '2026-06-08T00:00:00Z',
  created_at_ms: 0,
  is_unread: true,
};

describe('InboxRow i18n', () => {
  it('renders "new" badge via t()', () => {
    render(
      <InboxRow item={baseItem} onHandle={() => {}} onDismiss={() => {}} onGotoSession={() => {}} />
    );
    expect(screen.getByText('new')).toBeInTheDocument();
  });
});
