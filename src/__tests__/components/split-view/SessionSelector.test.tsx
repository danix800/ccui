import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SessionSelector from '@/components/split-view/SessionSelector';

import type { ProjectViewModel } from '@shared/models';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

vi.mock('@/components/ClaudeLogo', () => ({
  default: ({ className }: { className?: string }) => (
    <svg className={className} data-testid="claude-logo" />
  ),
}));

vi.mock('@/components/CursorLogo', () => ({
  default: ({ className }: { className?: string }) => (
    <svg className={className} data-testid="cursor-logo" />
  ),
}));

vi.mock('@/components/CodexLogo', () => ({
  default: ({ className }: { className?: string }) => (
    <svg className={className} data-testid="codex-logo" />
  ),
}));

vi.mock('@/components/OpencodeLogo', () => ({
  default: ({ className }: { className?: string }) => (
    <svg className={className} data-testid="opencode-logo" />
  ),
}));

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/project',
  type: 'workspace' as const,
  created_at: new Date().toISOString(),
  sessions: [
    {
      id: 'sess-1',
      summary: 'Session One',
      provider: 'claude',
      created_at: new Date().toISOString(),
    },
    {
      id: 'sess-2',
      summary: 'Session Two',
      provider: 'cursor',
      created_at: new Date().toISOString(),
    },
  ],
} as unknown as ProjectViewModel;

describe('SessionSelector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows "Select a project first" when no project', () => {
    render(<SessionSelector />);
    expect(screen.getByText('Select a project first')).toBeInTheDocument();
  });

  it('shows "Select session..." when project provided but no session selected', () => {
    render(<SessionSelector selectedProject={mockProject} />);
    expect(screen.getByText('Select session...')).toBeInTheDocument();
  });

  it('shows selected session name', () => {
    render(
      <SessionSelector
        selectedProject={mockProject}
        selectedSession={
          mockProject.sessions[0] as Parameters<typeof SessionSelector>[0]['selectedSession']
        }
      />
    );
    expect(screen.getByText('Session One')).toBeInTheDocument();
  });

  it('opens dropdown when button is clicked', () => {
    render(<SessionSelector selectedProject={mockProject} />);
    fireEvent.click(screen.getByText('Select session...'));
    expect(screen.getByText('Session One')).toBeInTheDocument();
    expect(screen.getByText('Session Two')).toBeInTheDocument();
  });

  it('shows New Session option in dropdown', () => {
    render(<SessionSelector selectedProject={mockProject} />);
    fireEvent.click(screen.getByText('Select session...'));
    expect(screen.getByText('New Session')).toBeInTheDocument();
  });

  it('calls onNewSession when New Session is clicked', () => {
    const onNewSession = vi.fn();
    render(<SessionSelector selectedProject={mockProject} onNewSession={onNewSession} />);
    fireEvent.click(screen.getByText('Select session...'));
    fireEvent.click(screen.getByText('New Session'));
    expect(onNewSession).toHaveBeenCalled();
  });

  it('calls onSessionSelect when a session is clicked', () => {
    const onSessionSelect = vi.fn();
    render(<SessionSelector selectedProject={mockProject} onSessionSelect={onSessionSelect} />);
    fireEvent.click(screen.getByText('Select session...'));
    fireEvent.click(screen.getByText('Session One'));
    expect(onSessionSelect).toHaveBeenCalledWith(mockProject.sessions[0]);
  });

  it('shows "No sessions yet" when project has no sessions', () => {
    const emptyProject = { ...mockProject, sessions: [] };
    render(<SessionSelector selectedProject={emptyProject} />);
    fireEvent.click(screen.getByText('Select session...'));
    expect(screen.getByText('No sessions yet')).toBeInTheDocument();
  });

  it('closes dropdown when clicking outside', () => {
    render(<SessionSelector selectedProject={mockProject} />);
    fireEvent.click(screen.getByText('Select session...'));
    expect(screen.getByText('Session One')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Session One')).not.toBeInTheDocument();
  });

  it('shows cursor logo for cursor provider sessions', () => {
    const cursorSession = { ...mockProject.sessions[1], provider: 'cursor' };
    render(
      <SessionSelector
        selectedProject={mockProject}
        selectedSession={cursorSession as Parameters<typeof SessionSelector>[0]['selectedSession']}
      />
    );
    expect(screen.getByTestId('cursor-logo')).toBeInTheDocument();
  });
});
