// src/__tests__/regressions/hub-CoolRow.test.tsx
//
// S5b Task 4.4 — CoolRow: ultra-compact one-line row, no rationale,
// no expand. Single mark-seen action allowed (per spec §7 cool rules).

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import CoolRow from '@/components/hub/CoolRow';

import type { HubTaskCard } from '@/types/hub';

const card: HubTaskCard = {
  task_ref: 'scheduled:cron-cleanup',
  task_origin: 'scheduled',
  task_id: 'cron-1',
  session_id: null,
  project_path: '/Users/me/scheduled',
  bucket: 'cool',
  rank_in_bucket: 5,
  rationale: null, // cool rows never carry rationale
};

describe('regression: CoolRow', () => {
  it('renders rank, origin, task_ref on a single line', () => {
    render(<CoolRow card={card} onMarkSeen={vi.fn()} />);
    expect(screen.getByText('#5')).toBeInTheDocument();
    expect(screen.getByText(/scheduled:cron-cleanup/)).toBeInTheDocument();
  });

  it('does NOT render rationale (cool density)', () => {
    render(<CoolRow card={card} onMarkSeen={vi.fn()} />);
    expect(screen.queryByTestId('hub-cool-rationale')).toBeNull();
  });

  it('fires mark-seen with task_ref', () => {
    const onMarkSeen = vi.fn();
    render(<CoolRow card={card} onMarkSeen={onMarkSeen} />);
    fireEvent.click(screen.getByRole('button', { name: /mark seen/i }));
    expect(onMarkSeen).toHaveBeenCalledWith('scheduled:cron-cleanup');
  });
});
