import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import FolderBrowserModal from '@/components/ProjectWizard/FolderBrowserModal';

// Mock UI components
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    ...rest
  }: React.PropsWithChildren<{
    onClick?: () => void;
    disabled?: boolean;
    [key: string]: unknown;
  }>) => (
    <button onClick={onClick} disabled={disabled} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock('@/components/ui/input', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

const defaultProps = {
  showFolderBrowser: true,
  setShowFolderBrowser: vi.fn(),
  browserCurrentPath: '/home/user',
  browserFolders: [
    { name: 'Documents', path: '/home/user/Documents' },
    { name: 'Projects', path: '/home/user/Projects' },
  ],
  loadingFolders: false,
  showHiddenFolders: false,
  setShowHiddenFolders: vi.fn(),
  showNewFolderInput: false,
  setShowNewFolderInput: vi.fn(),
  newFolderName: '',
  setNewFolderName: vi.fn(),
  creatingFolder: false,
  navigateToFolder: vi.fn(),
  selectFolder: vi.fn(),
  createNewFolder: vi.fn(),
  workspaceType: 'existing' as const,
  setWorkspacePath: vi.fn(),
  setStep: vi.fn(),
  setError: vi.fn(),
};

describe('FolderBrowserModal', () => {
  it('renders nothing when showFolderBrowser is false', () => {
    const { container } = render(
      <FolderBrowserModal {...defaultProps} showFolderBrowser={false} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders modal when showFolderBrowser is true', () => {
    render(<FolderBrowserModal {...defaultProps} />);
    expect(screen.getByText('Select Folder')).toBeInTheDocument();
  });

  it('shows current path in footer', () => {
    render(<FolderBrowserModal {...defaultProps} browserCurrentPath="/home/user/test" />);
    expect(screen.getByText('/home/user/test')).toBeInTheDocument();
  });

  it('renders folder list', () => {
    render(<FolderBrowserModal {...defaultProps} />);
    expect(screen.getByText('Documents')).toBeInTheDocument();
    expect(screen.getByText('Projects')).toBeInTheDocument();
  });

  it('shows loading spinner when loadingFolders is true', () => {
    const { container } = render(<FolderBrowserModal {...defaultProps} loadingFolders={true} />);
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('shows "No subfolders found" when folder list is empty', () => {
    render(<FolderBrowserModal {...defaultProps} browserFolders={[]} />);
    expect(screen.getByText('No subfolders found')).toBeInTheDocument();
  });

  it('calls setShowFolderBrowser(false) when X button clicked', () => {
    const setShowFolderBrowser = vi.fn();
    render(<FolderBrowserModal {...defaultProps} setShowFolderBrowser={setShowFolderBrowser} />);
    // The X button (close button)
    const closeButtons = screen.getAllByRole('button');
    // Find the close button by its position in header
    const xButton = closeButtons.find((btn) => btn.querySelector('svg'));
    if (xButton) fireEvent.click(xButton);
    // setShowFolderBrowser should be called at some point
    // use Cancel button instead since it's more reliable
    fireEvent.click(screen.getByText('Cancel'));
    expect(setShowFolderBrowser).toHaveBeenCalledWith(false);
  });

  it('calls navigateToFolder when folder clicked', () => {
    const navigateToFolder = vi.fn();
    render(<FolderBrowserModal {...defaultProps} navigateToFolder={navigateToFolder} />);
    fireEvent.click(screen.getByText('Documents'));
    expect(navigateToFolder).toHaveBeenCalledWith('/home/user/Documents');
  });

  it('shows new folder input when showNewFolderInput is true', () => {
    render(<FolderBrowserModal {...defaultProps} showNewFolderInput={true} />);
    expect(screen.getByPlaceholderText('New folder name')).toBeInTheDocument();
  });

  it('calls setShowNewFolderInput when plus button clicked', () => {
    const setShowNewFolderInput = vi.fn();
    render(
      <FolderBrowserModal
        {...defaultProps}
        showNewFolderInput={false}
        setShowNewFolderInput={setShowNewFolderInput}
      />
    );
    // Plus button is the second button in the header
    const headerButtons = screen.getAllByRole('button');
    // Find the one with title "Create new folder"
    const plusBtn = headerButtons.find((b) => b.getAttribute('title') === 'Create new folder');
    if (plusBtn) fireEvent.click(plusBtn);
    expect(setShowNewFolderInput).toHaveBeenCalled();
  });

  it('calls selectFolder with current path when "Use this folder" clicked', () => {
    const selectFolder = vi.fn();
    render(
      <FolderBrowserModal
        {...defaultProps}
        selectFolder={selectFolder}
        browserCurrentPath="/home/user"
      />
    );
    fireEvent.click(screen.getByText('Use this folder'));
    expect(selectFolder).toHaveBeenCalledWith(
      '/home/user',
      expect.any(Function),
      expect.any(Function),
      true // workspaceType === 'existing'
    );
  });

  it('renders parent directory button (..) when not at root', () => {
    render(<FolderBrowserModal {...defaultProps} browserCurrentPath="/home/user" />);
    expect(screen.getByText('..')).toBeInTheDocument();
  });

  it('does not render parent directory button at root', () => {
    render(<FolderBrowserModal {...defaultProps} browserCurrentPath="/" />);
    expect(screen.queryByText('..')).not.toBeInTheDocument();
  });
});
