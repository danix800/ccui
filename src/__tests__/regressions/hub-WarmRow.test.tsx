// src/__tests__/regressions/hub-WarmRow.test.tsx
//
// S5b Task 4.3 — WarmRow: expandable single-line row. Collapsed shows
// rank + task_ref + truncated rationale; expanded shows full rationale,
// project_path, and pin/snooze actions.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import WarmRow from '@/components/hub/WarmRow';

import type { HubTaskCard } from '@/types/hub';

const card: HubTaskCard = {
  task_ref: 'session:abc-123',
  task_origin: 'session',
  task_id: 'sess-1',
  session_id: 'app-1',
  project_path: '/Users/me/proj',
  bucket: 'warm',
  rank_in_bucket: 2,
  rationale: 'Warm because previously snoozed and resurfaced after dependency completed.',
};

describe('regression: WarmRow', () => {
  it('renders collapsed by default: rank, task_ref, rationale visible; no project block', () => {
    render(<WarmRow card={card} onPin={vi.fn()} onSnooze={vi.fn()} onMarkSeen={vi.fn()} />);
    expect(screen.getByText('#2')).toBeInTheDocument();
    expect(screen.getByText(/session:abc-123/)).toBeInTheDocument();
    expect(screen.getByText(/previously snoozed/)).toBeInTheDocument();
    expect(screen.queryByTestId('hub-warm-project')).toBeNull();
    expect(screen.queryByRole('button', { name: /^pin$/i })).toBeNull();
  });

  it('expands when toggle is clicked; collapses again on second click', () => {
    render(<WarmRow card={card} onPin={vi.fn()} onSnooze={vi.fn()} onMarkSeen={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: /expand/i });
    fireEvent.click(toggle);

    expect(screen.getByTestId('hub-warm-project')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^pin$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /collapse/i }));
    expect(screen.queryByTestId('hub-warm-project')).toBeNull();
  });

  it('fires pin/snooze/mark_seen with task_ref when expanded', () => {
    const onPin = vi.fn();
    const onSnooze = vi.fn();
    const onMarkSeen = vi.fn();
    render(<WarmRow card={card} onPin={onPin} onSnooze={onSnooze} onMarkSeen={onMarkSeen} />);
    fireEvent.click(screen.getByRole('button', { name: /expand/i }));

    fireEvent.click(screen.getByRole('button', { name: /^pin$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^snooze$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^mark seen$/i }));

    expect(onPin).toHaveBeenCalledWith('session:abc-123');
    expect(onSnooze).toHaveBeenCalledWith('session:abc-123');
    expect(onMarkSeen).toHaveBeenCalledWith('session:abc-123');
  });

  it('handles null rationale (collapsed shows placeholder)', () => {
    render(
      <WarmRow
        card={{ ...card, rationale: null }}
        onPin={vi.fn()}
        onSnooze={vi.fn()}
        onMarkSeen={vi.fn()}
      />
    );
    expect(screen.getByText(/no rationale/i)).toBeInTheDocument();
  });
});
