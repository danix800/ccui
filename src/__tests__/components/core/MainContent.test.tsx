import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import MainContent from '@/components/MainContent';

vi.mock('@/components/ContentPanels', () => ({
  default: () => <div data-testid="content-panels" />,
}));

vi.mock('@/components/EmptyProjectScreen', () => ({
  default: () => <div data-testid="empty-project-screen" />,
}));

vi.mock('@/components/LoadingScreen', () => ({
  default: () => <div data-testid="loading-screen" />,
}));

vi.mock('@/components/ModalsAndOverlays', () => ({
  default: () => <div data-testid="modals-and-overlays" />,
}));

vi.mock('@/components/TabNavigation', () => ({
  default: ({ setActiveTab }: { setActiveTab: (t: string) => void }) => (
    <div data-testid="tab-navigation" onClick={() => setActiveTab('files')} />
  ),
}));

vi.mock('@/features/taskmaster/hooks/useTaskOperations', () => ({
  useTaskState: () => ({
    tasks: [],
    shouldShowTasksTab: false,
    tasksEnabled: false,
    currentProject: null,
    handleTaskClick: vi.fn(),
    refreshTasks: vi.fn(),
    handleShowPRDEditor: vi.fn(),
    existingPRDs: [],
    handleRefreshPRDs: vi.fn(),
    showTaskDetail: false,
    selectedTask: null,
    handleTaskDetailClose: vi.fn(),
    handleTaskStatusChange: vi.fn(),
    showPRDEditor: false,
    selectedPRD: null,
    handleClosePRDEditor: vi.fn(),
    handlePRDSave: vi.fn(),
    prdNotification: null,
    setCurrentProject: vi.fn(),
  }),
}));

vi.mock('@/hooks/useEditorState', () => ({
  useEditorState: () => ({
    editingFile: null,
    editingImage: null,
    allImages: [],
    editorWidth: '50%',
    editorExpanded: false,
    resizeRef: { current: null },
    handleCloseEditor: vi.fn(),
    handleToggleEditorExpand: vi.fn(),
    handleMouseDown: vi.fn(),
    handleImageNavigate: vi.fn(),
    handleFileOpen: vi.fn(),
  }),
}));

vi.mock('@/hooks/useTerminalState', () => ({
  useTerminalState: () => ({
    showFloatingTerminal: false,
    setShowFloatingTerminal: vi.fn(),
    floatingTerminalMode: 'shell',
  }),
}));

const baseProps = {
  projects: [],
  selectedProject: null,
  selectedSession: null,
  activeTab: 'chat',
  setActiveTab: vi.fn(),
  ws: null,
  sendMessage: vi.fn(),
  messages: [],
  isMobile: false,
  isPWA: false,
  onMenuClick: vi.fn(),
  isLoading: false,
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
};

describe('MainContent', () => {
  it('shows the LoadingScreen when isLoading=true', () => {
    render(<MainContent {...baseProps} isLoading={true} />);
    expect(screen.getByTestId('loading-screen')).toBeInTheDocument();
  });

  it('shows the EmptyProjectScreen when no project is selected', () => {
    render(<MainContent {...baseProps} selectedProject={null} isLoading={false} />);
    expect(screen.getByTestId('empty-project-screen')).toBeInTheDocument();
  });

  it('renders ContentPanels when a project is selected', () => {
    const proj = { id: 'p1', name: 'proj', path: '/proj', displayName: 'Proj' } as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    render(<MainContent {...baseProps} selectedProject={proj} />);
    expect(screen.getByTestId('content-panels')).toBeInTheDocument();
  });

  it('renders TabNavigation when a project is selected', () => {
    const proj = { id: 'p1', name: 'proj', path: '/proj', displayName: 'Proj' } as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    render(<MainContent {...baseProps} selectedProject={proj} />);
    expect(screen.getByTestId('tab-navigation')).toBeInTheDocument();
  });

  it('does not render TabNavigation in split mode with chat tab on desktop', () => {
    const proj = { id: 'p1', name: 'proj', path: '/proj', displayName: 'Proj' } as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    render(
      <MainContent
        {...baseProps}
        selectedProject={proj}
        isSplitEnabled={true}
        activeTab="chat"
        isMobile={false}
      />
    );
    // TabNavigation is hidden in this case
    expect(screen.queryByTestId('tab-navigation')).not.toBeInTheDocument();
  });

  it('renders ModalsAndOverlays alongside ContentPanels', () => {
    const proj = { id: 'p1', name: 'proj', path: '/proj', displayName: 'Proj' } as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    render(<MainContent {...baseProps} selectedProject={proj} />);
    expect(screen.getByTestId('modals-and-overlays')).toBeInTheDocument();
  });
});
