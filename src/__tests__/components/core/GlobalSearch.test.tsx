import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';

import GlobalSearch from '@/components/GlobalSearch';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/components/SearchResultItem', () => ({
  default: ({ result, onClick }: { result: { snippet: string }; onClick: () => void }) => (
    <div data-testid="search-result-item" onClick={onClick}>
      {result.snippet}
    </div>
  ),
}));

const mockFetch = vi.fn();
global.fetch = mockFetch;

beforeEach(() => {
  localStorage.setItem('auth-token', 'test-token');
  mockFetch.mockReset();
});

describe('GlobalSearch', () => {
  it('renders nothing when isOpen=false', () => {
    const { container } = render(
      <MemoryRouter>
        <GlobalSearch isOpen={false} onClose={vi.fn()} />
      </MemoryRouter>
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the search modal when isOpen=true', () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ totalMessages: 0, totalSessions: 0, totalProjects: 0 }),
    });

    render(
      <MemoryRouter>
        <GlobalSearch isOpen={true} onClose={vi.fn()} />
      </MemoryRouter>
    );

    expect(
      screen.getByPlaceholderText('Search messages across all sessions...')
    ).toBeInTheDocument();
  });

  it('renders the search input', () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ totalMessages: 10, totalSessions: 2, totalProjects: 1 }),
    });

    render(
      <MemoryRouter>
        <GlobalSearch isOpen={true} onClose={vi.fn()} />
      </MemoryRouter>
    );

    const input = screen.getByPlaceholderText('Search messages across all sessions...');
    expect(input).toBeInTheDocument();
  });

  it('shows the empty-state prompt when no query is entered', () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ totalMessages: 0, totalSessions: 0, totalProjects: 0 }),
    });

    render(
      <MemoryRouter>
        <GlobalSearch isOpen={true} onClose={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getByText('Start typing to search messages')).toBeInTheDocument();
  });

  it('calls onClose when the close button is clicked', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ totalMessages: 0, totalSessions: 0, totalProjects: 0 }),
    });

    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <GlobalSearch isOpen={true} onClose={onClose} />
      </MemoryRouter>
    );

    // The X button is in the header
    const buttons = screen.getAllByRole('button');
    // Click the X close button (contains X SVG)
    buttons[0].click();
    expect(onClose).toHaveBeenCalled();
  });

  it('calls onClose when the backdrop is clicked', () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ totalMessages: 0, totalSessions: 0, totalProjects: 0 }),
    });

    const onClose = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <GlobalSearch isOpen={true} onClose={onClose} />
      </MemoryRouter>
    );

    // The backdrop is the outer fixed div
    const backdrop = container.querySelector('.fixed');
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClose).toHaveBeenCalled();
  });
});
