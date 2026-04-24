import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SessionsList from '@/components/sidebar/components/SessionsList';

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

vi.mock('@/components/CursorLogo', () => ({
  default: () => <span data-testid="cursor-logo" />,
}));

vi.mock('@/components/CodexLogo', () => ({
  default: () => <span data-testid="codex-logo" />,
}));

vi.mock('@/components/OpencodeLogo', () => ({
  default: () => <span data-testid="opencode-logo" />,
}));

vi.mock('@/components/sidebar/SessionLinksModal', () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="links-modal">
      <button onClick={onClose}>Close Links</button>
    </div>
  ),
}));

const makeSession = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  session_id: id,
  provider: 'claude',
  summary: `Session ${id}`,
  lastActivity: new Date('2024-01-15T12:00:00Z').toISOString(),
  messageCount: 3,
  projectPath: '/path/proj',
  projectName: 'proj',
  ...overrides,
});

const makeProject = (overrides: Record<string, unknown> = {}) => ({
  name: 'proj',
  displayName: 'My Project',
  path: '/path/proj',
  sessionMeta: { totalCount: 3, hasMore: false },
  ...overrides,
});

const makeSessionData = (overrides: Record<string, unknown> = {}) => ({
  isCursorSession: false,
  isCodexSession: false,
  isOpencodeSession: false,
  sessionName: 'Session',
  sessionTime: new Date().toISOString(),
  sessionStatus: undefined,
  hasActiveStatus: false,
  messageCount: 3,
  diffInMinutes: 5,
  sessionDate: new Date(),
  ...overrides,
});

const defaultProps = {
  project: makeProject() as never,
  initialSessionsLoaded: { proj: true },
  loadingSessions: {},
  getAllSessions: vi.fn().mockReturnValue([makeSession('s1'), makeSession('s2')]),
  selectedSession: null,
  activeSessions: {},
  currentTime: new Date(),
  editingSession: null,
  editingSessionName: '',
  isPinned: vi.fn().mockReturnValue(false),
  onSessionClick: vi.fn(),
  onDeleteSession: vi.fn(),
  onEditingSessionNameChange: vi.fn(),
  onUpdateSessionSummary: vi.fn(),
  onStartEditingSession: vi.fn(),
  onCancelEditingSession: vi.fn(),
  onProjectSelect: vi.fn(),
  onTogglePin: vi.fn(),
  handleTouchClick: undefined as never,
  loadMoreSessions: vi.fn(),
  onNewSession: vi.fn(),
  pinnedMap: {},
  processSessionData: vi.fn().mockReturnValue(makeSessionData()),
  formatTimeAgo: (_ts: string) => '5 mins ago',
  t: (key: string) => key,
};

describe('SessionsList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders sessions when initialSessionsLoaded is true', () => {
    const processSessionData = vi.fn().mockImplementation((s) => ({
      ...makeSessionData(),
      sessionName: s.summary,
    }));
    render(<SessionsList {...defaultProps} processSessionData={processSessionData} />);
    // sessions list container should be present
    expect(screen.getByTestId('sessions-list')).toBeInTheDocument();
  });

  it('renders loading skeleton when initialSessionsLoaded is false', () => {
    const { container } = render(
      <SessionsList {...defaultProps} initialSessionsLoaded={{ proj: false }} />
    );
    // Shows skeleton placeholders (3 divs with animate-pulse)
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });

  it('renders "no sessions" message when sessions list is empty', () => {
    render(<SessionsList {...defaultProps} getAllSessions={vi.fn().mockReturnValue([])} />);
    expect(screen.getByText('sessions.noSessions')).toBeInTheDocument();
  });

  it('renders New Session button', () => {
    render(<SessionsList {...defaultProps} />);
    expect(screen.getByTestId('new-session-button')).toBeInTheDocument();
  });

  it('calls onNewSession when New Session button is clicked', () => {
    const onNewSession = vi.fn();
    render(<SessionsList {...defaultProps} onNewSession={onNewSession} />);
    fireEvent.click(screen.getByTestId('new-session-button'));
    expect(onNewSession).toHaveBeenCalledWith('proj');
  });

  it('renders Load More button when project hasMore is not false', () => {
    const project = makeProject({ sessionMeta: { totalCount: 10, hasMore: true } });
    render(<SessionsList {...defaultProps} project={project as never} />);
    expect(screen.getByText('sessions.showMore')).toBeInTheDocument();
  });

  it('does not render Load More button when hasMore is false', () => {
    render(<SessionsList {...defaultProps} />);
    expect(screen.queryByText('sessions.showMore')).not.toBeInTheDocument();
  });

  it('calls loadMoreSessions when Load More is clicked', () => {
    const loadMoreSessions = vi.fn();
    const project = makeProject({ sessionMeta: { totalCount: 10, hasMore: true } });
    render(
      <SessionsList
        {...defaultProps}
        project={project as never}
        loadMoreSessions={loadMoreSessions}
      />
    );
    fireEvent.click(screen.getByText('sessions.showMore'));
    expect(loadMoreSessions).toHaveBeenCalledWith('proj');
  });

  it('shows loading spinner in Load More button when loadingSessions is true', () => {
    const project = makeProject({ sessionMeta: { totalCount: 10, hasMore: true } });
    const { container } = render(
      <SessionsList {...defaultProps} project={project as never} loadingSessions={{ proj: true }} />
    );
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('sorts pinned sessions first', () => {
    const sessions = [
      makeSession('unpinned-1', {
        summary: 'Unpinned Session',
        lastActivity: new Date('2024-01-10').toISOString(),
      }),
      makeSession('pinned-1', {
        summary: 'Pinned Session',
        lastActivity: new Date('2024-01-15').toISOString(),
      }),
    ];
    const isPinned = vi.fn().mockReturnValue(false);
    const pinnedMap = { 'pinned-1': 1 };

    const processSessionData = vi.fn().mockImplementation((s) => ({
      ...makeSessionData(),
      sessionName: s.summary,
    }));

    render(
      <SessionsList
        {...defaultProps}
        getAllSessions={vi.fn().mockReturnValue(sessions)}
        isPinned={isPinned}
        pinnedMap={pinnedMap}
        processSessionData={processSessionData}
      />
    );

    const sessionNames = screen.getAllByText(/Session/).map((el) => el.textContent);
    expect(sessionNames[0]).toContain('Pinned');
  });

  it('opens SessionLinksModal when manage-session-links event is dispatched', async () => {
    const session = makeSession('s1', { summary: 'Target Session' });
    render(
      <SessionsList
        {...defaultProps}
        getAllSessions={vi.fn().mockReturnValue([session])}
        selectedSession={session as never}
      />
    );

    await act(async () => {
      window.dispatchEvent(new Event('manage-session-links'));
    });
    expect(screen.getByTestId('links-modal')).toBeInTheDocument();
  });

  it('closes SessionLinksModal when onClose is called', async () => {
    const session = makeSession('s1', { summary: 'Target Session' });
    render(
      <SessionsList
        {...defaultProps}
        getAllSessions={vi.fn().mockReturnValue([session])}
        selectedSession={session as never}
      />
    );

    await act(async () => {
      window.dispatchEvent(new Event('manage-session-links'));
    });
    expect(screen.getByTestId('links-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Close Links'));
    expect(screen.queryByTestId('links-modal')).not.toBeInTheDocument();
  });
});
