import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import PanelHeader from '@/components/split-view/PanelHeader';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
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

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn().mockResolvedValue({ ok: false }),
}));

vi.mock('@shared/models', () => ({
  AiMasterWorkspaceInfoSchema: {
    safeParse: vi.fn().mockReturnValue({ success: false }),
  },
}));

vi.mock('@/components/ClaudeLogo', () => ({
  default: () => <svg data-testid="claude-logo" />,
}));
vi.mock('@/components/CursorLogo', () => ({
  default: () => <svg data-testid="cursor-logo" />,
}));
vi.mock('@/components/CodexLogo', () => ({
  default: () => <svg data-testid="codex-logo" />,
}));
vi.mock('@/components/OpencodeLogo', () => ({
  default: () => <svg data-testid="opencode-logo" />,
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

describe('PanelHeader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders panel index number', () => {
    render(<PanelHeader panelIndex={0} projects={[]} />);
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('renders panel index 2 correctly', () => {
    render(<PanelHeader panelIndex={1} projects={[]} />);
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('shows project selector', () => {
    render(<PanelHeader panelIndex={0} projects={[mockProject]} selectedProject={mockProject} />);
    expect(screen.getByText('My Project')).toBeInTheDocument();
  });

  it('shows session selector placeholder when no project', () => {
    render(<PanelHeader panelIndex={0} projects={[]} />);
    // Should show "Select a project first" from SessionSelector
    expect(screen.getByText('Select a project first')).toBeInTheDocument();
  });

  it('renders separator between project and session selectors', () => {
    render(<PanelHeader panelIndex={0} projects={[]} />);
    expect(screen.getByText('/')).toBeInTheDocument();
  });
});
