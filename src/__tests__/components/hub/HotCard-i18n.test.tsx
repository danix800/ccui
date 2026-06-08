import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import HotCard from '@/components/hub/HotCard';

import type { HubTaskCard } from '@/types/hub';

const baseCard: HubTaskCard = {
  task_ref: 'task:abc',
  task_origin: 'session',
  task_id: 'task:abc',
  session_id: null,
  project_path: '/foo/bar',
  bucket: 'hot',
  rank_in_bucket: 1,
  rationale: 'because',
};

describe('HotCard i18n', () => {
  it('renders action buttons + no-rationale via t()', () => {
    render(
      <HotCard
        card={{ ...baseCard, rationale: null }}
        onPin={vi.fn()}
        onSnooze={vi.fn()}
        onMarkSeen={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Pin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Snooze' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark seen' })).toBeInTheDocument();
    expect(screen.getByText('No rationale')).toBeInTheDocument();
  });
});
