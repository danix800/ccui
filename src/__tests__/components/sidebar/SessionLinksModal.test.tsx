import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SessionLinksModal from '@/components/sidebar/SessionLinksModal';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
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

vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className} data-testid="badge">
      {children}
    </span>
  ),
}));

const mockCreateLink = vi.fn();
const mockRemoveLink = vi.fn();
const mockUseSessionLinks = vi.fn(() => ({
  links: [] as Array<{
    linkedSessionId: string;
    summary?: string;
    linkType: string;
    createdAt: string;
  }>,
  loading: false,
  createLink: mockCreateLink,
  removeLink: mockRemoveLink,
}));

vi.mock('@/hooks/useSessionLinks', () => ({
  useSessionLinks: () => mockUseSessionLinks(),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      sessions: [
        {
          id: 'search-sess-1',
          summary: 'Search Result Session',
          projectPath: '/path/proj',
          projectName: 'proj',
          lastActivity: new Date().toISOString(),
          provider: 'claude',
        },
      ],
    }),
  }),
}));

const makeSession = (overrides: Record<string, unknown> = {}) => ({
  id: 'main-sess',
  session_id: 'main-sess',
  provider: 'claude',
  summary: 'Main Session',
  lastActivity: new Date().toISOString(),
  messageCount: 3,
  projectPath: '/path/proj',
  projectName: 'proj',
  ...overrides,
});

describe('SessionLinksModal', () => {
  const session = makeSession();
  const onClose = vi.fn();
  const onSessionClick = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseSessionLinks.mockReturnValue({
      links: [],
      loading: false,
      createLink: mockCreateLink,
      removeLink: mockRemoveLink,
    });
  });

  it('renders the modal title', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByText('links.title')).toBeInTheDocument();
  });

  it('renders close button in header', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    const buttons = document.querySelectorAll('button');
    expect(buttons.length).toBeGreaterThan(0);
  });

  it('calls onClose when backdrop is clicked', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    const overlay = document.querySelector('.fixed.inset-0') as HTMLElement;
    fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalled();
  });

  it('does not close when inner content is clicked', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    const modal = document.querySelector('.bg-card') as HTMLElement;
    fireEvent.click(modal);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onClose on Escape key', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows "links.empty" when there are no existing links', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByText('links.empty')).toBeInTheDocument();
  });

  it('shows loading spinner when links are loading', () => {
    mockUseSessionLinks.mockReturnValue({
      links: [],
      loading: true,
      createLink: mockCreateLink,
      removeLink: mockRemoveLink,
    });
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    // Loading spinner is inside the portal which renders into document.body
    expect(document.body.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('renders search input', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByPlaceholderText('links.search')).toBeInTheDocument();
  });

  it('renders close button in footer', () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByText('links.close')).toBeInTheDocument();
    fireEvent.click(screen.getByText('links.close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows search results after initial fetch', async () => {
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    await waitFor(() => {
      expect(screen.queryByText('Search Result Session')).toBeInTheDocument();
    });
  });

  it('renders existing links when links are present', () => {
    mockUseSessionLinks.mockReturnValue({
      links: [
        {
          linkedSessionId: 'linked-sess-1',
          summary: 'Linked Session',
          linkType: 'manual',
          createdAt: new Date().toISOString(),
        },
      ],
      loading: false,
      createLink: mockCreateLink,
      removeLink: mockRemoveLink,
    });
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByText('Linked Session')).toBeInTheDocument();
  });

  it('calls onSessionClick when clicking a linked session', () => {
    mockUseSessionLinks.mockReturnValue({
      links: [
        {
          linkedSessionId: 'nav-sess-1',
          summary: 'Navigate to This',
          linkType: 'manual',
          createdAt: new Date().toISOString(),
        },
      ],
      loading: false,
      createLink: mockCreateLink,
      removeLink: mockRemoveLink,
    });
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    fireEvent.click(screen.getByText('Navigate to This'));
    expect(onSessionClick).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('shows badge for parent_child link type', () => {
    mockUseSessionLinks.mockReturnValue({
      links: [
        {
          linkedSessionId: 'pc-sess',
          summary: 'Child Session',
          linkType: 'parent_child',
          createdAt: new Date().toISOString(),
        },
      ],
      loading: false,
      createLink: mockCreateLink,
      removeLink: mockRemoveLink,
    });
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByText('links.typeParentChild')).toBeInTheDocument();
  });

  it('shows badge for send_message link type', () => {
    mockUseSessionLinks.mockReturnValue({
      links: [
        {
          linkedSessionId: 'sm-sess',
          summary: 'Message Session',
          linkType: 'send_message',
          createdAt: new Date().toISOString(),
        },
      ],
      loading: false,
      createLink: mockCreateLink,
      removeLink: mockRemoveLink,
    });
    render(
      <SessionLinksModal
        session={session as never}
        onClose={onClose}
        onSessionClick={onSessionClick}
      />
    );
    expect(screen.getByText('links.typeSendMessage')).toBeInTheDocument();
  });
});
