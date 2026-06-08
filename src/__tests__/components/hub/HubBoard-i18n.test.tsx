import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@/i18n/config';

// Mock the WS + REST so HubBoard mounts without network.
vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
}));
vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: vi.fn(() => ({ close: () => {}, isOpen: () => false })),
}));

import HubBoard from '@/components/hub/HubBoard';

describe('HubBoard i18n', () => {
  it('renders title and subtitle via t()', () => {
    render(<HubBoard />);
    expect(screen.getByText('Conductor Hub')).toBeInTheDocument();
    expect(
      screen.getByText('Ranked tasks across all sessions, projects, and schedules.')
    ).toBeInTheDocument();
  });
});
