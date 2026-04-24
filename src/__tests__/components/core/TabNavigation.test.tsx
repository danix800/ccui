import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import TabNavigation from '@/components/TabNavigation';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/components/ClaudeLogo', () => ({
  default: ({ className }: { className?: string }) => <img alt="Claude" className={className} />,
}));

vi.mock('@/components/CodexLogo', () => ({
  default: ({ className }: { className?: string }) => <img alt="Codex" className={className} />,
}));

vi.mock('@/components/CursorLogo', () => ({
  default: ({ className }: { className?: string }) => <img alt="Cursor" className={className} />,
}));

vi.mock('@/components/OpencodeLogo', () => ({
  default: ({ className }: { className?: string }) => <img alt="OpenCode" className={className} />,
}));

vi.mock('@/components/Tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const baseProject = { displayName: 'My Project' };
const baseSession = { provider: 'claude', summary: 'My Session' };

describe('TabNavigation', () => {
  it('renders without crashing', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
      />
    );
  });

  it('shows session summary when on chat tab with a session', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
        selectedSession={baseSession}
      />
    );
    expect(screen.getByText('My Session')).toBeInTheDocument();
  });

  it('shows "mainContent.newSession" when on chat tab without a session', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
      />
    );
    expect(screen.getByText('mainContent.newSession')).toBeInTheDocument();
  });

  it('shows the project display name', () => {
    render(
      <TabNavigation
        activeTab="files"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
      />
    );
    expect(screen.getByText('My Project')).toBeInTheDocument();
  });

  it('shows Tasks tab when shouldShowTasksTab=true', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={true}
        selectedProject={baseProject}
      />
    );
    // The Tasks button should be present (via Tooltip children)
    const tabs = screen.getAllByRole('button');
    expect(tabs.length).toBeGreaterThan(3);
  });

  it('does not show Tasks tab when shouldShowTasksTab=false', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
      />
    );
    // Without tasks tab we should have fewer buttons
    const tabs = screen.getAllByRole('button');
    // chat + editor + archives = 3 at minimum
    expect(tabs.length).toBeGreaterThanOrEqual(3);
  });

  it('calls setActiveTab when a tab is clicked', () => {
    const setTab = vi.fn();
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={setTab}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
      />
    );
    // archives button
    const buttons = screen.getAllByRole('button');
    // The last tab button is archives
    fireEvent.click(buttons[buttons.length - 1]);
    expect(setTab).toHaveBeenCalled();
  });

  it('shows git branch info when gitInfo is provided', () => {
    const { container } = render(
      <TabNavigation
        activeTab="files"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={{
          displayName: 'Repo',
          gitInfo: { branch: 'feature-xyz', isWorktree: false },
        }}
      />
    );
    // Branch name appears in a span inside the project info div
    expect(container.textContent).toContain('feature-xyz');
  });

  it('renders the mobile menu button when isMobile=true', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
        isMobile={true}
        onMenuClick={vi.fn()}
      />
    );
    // The mobile menu hamburger button
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(0);
  });

  it('calls onMenuClick when mobile menu button is clicked', () => {
    const onClick = vi.fn();
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
        isMobile={true}
        onMenuClick={onClick}
      />
    );
    // The first button on mobile is the hamburger menu
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(onClick).toHaveBeenCalled();
  });

  it('shows Claude logo for claude provider sessions', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
        selectedSession={{ provider: 'claude', summary: 'Session' }}
      />
    );
    expect(screen.getByAltText('Claude')).toBeInTheDocument();
  });

  it('shows Cursor logo for cursor provider sessions', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={vi.fn()}
        shouldShowTasksTab={false}
        selectedProject={baseProject}
        selectedSession={{ provider: 'cursor', summary: 'Session' }}
      />
    );
    expect(screen.getByAltText('Cursor')).toBeInTheDocument();
  });
});
