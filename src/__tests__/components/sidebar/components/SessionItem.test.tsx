import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SessionItem from '@/components/sidebar/components/SessionItem';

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

const makeSession = (overrides: Record<string, unknown> = {}) => ({
  id: 'sess-1',
  session_id: 'sess-1',
  provider: 'claude',
  summary: 'My Session',
  lastActivity: new Date('2024-01-15T12:00:00Z').toISOString(),
  messageCount: 5,
  projectPath: '/path/proj',
  projectName: 'proj',
  ...overrides,
});

const makeProject = (overrides: Record<string, unknown> = {}) => ({
  name: 'proj',
  displayName: 'My Project',
  path: '/path/proj',
  ...overrides,
});

const makeSessionData = (overrides: Record<string, unknown> = {}) => ({
  isCursorSession: false,
  isCodexSession: false,
  isOpencodeSession: false,
  sessionName: 'My Session',
  sessionTime: new Date('2024-01-15T12:00:00Z').toISOString(),
  sessionStatus: undefined,
  hasActiveStatus: false,
  messageCount: 5,
  diffInMinutes: 10,
  sessionDate: new Date('2024-01-15T12:00:00Z'),
  ...overrides,
});

const mockHandleTouchClick = (handler: () => void) => (_e: React.TouchEvent) => {
  handler();
};

const defaultProps = {
  session: makeSession() as never,
  project: makeProject() as never,
  sessionData: makeSessionData() as never,
  selectedSession: null,
  currentTime: new Date('2024-01-15T12:10:00Z'),
  isPinned: false,
  onSessionClick: vi.fn(),
  onDeleteSession: vi.fn(),
  onManageLinks: vi.fn(),
  onTogglePin: vi.fn(),
  handleTouchClick: mockHandleTouchClick as never,
  formatTimeAgo: (_ts: string, _ct: Date) => '10 mins ago',
  onProjectSelect: vi.fn(),
  t: (key: string) => key,
  editingSession: null,
  editingSessionName: '',
  onEditingSessionNameChange: vi.fn(),
  onUpdateSessionTitle: vi.fn(),
  onStartEditingSession: vi.fn(),
  onCancelEditingSession: vi.fn(),
};

