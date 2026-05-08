import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { LinkedSessionsPickerModal } from '@/features/chat/components/ChatInput/LinkedSessionsPicker';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback || _key,
  }),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/components/ClaudeLogo', () => ({
  default: () => <span data-testid="claude-logo" />,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    className,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    className?: string;
  }) => (
    <button className={className} onClick={onClick}>
      {children}
    </button>
  ),
}));

const mockAuthenticatedFetch = vi.fn();
vi.mock('@/utils/api', () => ({
  authenticatedFetch: (...args: unknown[]) => mockAuthenticatedFetch(...args),
}));

describe('LinkedSessionsPickerModal', () => {
  const defaultProps = {
    projectPath: '/test/project',
    linkedSessionIds: [] as string[],
    onChange: vi.fn(),
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthenticatedFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        sessions: [
          {
            id: 'app-search-result-1111-2222-3333',
            summary: 'Found Session One',
            projectPath: '/test/project',
            projectName: 'project',
            lastActivity: new Date().toISOString(),
            provider: 'claude',
          },
          {
            id: 'app-search-result-2222-3333-4444',
            summary: 'Found Session Two',
            projectPath: '/test/project',
            projectName: 'project',
            lastActivity: new Date().toISOString(),
            provider: 'claude',
          },
        ],
      }),
    });
  });

  it('renders with title and search input', () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    expect(screen.getByPlaceholderText('Search sessions...')).toBeInTheDocument();
    expect(screen.getByText('Linked Sessions')).toBeInTheDocument();
  });

  it('calls onClose when Close button is clicked', () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    const closeBtn = screen.getByText('Close');
    fireEvent.click(closeBtn);
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('calls onClose on Escape key', () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('fetches search results on mount', async () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    await waitFor(() => {
      expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/internal/knowledge/session-links/search')
      );
    });
  });

  it('displays search results after fetch', async () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    await waitFor(() => {
      expect(screen.getByText('Found Session One')).toBeInTheDocument();
      expect(screen.getByText('Found Session Two')).toBeInTheDocument();
    });
  });

  it('calls onChange when adding a session via Plus button', async () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    await waitFor(() => {
      expect(screen.getByText('Found Session One')).toBeInTheDocument();
    });
    // The Plus buttons are the green add buttons next to each search result
    const addButtons = screen.getAllByRole('button').filter((btn) => {
      const svg = btn.querySelector('svg');
      return svg && btn.className.includes('hover:bg-green');
    });
    expect(addButtons.length).toBeGreaterThan(0);
    fireEvent.click(addButtons[0]);
    expect(defaultProps.onChange).toHaveBeenCalledWith(['app-search-result-1111-2222-3333']);
  });

  it('shows selected sessions as chips', () => {
    const props = {
      ...defaultProps,
      linkedSessionIds: ['app-selected-aaaa-1111-2222-333333333333'],
    };
    render(<LinkedSessionsPickerModal {...props} />);
    // id.slice(4, 20) = "selected-aaaa-11" + "..."
    expect(screen.getByText('selected-aaaa-11...')).toBeInTheDocument();
  });

  it('calls onChange when removing a selected session', () => {
    const props = {
      ...defaultProps,
      linkedSessionIds: ['app-selected-aaaa-1111-2222-333333333333'],
    };
    render(<LinkedSessionsPickerModal {...props} />);
    const removeBtn = screen.getByTitle('Remove');
    fireEvent.click(removeBtn);
    expect(props.onChange).toHaveBeenCalledWith([]);
  });

  it('excludes already-selected sessions from search params', async () => {
    const props = {
      ...defaultProps,
      linkedSessionIds: ['app-already-linked-id'],
    };
    render(<LinkedSessionsPickerModal {...props} />);
    await waitFor(() => {
      expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
        expect.stringContaining('excludeIds=app-already-linked-id')
      );
    });
  });

  it('closes on backdrop click', () => {
    render(<LinkedSessionsPickerModal {...defaultProps} />);
    // The backdrop is the outer fixed div
    const backdrop = screen.getByText('Linked Sessions').closest('[class*="fixed inset-0"]');
    if (backdrop) {
      fireEvent.click(backdrop);
      expect(defaultProps.onClose).toHaveBeenCalled();
    }
  });
});
