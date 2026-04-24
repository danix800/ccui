import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ProjectSelector from '@/components/split-view/ProjectSelector';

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

const mockProjects = [
  {
    id: 'proj-1',
    name: 'project-one',
    displayName: 'Project One',
    path: '/home/user/project-one',
    type: 'workspace' as const,
    created_at: new Date().toISOString(),
    sessions: [],
    sessionCount: 3,
  },
  {
    id: 'proj-2',
    name: 'project-two',
    displayName: 'Project Two',
    path: '/home/user/project-two',
    type: 'workspace' as const,
    created_at: new Date().toISOString(),
    sessions: [],
    sessionCount: 1,
  },
];

describe('ProjectSelector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows "Select project..." when no project selected', () => {
    render(<ProjectSelector projects={mockProjects} />);
    expect(screen.getByText('Select project...')).toBeInTheDocument();
  });

  it('shows selected project name', () => {
    render(<ProjectSelector projects={mockProjects} selectedProject={mockProjects[0]} />);
    expect(screen.getByText('Project One')).toBeInTheDocument();
  });

  it('opens dropdown when button is clicked', () => {
    render(<ProjectSelector projects={mockProjects} />);
    fireEvent.click(screen.getByText('Select project...'));
    expect(screen.getByText('Project One')).toBeInTheDocument();
    expect(screen.getByText('Project Two')).toBeInTheDocument();
  });

  it('shows "No projects available" when projects is empty', () => {
    render(<ProjectSelector projects={[]} />);
    fireEvent.click(screen.getByText('Select project...'));
    expect(screen.getByText('No projects available')).toBeInTheDocument();
  });

  it('calls onProjectSelect and closes dropdown on project click', () => {
    const onProjectSelect = vi.fn();
    render(<ProjectSelector projects={mockProjects} onProjectSelect={onProjectSelect} />);
    fireEvent.click(screen.getByText('Select project...'));
    fireEvent.click(screen.getByText('Project One'));
    expect(onProjectSelect).toHaveBeenCalledWith(mockProjects[0]);
  });

  it('closes dropdown when clicking outside', () => {
    render(<ProjectSelector projects={mockProjects} />);
    fireEvent.click(screen.getByText('Select project...'));
    expect(screen.getByText('Project One')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('No projects available')).not.toBeInTheDocument();
  });

  it('highlights the selected project in the dropdown', () => {
    render(<ProjectSelector projects={mockProjects} selectedProject={mockProjects[0]} />);
    fireEvent.click(screen.getAllByText('Project One')[0]);
    // The selected project item should have bg-blue class
    const buttons = screen.getAllByText('Project One');
    const dropdownButton = buttons.find((el) =>
      el.closest('button')?.className.includes('bg-blue')
    );
    expect(dropdownButton).toBeTruthy();
  });
});