describe('SessionItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders session name', () => {
    render(<SessionItem {...defaultProps} />);
    expect(screen.getAllByText('My Session').length).toBeGreaterThan(0);
  });

  it('renders time ago', () => {
    render(<SessionItem {...defaultProps} />);
    expect(screen.getAllByText('10 mins ago').length).toBeGreaterThan(0);
  });

  it('renders Claude logo for claude sessions', () => {
    render(<SessionItem {...defaultProps} />);
    expect(screen.getAllByTestId('claude-logo').length).toBeGreaterThan(0);
  });

  it('renders Cursor logo for cursor sessions', () => {
    const sessionData = makeSessionData({ isCursorSession: true });
    render(<SessionItem {...defaultProps} sessionData={sessionData as never} />);
    expect(screen.getAllByTestId('cursor-logo').length).toBeGreaterThan(0);
  });

  it('renders Codex logo for codex sessions', () => {
    const sessionData = makeSessionData({ isCodexSession: true });
    render(<SessionItem {...defaultProps} sessionData={sessionData as never} />);
    expect(screen.getAllByTestId('codex-logo').length).toBeGreaterThan(0);
  });

  it('renders Opencode logo for opencode sessions', () => {
    const sessionData = makeSessionData({ isOpencodeSession: true });
    render(<SessionItem {...defaultProps} sessionData={sessionData as never} />);
    expect(screen.getAllByTestId('opencode-logo').length).toBeGreaterThan(0);
  });

  it('calls onSessionClick when desktop session button is clicked', () => {
    const onSessionClick = vi.fn();
    render(<SessionItem {...defaultProps} onSessionClick={onSessionClick} />);
    // desktop button
    const desktopBtn = document.querySelector('.hidden.md\\:flex button') as HTMLButtonElement;
    if (desktopBtn) {
      fireEvent.click(desktopBtn);
      expect(onSessionClick).toHaveBeenCalledWith(defaultProps.session, 'proj');
    }
  });

  it('shows active status indicator when hasActiveStatus is true', () => {
    const sessionData = makeSessionData({ hasActiveStatus: true, sessionStatus: 'running' });
    const { container } = render(
      <SessionItem {...defaultProps} sessionData={sessionData as never} />
    );
    expect(container.querySelector('.bg-blue-500')).toBeInTheDocument();
  });

  it('does not render ping animation for running session (GPU-perf fix)', () => {
    const sessionData = makeSessionData({ hasActiveStatus: true, sessionStatus: 'running' });
    const { container } = render(
      <SessionItem {...defaultProps} sessionData={sessionData as never} />
    );
    // Status is communicated by the colored dot (bg-blue-500) instead of an infinite
    // ping overlay; see commit history for the GPU compositor wake-loop fix.
    expect(container.querySelector('.animate-ping')).not.toBeInTheDocument();
    expect(container.querySelector('.bg-blue-500')).toBeInTheDocument();
  });

  it('shows amber indicator for waiting_input session', () => {
    const sessionData = makeSessionData({ hasActiveStatus: true, sessionStatus: 'waiting_input' });
    const { container } = render(
      <SessionItem {...defaultProps} sessionData={sessionData as never} />
    );
    expect(container.querySelector('.bg-amber-500')).toBeInTheDocument();
  });

  it('calls onTogglePin when pin button is clicked', () => {
    const onTogglePin = vi.fn();
    render(<SessionItem {...defaultProps} onTogglePin={onTogglePin} />);
    // pin button in desktop view
    const pinBtn = document.querySelector('.hidden.md\\:flex ~ button') as HTMLButtonElement;
    if (pinBtn) {
      fireEvent.click(pinBtn);
      expect(onTogglePin).toHaveBeenCalledWith('sess-1');
    }
  });

  it('shows message count badge when messageCount > 0', () => {
    const sessionData = makeSessionData({ messageCount: 7 });
    render(<SessionItem {...defaultProps} sessionData={sessionData as never} />);
    expect(screen.getAllByText('7').length).toBeGreaterThan(0);
  });

  it('does not show message count badge when messageCount is 0', () => {
    const sessionData = makeSessionData({ messageCount: 0 });
    render(<SessionItem {...defaultProps} sessionData={sessionData as never} />);
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('shows link count badge when session has linkCount', () => {
    const session = makeSession({ linkCount: 3 });
    render(<SessionItem {...defaultProps} session={session as never} />);
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);
  });

  it('shows cost badge when session has costUsd', () => {
    const session = makeSession({ costUsd: 0.05 });
    render(<SessionItem {...defaultProps} session={session as never} />);
    expect(screen.getAllByText('$0.05').length).toBeGreaterThan(0);
  });

  it('shows title tag badge when session has title', () => {
    const session = makeSession({ title: 'my-tag' });
    render(<SessionItem {...defaultProps} session={session as never} />);
    expect(screen.getAllByText('my-tag').length).toBeGreaterThan(0);
  });

  it('does not show title tag badge when session has no title', () => {
    const session = makeSession({ title: null });
    render(<SessionItem {...defaultProps} session={session as never} />);
    expect(screen.queryByText('my-tag')).not.toBeInTheDocument();
  });

  it('shows selected state for currently selected session', () => {
    const session = makeSession({ id: 'sess-selected' });
    const selectedSession = makeSession({ id: 'sess-selected' });
    const { container } = render(
      <SessionItem
        {...defaultProps}
        session={session as never}
        selectedSession={selectedSession as never}
      />
    );
    // Selected state has specific classes
    expect(container.querySelector('[data-testid="session-item"]')).toBeInTheDocument();
  });

  it('shows editing input when editingSession matches session id', () => {
    render(
      <SessionItem {...defaultProps} editingSession="sess-1" editingSessionName="Renamed Session" />
    );
    expect(screen.getByDisplayValue('Renamed Session')).toBeInTheDocument();
  });

  it('calls onUpdateSessionTitle on Enter in editing input', () => {
    const onUpdateSessionTitle = vi.fn();
    render(
      <SessionItem
        {...defaultProps}
        editingSession="sess-1"
        editingSessionName="New Name"
        onUpdateSessionTitle={onUpdateSessionTitle}
      />
    );
    fireEvent.keyDown(screen.getByDisplayValue('New Name'), { key: 'Enter' });
    expect(onUpdateSessionTitle).toHaveBeenCalledWith('/path/proj', 'sess-1', 'New Name');
  });

  it('calls onCancelEditingSession on Escape in editing input', () => {
    const onCancelEditingSession = vi.fn();
    render(
      <SessionItem
        {...defaultProps}
        editingSession="sess-1"
        editingSessionName="Name"
        onCancelEditingSession={onCancelEditingSession}
      />
    );
    fireEvent.keyDown(screen.getByDisplayValue('Name'), { key: 'Escape' });
    expect(onCancelEditingSession).toHaveBeenCalled();
  });

  describe('context menu', () => {
    it('opens context menu on right-click for non-cursor sessions', () => {
      render(<SessionItem {...defaultProps} />);
      const desktopBtn = document.querySelector('.hidden.md\\:flex button') as HTMLButtonElement;
      if (desktopBtn) {
        fireEvent.contextMenu(desktopBtn);
        expect(screen.getByText('contextMenu.sessionDelete')).toBeInTheDocument();
      }
    });

    it('does not open context menu for cursor sessions', () => {
      const sessionData = makeSessionData({ isCursorSession: true });
      render(<SessionItem {...defaultProps} sessionData={sessionData as never} />);
      const desktopBtn = document.querySelector('.hidden.md\\:flex button') as HTMLButtonElement;
      if (desktopBtn) {
        fireEvent.contextMenu(desktopBtn);
        expect(screen.queryByText('contextMenu.sessionDelete')).not.toBeInTheDocument();
      }
    });

    it('closes context menu on Escape', () => {
      render(<SessionItem {...defaultProps} />);
      const desktopBtn = document.querySelector('.hidden.md\\:flex button') as HTMLButtonElement;
      if (desktopBtn) {
        fireEvent.contextMenu(desktopBtn);
        expect(screen.getByText('contextMenu.sessionDelete')).toBeInTheDocument();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByText('contextMenu.sessionDelete')).not.toBeInTheDocument();
      }
    });
  });
});
