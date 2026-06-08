import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

// Mock the HubBoard hook deps so we don't need network.
vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
}));
vi.mock('@/utils/hub-ws', () => ({
  connectHubWs: vi.fn(() => ({ close: () => {}, isOpen: () => false })),
}));

import FloatingHub from '@/components/FloatingHub';

describe('FloatingHub i18n', () => {
  it('renders title + window control titles via t()', () => {
    render(<FloatingHub onClose={() => {}} />);
    expect(screen.getAllByText('Conductor Hub').length).toBeGreaterThan(0);
    expect(screen.getAllByTitle('Close').length).toBeGreaterThan(0);
    expect(screen.getAllByTitle('Minimize').length).toBeGreaterThan(0);
    expect(screen.getAllByTitle('Maximize').length).toBeGreaterThan(0);
    expect(screen.getByTitle('Open Hub in a new tab')).toBeInTheDocument();
  });
});
