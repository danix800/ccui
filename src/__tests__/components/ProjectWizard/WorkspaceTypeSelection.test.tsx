import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import WorkspaceTypeSelection from '@/components/ProjectWizard/WorkspaceTypeSelection';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'projectWizard.step1.question': 'What type of workspace?',
        'projectWizard.step1.existing.title': 'Existing Workspace',
        'projectWizard.step1.existing.description': 'Connect to an existing local folder',
        'projectWizard.step1.new.title': 'New Workspace',
        'projectWizard.step1.new.description': 'Create a new workspace from GitHub',
      };
      return map[key] ?? key;
    },
  }),
}));

describe('WorkspaceTypeSelection', () => {
  it('renders workspace type question', () => {
    const setWorkspaceType = vi.fn();
    render(<WorkspaceTypeSelection workspaceType="existing" setWorkspaceType={setWorkspaceType} />);
    expect(screen.getByText('What type of workspace?')).toBeInTheDocument();
  });

  it('renders Existing Workspace option', () => {
    const setWorkspaceType = vi.fn();
    render(<WorkspaceTypeSelection workspaceType="existing" setWorkspaceType={setWorkspaceType} />);
    expect(screen.getByText('Existing Workspace')).toBeInTheDocument();
  });

  it('renders New Workspace option', () => {
    const setWorkspaceType = vi.fn();
    render(<WorkspaceTypeSelection workspaceType="existing" setWorkspaceType={setWorkspaceType} />);
    expect(screen.getByText('New Workspace')).toBeInTheDocument();
  });

  it('calls setWorkspaceType with "existing" when existing button clicked', () => {
    const setWorkspaceType = vi.fn();
    render(
      <WorkspaceTypeSelection workspaceType={undefined} setWorkspaceType={setWorkspaceType} />
    );
    fireEvent.click(screen.getByText('Existing Workspace'));
    expect(setWorkspaceType).toHaveBeenCalledWith('existing');
  });

  it('calls setWorkspaceType with "new" when new button clicked', () => {
    const setWorkspaceType = vi.fn();
    render(
      <WorkspaceTypeSelection workspaceType={undefined} setWorkspaceType={setWorkspaceType} />
    );
    fireEvent.click(screen.getByText('New Workspace'));
    expect(setWorkspaceType).toHaveBeenCalledWith('new');
  });

  it('highlights "existing" button when workspaceType is "existing"', () => {
    const setWorkspaceType = vi.fn();
    const { container } = render(
      <WorkspaceTypeSelection workspaceType="existing" setWorkspaceType={setWorkspaceType} />
    );
    const buttons = container.querySelectorAll('button');
    // The first button is for existing
    expect(buttons[0].className).toContain('border-blue-500');
  });

  it('highlights "new" button when workspaceType is "new"', () => {
    const setWorkspaceType = vi.fn();
    const { container } = render(
      <WorkspaceTypeSelection workspaceType="new" setWorkspaceType={setWorkspaceType} />
    );
    const buttons = container.querySelectorAll('button');
    // The second button is for new
    expect(buttons[1].className).toContain('border-blue-500');
  });

  it('renders description text for existing workspace', () => {
    const setWorkspaceType = vi.fn();
    render(<WorkspaceTypeSelection workspaceType="existing" setWorkspaceType={setWorkspaceType} />);
    expect(screen.getByText('Connect to an existing local folder')).toBeInTheDocument();
  });

  it('renders description text for new workspace', () => {
    const setWorkspaceType = vi.fn();
    render(<WorkspaceTypeSelection workspaceType="existing" setWorkspaceType={setWorkspaceType} />);
    expect(screen.getByText('Create a new workspace from GitHub')).toBeInTheDocument();
  });
});
