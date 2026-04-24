import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import WorkspaceConfiguration from '@/components/ProjectWizard/WorkspaceConfiguration';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'projectWizard.step2.existingPath': 'Existing Workspace Path',
        'projectWizard.step2.newPath': 'New Workspace Path',
        'projectWizard.step2.existingHelp': 'Enter the path to your existing workspace',
        'projectWizard.step2.newHelp': 'Enter the path for the new workspace',
        'projectWizard.step2.githubUrl': 'GitHub Repository URL',
        'projectWizard.step2.githubHelp': 'Optional: clone from GitHub',
        'projectWizard.step2.githubAuth': 'GitHub Authentication',
        'projectWizard.step2.githubAuthHelp': 'Choose authentication method',
        'projectWizard.step2.loadingTokens': 'Loading tokens...',
        'projectWizard.step2.selectToken': 'Select Token',
        'projectWizard.step2.selectTokenPlaceholder': 'Select a token',
        'projectWizard.step2.newToken': 'New Token',
        'projectWizard.step2.storedToken': 'Stored Token',
        'projectWizard.step2.nonePublic': 'None (Public)',
        'projectWizard.step2.tokenHelp': 'Token must have repo access',
        'projectWizard.step2.publicRepoInfo': 'Public repo info',
        'projectWizard.step2.optionalTokenPublic': 'Optional token for rate limit',
        'projectWizard.step2.tokenPublicPlaceholder': 'Optional token',
        'projectWizard.step2.noTokensHelp': 'No tokens stored',
      };
      return map[key] ?? key;
    },
  }),
}));

vi.mock('@/components/ProjectWizard/TokenSelectionTabs', () => ({
  default: ({ tokenMode }: { tokenMode: string; setTokenMode: (v: string) => void }) => (
    <div data-testid="token-tabs">TokenTabs:{tokenMode}</div>
  ),
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    title,
    ...rest
  }: React.PropsWithChildren<{ onClick?: () => void; title?: string; [key: string]: unknown }>) => (
    <button onClick={onClick} title={title} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock('@/components/ui/input', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

const baseProps = {
  workspaceType: 'existing' as const,
  workspacePath: '/home/user/project',
  setWorkspacePath: vi.fn(),
  githubUrl: '',
  setGithubUrl: vi.fn(),
  selectedGithubToken: '',
  setSelectedGithubToken: vi.fn(),
  tokenMode: 'stored' as const,
  setTokenMode: vi.fn(),
  newGithubToken: '',
  setNewGithubToken: vi.fn(),
  pathSuggestions: [],
  showPathDropdown: false,
  selectPathSuggestion: vi.fn(),
  openFolderBrowser: vi.fn(),
  availableTokens: [],
  loadingTokens: false,
};

describe('WorkspaceConfiguration', () => {
  it('shows "Existing Workspace Path" label for existing type', () => {
    render(<WorkspaceConfiguration {...baseProps} workspaceType="existing" />);
    expect(screen.getByText('Existing Workspace Path')).toBeInTheDocument();
  });

  it('shows "New Workspace Path" label for new type', () => {
    render(<WorkspaceConfiguration {...baseProps} workspaceType="new" />);
    expect(screen.getByText('New Workspace Path')).toBeInTheDocument();
  });

  it('renders path input with current value', () => {
    render(<WorkspaceConfiguration {...baseProps} workspacePath="/some/path" />);
    const input = screen.getByPlaceholderText(/existing/i);
    expect(input).toHaveValue('/some/path');
  });

  it('calls setWorkspacePath when path input changes', () => {
    const setWorkspacePath = vi.fn();
    render(<WorkspaceConfiguration {...baseProps} setWorkspacePath={setWorkspacePath} />);
    const input = screen.getByPlaceholderText(/existing/i);
    fireEvent.change(input, { target: { value: '/new/path' } });
    expect(setWorkspacePath).toHaveBeenCalledWith('/new/path');
  });

  it('calls openFolderBrowser when browse button clicked', () => {
    const openFolderBrowser = vi.fn();
    render(<WorkspaceConfiguration {...baseProps} openFolderBrowser={openFolderBrowser} />);
    const browseButton = screen.getByTitle('Browse folders');
    fireEvent.click(browseButton);
    expect(openFolderBrowser).toHaveBeenCalled();
  });

  it('does not show GitHub URL field for existing workspaces', () => {
    render(<WorkspaceConfiguration {...baseProps} workspaceType="existing" />);
    expect(screen.queryByText('GitHub Repository URL')).not.toBeInTheDocument();
  });

  it('shows GitHub URL field for new workspaces', () => {
    render(<WorkspaceConfiguration {...baseProps} workspaceType="new" />);
    expect(screen.getByText('GitHub Repository URL')).toBeInTheDocument();
  });

  it('shows path suggestions dropdown when showPathDropdown is true', () => {
    const suggestions = [{ name: 'myproject', path: '/home/user/myproject' }];
    render(
      <WorkspaceConfiguration
        {...baseProps}
        showPathDropdown={true}
        pathSuggestions={suggestions}
      />
    );
    expect(screen.getByText('myproject')).toBeInTheDocument();
  });

  it('calls selectPathSuggestion when a suggestion is clicked', () => {
    const selectPathSuggestion = vi.fn();
    const suggestions = [{ name: 'myproject', path: '/home/user/myproject' }];
    render(
      <WorkspaceConfiguration
        {...baseProps}
        showPathDropdown={true}
        pathSuggestions={suggestions}
        selectPathSuggestion={selectPathSuggestion}
      />
    );
    fireEvent.click(screen.getByText('myproject'));
    expect(selectPathSuggestion).toHaveBeenCalledWith({
      name: 'myproject',
      path: '/home/user/myproject',
    });
  });

  it('shows loading state when loadingTokens is true', () => {
    render(
      <WorkspaceConfiguration
        {...baseProps}
        workspaceType="new"
        githubUrl="https://github.com/user/repo"
        loadingTokens={true}
      />
    );
    expect(screen.getByText('Loading tokens...')).toBeInTheDocument();
  });

  it('shows token selection tabs when tokens available and HTTPS URL', () => {
    render(
      <WorkspaceConfiguration
        {...baseProps}
        workspaceType="new"
        githubUrl="https://github.com/user/repo"
        availableTokens={[{ id: '1', credential_name: 'mytoken' }]}
        tokenMode="stored"
      />
    );
    expect(screen.getByTestId('token-tabs')).toBeInTheDocument();
  });

  it('shows no auth section for SSH URLs', () => {
    render(
      <WorkspaceConfiguration
        {...baseProps}
        workspaceType="new"
        githubUrl="git@github.com:user/repo.git"
      />
    );
    // SSH URLs should not show the auth box
    expect(screen.queryByText('GitHub Authentication')).not.toBeInTheDocument();
  });
});
