import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ContentPanels from '@/components/ContentPanels';

// Mock all heavy sub-components
vi.mock('@/components/ErrorBoundary', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/SplitSessionView', () => ({
  default: () => <div data-testid="split-session-view" />,
}));

vi.mock('@/components/FileTree', () => ({
  default: () => <div data-testid="file-tree" />,
}));

vi.mock('@/components/StandaloneShell', () => ({
  default: () => <div data-testid="standalone-shell" />,
}));

vi.mock('@/features/git/components/GitPanel', () => ({
  default: () => <div data-testid="git-panel" />,
}));

vi.mock('@/features/taskmaster/components/TaskList', () => ({
  default: () => <div data-testid="task-list" />,
}));

vi.mock('@/components/archives/ArchivesView', () => ({
  default: () => <div data-testid="archives-view" />,
}));

const baseProps = {
  activeTab: 'chat',
  projects: [],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  selectedProject: { id: 'p1', name: 'proj', path: '/proj', displayName: 'Proj' } as any,
  selectedSession: null,
  ws: null,
  sendMessage: vi.fn(),
  messages: [],
  handleFileOpen: vi.fn(),
  onInputFocusChange: vi.fn(),
  onSessionActive: vi.fn(),
  onSessionInactive: vi.fn(),
  onSessionProcessing: vi.fn(),
  onSessionNotProcessing: vi.fn(),
  processingSessions: new Set<string>(),
  onReplaceTemporarySession: vi.fn(),
  onNavigateToSession: vi.fn(),
  onShowSettings: vi.fn(),
  autoExpandTools: false,
  showRawParameters: false,
  showBashOutput: false,
  showThinking: false,
  autoScrollToBottom: true,
  sendByCtrlEnter: false,
  externalMessageUpdate: 0,
  isSplitEnabled: false,
  onSplitChange: vi.fn(),
  externalProjectSelect: null,
  externalSessionSelect: null,
  onExternalSelectHandled: vi.fn(),
  isMobile: false,
  tasksEnabled: false,
  setActiveTab: vi.fn(),
  currentProject: null,
};

describe('ContentPanels', () => {
  it('renders SplitSessionView for chat tab', () => {
    render(<ContentPanels {...baseProps} activeTab="chat" />);
    expect(screen.getByTestId('split-session-view')).toBeInTheDocument();
  });

  it('renders FileTree for files tab', () => {
    render(<ContentPanels {...baseProps} activeTab="files" />);
    expect(screen.getByTestId('file-tree')).toBeInTheDocument();
  });

  it('renders StandaloneShell for cli tab', () => {
    render(<ContentPanels {...baseProps} activeTab="cli" />);
    expect(screen.getByTestId('standalone-shell')).toBeInTheDocument();
  });

  it('renders GitPanel for git tab', () => {
    render(<ContentPanels {...baseProps} activeTab="git" />);
    expect(screen.getByTestId('git-panel')).toBeInTheDocument();
  });

  it('renders ArchivesView for archives tab', () => {
    render(<ContentPanels {...baseProps} activeTab="archives" />);
    expect(screen.getByTestId('archives-view')).toBeInTheDocument();
  });

  it('renders TaskList when shouldShowTasksTab=true and activeTab=tasks', () => {
    render(<ContentPanels {...baseProps} activeTab="tasks" shouldShowTasksTab={true} />);
    expect(screen.getByTestId('task-list')).toBeInTheDocument();
  });

  it('does not render TaskList when shouldShowTasksTab=false', () => {
    render(<ContentPanels {...baseProps} activeTab="tasks" shouldShowTasksTab={false} />);
    expect(screen.queryByTestId('task-list')).not.toBeInTheDocument();
  });

  it('keeps SplitSessionView mounted but hidden when tab is not chat', () => {
    const { container } = render(<ContentPanels {...baseProps} activeTab="files" />);
    // SplitSessionView is always in DOM but hidden via 'hidden' class
    const chatDiv = container.querySelector('.hidden');
    expect(chatDiv).toBeInTheDocument();
  });
});
