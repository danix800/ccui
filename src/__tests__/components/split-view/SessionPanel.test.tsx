import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SessionPanel from '@/components/split-view/SessionPanel';

import type { ComponentProps } from 'react';

vi.mock('@/components/ErrorBoundary', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/split-view/PanelHeader', () => ({
  default: ({ panelIndex }: { panelIndex: number }) => (
    <div data-testid="panel-header">Panel {panelIndex + 1}</div>
  ),
}));

vi.mock('@/features/chat/components/ChatInterface', () => ({
  default: ({
    selectedProject,
    selectedSession,
  }: {
    selectedProject: { name: string } | null;
    selectedSession: { id: string } | null;
  }) => (
    <div data-testid="chat-interface">
      {selectedProject ? selectedProject.name : 'no-project'} /{' '}
      {selectedSession ? selectedSession.id : 'no-session'}
    </div>
  ),
}));

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/project',
  type: 'workspace' as const,
  created_at: new Date().toISOString(),
  sessions: [],
};

const mockSession = {
  id: 'sess-1',
  summary: 'Test Session',
  provider: 'claude',
  created_at: new Date().toISOString(),
};

const defaultProps = {
  panel: { id: 'panel-1', project: mockProject, session: mockSession },
  panelIndex: 0,
  projects: [mockProject],
  ws: null,
  sendMessage: vi.fn(),
  messages: [],
  onProjectSelect: vi.fn(),
  onSessionSelect: vi.fn(),
  onNewSession: vi.fn(),
  onSessionActive: vi.fn(),
  onSessionInactive: vi.fn(),
  onSessionProcessing: vi.fn(),
  onSessionNotProcessing: vi.fn(),
  processingSessions: new Set<string>(),
  onReplaceTemporarySession: vi.fn(),
  onNavigateToSession: vi.fn(),
  onFileOpen: vi.fn(),
  onShowSettings: vi.fn(),
  autoExpandTools: false,
  showRawParameters: false,
  showBashOutput: false,
  showThinking: false,
  autoScrollToBottom: true,
  sendByCtrlEnter: false,
  externalMessageUpdate: 0,
} as unknown as ComponentProps<typeof SessionPanel>;

describe('SessionPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders panel header', () => {
    render(<SessionPanel {...defaultProps} />);
    expect(screen.getByTestId('panel-header')).toBeInTheDocument();
    expect(screen.getByText('Panel 1')).toBeInTheDocument();
  });

  it('renders chat interface', () => {
    render(<SessionPanel {...defaultProps} />);
    expect(screen.getByTestId('chat-interface')).toBeInTheDocument();
  });

  it('passes project to chat interface', () => {
    render(<SessionPanel {...defaultProps} />);
    expect(screen.getByText(/my-project/)).toBeInTheDocument();
  });

  it('renders second panel with correct index', () => {
    render(<SessionPanel {...defaultProps} panelIndex={1} />);
    expect(screen.getByText('Panel 2')).toBeInTheDocument();
  });

  it('renders with null project', () => {
    const props = {
      ...defaultProps,
      panel: { id: 'panel-1', project: null, session: null },
    };
    render(<SessionPanel {...props} />);
    expect(screen.getByText(/no-project/)).toBeInTheDocument();
  });
});
