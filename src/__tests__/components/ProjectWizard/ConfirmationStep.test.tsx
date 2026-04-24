import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ConfirmationStep from '@/components/ProjectWizard/ConfirmationStep';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => {
      const map: Record<string, string> = {
        'projectWizard.step3.reviewConfig': 'Review Configuration',
        'projectWizard.step3.workspaceType': 'Workspace Type',
        'projectWizard.step3.existingWorkspace': 'Existing',
        'projectWizard.step3.newWorkspace': 'New',
        'projectWizard.step3.path': 'Path',
        'projectWizard.step3.cloneFrom': 'Clone From',
        'projectWizard.step3.authentication': 'Authentication',
        'projectWizard.step3.usingStoredToken': 'Using stored token:',
        'projectWizard.step3.usingProvidedToken': 'Using provided token',
        'projectWizard.step3.sshKey': 'SSH Key',
        'projectWizard.step3.noAuthentication': 'No Authentication',
        'projectWizard.step3.cloningRepository': 'Cloning repository...',
        'projectWizard.step3.existingInfo': 'Existing workspace info',
        'projectWizard.step3.newWithClone': 'New workspace with clone',
        'projectWizard.step3.newEmpty': 'New empty workspace',
      };
      return map[key] ?? fallback ?? key;
    },
  }),
}));

describe('ConfirmationStep', () => {
  const baseProps = {
    cloneProgress: '',
    workspaceType: 'existing' as const,
    workspacePath: '/home/user/project',
  };

  it('renders review configuration title', () => {
    render(<ConfirmationStep {...baseProps} />);
    expect(screen.getByText('Review Configuration')).toBeInTheDocument();
  });

  it('shows workspace type label', () => {
    render(<ConfirmationStep {...baseProps} />);
    expect(screen.getByText('Workspace Type')).toBeInTheDocument();
  });

  it('shows "Existing" when workspaceType is "existing"', () => {
    render(<ConfirmationStep {...baseProps} workspaceType="existing" />);
    expect(screen.getByText('Existing')).toBeInTheDocument();
  });

  it('shows "New" when workspaceType is "new"', () => {
    render(<ConfirmationStep {...baseProps} workspaceType="new" />);
    expect(screen.getByText('New')).toBeInTheDocument();
  });

  it('shows the workspace path', () => {
    render(<ConfirmationStep {...baseProps} workspacePath="/my/path" />);
    expect(screen.getByText('/my/path')).toBeInTheDocument();
  });

  it('shows GitHub URL when workspaceType is "new" and githubUrl provided', () => {
    render(
      <ConfirmationStep
        {...baseProps}
        workspaceType="new"
        githubUrl="https://github.com/user/repo"
      />
    );
    expect(screen.getByText('https://github.com/user/repo')).toBeInTheDocument();
  });

  it('does not show GitHub URL when workspaceType is "existing"', () => {
    render(
      <ConfirmationStep
        {...baseProps}
        workspaceType="existing"
        githubUrl="https://github.com/user/repo"
      />
    );
    expect(screen.queryByText('Clone From')).not.toBeInTheDocument();
  });

  it('shows clone progress when isCreating=true and cloneProgress has content', () => {
    render(
      <ConfirmationStep
        {...baseProps}
        workspaceType="new"
        githubUrl="https://github.com/user/repo"
        isCreating={true}
        cloneProgress="Cloning into 'repo'..."
      />
    );
    expect(screen.getByText('Cloning repository...')).toBeInTheDocument();
    expect(screen.getByText("Cloning into 'repo'...")).toBeInTheDocument();
  });

  it('shows info message when not creating', () => {
    render(<ConfirmationStep {...baseProps} workspaceType="existing" />);
    expect(screen.getByText('Existing workspace info')).toBeInTheDocument();
  });

  it('shows "No Authentication" for HTTPS URL without token', () => {
    render(
      <ConfirmationStep
        {...baseProps}
        workspaceType="new"
        githubUrl="https://github.com/user/repo"
        tokenMode="none"
      />
    );
    expect(screen.getByText('No Authentication')).toBeInTheDocument();
  });

  it('shows "Using provided token" when tokenMode is "new" with a token', () => {
    render(
      <ConfirmationStep
        {...baseProps}
        workspaceType="new"
        githubUrl="https://github.com/user/repo"
        tokenMode="new"
        newGithubToken="ghp_abc"
      />
    );
    expect(screen.getByText('Using provided token')).toBeInTheDocument();
  });
});
