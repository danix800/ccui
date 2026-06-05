// src/__tests__/regressions/hub-HotCard.test.tsx
//
// S5b Task 4.2 — HotCard component renders the hot bucket card with:
//   - rank badge
//   - task_ref + origin pill
//   - project_path label (when present)
//   - full rationale (no truncation in hot)
//   - "ago" label driven by rankedAt prop
//   - pin/snooze/mark_seen buttons that fire callbacks with task_ref

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import HotCard from '@/components/hub/HotCard';

import type { HubTaskCard } from '@/types/hub';

const baseCard: HubTaskCard = {
  task_ref: 'pge:fl-abc-123',
  task_origin: 'pge',
  task_id: 'fl-abc-123',
  session_id: 'app-xyz',
  project_path: '/Users/me/code/foo',
  bucket: 'hot',
  rank_in_bucket: 1,
  rationale:
    'This task is hot because the user explicitly pinned it 2 minutes ago and it is blocking three downstream items.',
};

describe('regression: HotCard', () => {
  it('renders task_ref, rank, rationale, project, and ago label', () => {
    const rankedAt = Date.now() - 2 * 60 * 1000; // 2 minutes ago
    render(
      <HotCard
        card={baseCard}
        rankedAt={rankedAt}
        onPin={vi.fn()}
        onSnooze={vi.fn()}
        onMarkSeen={vi.fn()}
      />
    );

    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText(/pge:fl-abc-123/)).toBeInTheDocument();
    expect(screen.getByText(/blocking three downstream items/)).toBeInTheDocument();
    expect(screen.getByText('/Users/me/code/foo')).toBeInTheDocument();
    expect(screen.getByText('2m ago')).toBeInTheDocument();
  });

  it('omits project_path block when null', () => {
    render(
      <HotCard
        card={{ ...baseCard, project_path: null }}
        onPin={vi.fn()}
        onSnooze={vi.fn()}
        onMarkSeen={vi.fn()}
      />
    );
    expect(screen.queryByTestId('hub-hot-project')).toBeNull();
  });

  it('omits ago label when rankedAt is missing', () => {
    render(<HotCard card={baseCard} onPin={vi.fn()} onSnooze={vi.fn()} onMarkSeen={vi.fn()} />);
    expect(screen.queryByTestId('hub-hot-ago')).toBeNull();
  });

  it('renders origin pill', () => {
    render(<HotCard card={baseCard} onPin={vi.fn()} onSnooze={vi.fn()} onMarkSeen={vi.fn()} />);
    expect(screen.getByTestId('hub-hot-origin')).toHaveTextContent(/pge/i);
  });

  it('fires pin/snooze/mark_seen callbacks with task_ref', () => {
    const onPin = vi.fn();
    const onSnooze = vi.fn();
    const onMarkSeen = vi.fn();
    render(<HotCard card={baseCard} onPin={onPin} onSnooze={onSnooze} onMarkSeen={onMarkSeen} />);

    fireEvent.click(screen.getByRole('button', { name: /^pin$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^snooze$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^mark seen$/i }));

    expect(onPin).toHaveBeenCalledWith('pge:fl-abc-123');
    expect(onSnooze).toHaveBeenCalledWith('pge:fl-abc-123');
    expect(onMarkSeen).toHaveBeenCalledWith('pge:fl-abc-123');
  });

  it('renders "no rationale" placeholder when rationale is null', () => {
    render(
      <HotCard
        card={{ ...baseCard, rationale: null }}
        onPin={vi.fn()}
        onSnooze={vi.fn()}
        onMarkSeen={vi.fn()}
      />
    );
    expect(screen.getByText(/no rationale/i)).toBeInTheDocument();
  });
});
