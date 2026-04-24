import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import Shell from '@/components/Shell';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

vi.mock('@/hooks/terminal/useTerminal', () => ({
  useTerminal: () => ({
    isInitialized: false,
    setupHandlers: null,
    dispose: vi.fn(),
    isConnected: false,
    isConnecting: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  path: '/home/user/project',
  displayName: 'My Project',
} as ProjectViewModel;

describe('Shell', () => {
  it('shows "select project" state when no project is provided', () => {
    render(<Shell selectedProject={null} selectedSession={null} initialCommand={null} />);
    expect(screen.getByText('shell.selectProject.title')).toBeInTheDocument();
  });

  it('renders minimal mode without header', () => {
    const { container } = render(
      <Shell
        selectedProject={mockProject}
        selectedSession={null}
        initialCommand={null}
        minimal={true}
      />
    );
    // In minimal mode there's no header bar
    expect(container.querySelector('.bg-gray-800.border-b')).toBeNull();
  });

  it('renders the full shell with a header when project is provided', () => {
    const { container } = render(
      <Shell selectedProject={mockProject} selectedSession={null} initialCommand={null} />
    );
    expect(container.querySelector('.bg-gray-800.border-b')).toBeInTheDocument();
  });

  it('shows the terminal div', () => {
    const { container } = render(
      <Shell selectedProject={mockProject} selectedSession={null} initialCommand={null} />
    );
    // The xterm container ref is a div inside the shell
    expect(container.querySelector('.h-full.w-full')).toBeInTheDocument();
  });

  it('shows the loading overlay when not initialized', () => {
    render(<Shell selectedProject={mockProject} selectedSession={null} initialCommand={null} />);
    expect(screen.getByText('shell.loading')).toBeInTheDocument();
  });

  it('does not show the connect button when not yet initialized', () => {
    // The default mock returns isInitialized: false, so the connect button
    // (shown only when isInitialized=true AND !isConnected) should NOT appear.
    render(<Shell selectedProject={mockProject} selectedSession={null} initialCommand={null} />);
    expect(screen.queryByText('shell.actions.connect')).not.toBeInTheDocument();
  });

  it('shows session display name when a session is selected', () => {
    const session = {
      id: 'sess-1',
      summary: 'My Long Session Name That Gets Truncated',
    } as SessionListItem;

    render(<Shell selectedProject={mockProject} selectedSession={session} initialCommand={null} />);
    // Shows the short version (first 30 chars)
    expect(screen.getByText(/My Long Session Name That Gets.../)).toBeInTheDocument();
  });

  it('shows "new session" label when no session is selected', () => {
    render(<Shell selectedProject={mockProject} selectedSession={null} initialCommand={null} />);
    expect(screen.getByText('shell.status.newSession')).toBeInTheDocument();
  });
});
