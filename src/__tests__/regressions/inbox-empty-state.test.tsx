// src/__tests__/regressions/inbox-empty-state.test.tsx
//
// vc-18 — literal empty-state copy.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import InboxEmpty from '@/components/inbox/InboxEmpty';

describe('regression: InboxEmpty (vc-18)', () => {
  it('renders the literal copy "✓ No active triages — conductor is watching"', () => {
    render(<InboxEmpty />);
    expect(screen.getByText('✓ No active triages — conductor is watching')).toBeInTheDocument();
  });

  it('renders the secondary line', () => {
    render(<InboxEmpty />);
    expect(screen.getByText('New triages will appear here.')).toBeInTheDocument();
  });
});
