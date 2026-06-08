import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CoolRow from '@/components/hub/CoolRow';
import WarmRow from '@/components/hub/WarmRow';

import type { HubTaskCard } from '@/types/hub';

const card: HubTaskCard = {
  task_ref: 'task:abc',
  task_origin: 'session',
  task_id: 'task:abc',
  session_id: null,
  project_path: '/foo/bar',
  bucket: 'warm',
  rank_in_bucket: 2,
  rationale: null,
};

describe('WarmRow i18n', () => {
  it('expand button + actions + no-rationale resolve via t()', () => {
    render(<WarmRow card={card} onPin={vi.fn()} onSnooze={vi.fn()} onMarkSeen={vi.fn()} />);
    expect(screen.getByLabelText('Expand row')).toBeInTheDocument();
    expect(screen.getByText('No rationale')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Expand row'));
    expect(screen.getByLabelText('Collapse row')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Snooze' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark seen' })).toBeInTheDocument();
  });
});

describe('CoolRow i18n', () => {
  it('renders mark-seen action + origin aria via t()', () => {
    render(<CoolRow card={{ ...card, bucket: 'cool' }} onMarkSeen={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Mark seen' })).toBeInTheDocument();
    expect(screen.getByLabelText('origin session')).toBeInTheDocument();
  });
});
