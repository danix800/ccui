import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import '@/i18n/config';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
}));
vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: vi.fn(() => ({ unsubscribe: () => {} })),
}));

import Inbox from '@/pages/Inbox';

describe('Inbox page i18n', () => {
  it('renders Triage Inbox heading and subtitle via t()', () => {
    render(
      <MemoryRouter>
        <Inbox />
      </MemoryRouter>
    );
    expect(screen.getByText('Triage Inbox')).toBeInTheDocument();
    expect(screen.getByText('Conductor-flagged items needing your judgment.')).toBeInTheDocument();
  });
});
