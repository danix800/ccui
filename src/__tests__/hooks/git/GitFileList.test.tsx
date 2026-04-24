import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import GitFileList from '@/components/git/GitFileList';

vi.mock('@/features/git/components/FileChangeItem', () => ({
  default: ({ filePath, status }: { filePath: string; status: string }) => (
    <div data-testid={`file-change-${filePath}`}>
      {filePath} [{status}]
    </div>
  ),
}));

describe('GitFileList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading spinner when isLoading is true', () => {
    const { container } = render(<GitFileList gitOps={{ isLoading: true }} />);
    // Should show spinner (animate-spin class)
    expect(container.querySelector('.animate-spin')).toBeTruthy();
  });

  it('shows no-commits message when hasCommits is false', () => {
    render(<GitFileList gitStatus={{ hasCommits: false }} gitOps={{}} />);
    expect(screen.getByText('No commits yet')).toBeInTheDocument();
  });

  it('calls onCreateInitialCommit when Create Initial Commit is clicked', () => {
    const onCreateInitialCommit = vi.fn();
    render(
      <GitFileList
        gitStatus={{ hasCommits: false }}
        gitOps={{ isCreatingInitialCommit: false }}
        onCreateInitialCommit={onCreateInitialCommit}
      />
    );
    fireEvent.click(screen.getByText('Create Initial Commit'));
    expect(onCreateInitialCommit).toHaveBeenCalled();
  });

  it('shows "No changes detected" when gitStatus has no files', () => {
    render(<GitFileList gitStatus={{ modified: [], added: [], deleted: [], untracked: [] }} />);
    expect(screen.getByText('No changes detected')).toBeInTheDocument();
  });

  it('renders modified files', () => {
    render(<GitFileList gitStatus={{ modified: ['file1.ts', 'file2.ts'] }} />);
    expect(screen.getByTestId('file-change-file1.ts')).toBeInTheDocument();
    expect(screen.getByTestId('file-change-file2.ts')).toBeInTheDocument();
  });

  it('renders added files', () => {
    render(<GitFileList gitStatus={{ added: ['new-file.ts'] }} />);
    expect(screen.getByTestId('file-change-new-file.ts')).toBeInTheDocument();
  });

  it('renders deleted files', () => {
    render(<GitFileList gitStatus={{ deleted: ['old-file.ts'] }} />);
    expect(screen.getByTestId('file-change-old-file.ts')).toBeInTheDocument();
  });

  it('renders untracked files', () => {
    render(<GitFileList gitStatus={{ untracked: ['untracked.ts'] }} />);
    expect(screen.getByTestId('file-change-untracked.ts')).toBeInTheDocument();
  });

  it('renders null gitStatus as no changes', () => {
    render(<GitFileList gitStatus={null} />);
    expect(screen.getByText('No changes detected')).toBeInTheDocument();
  });

  it('shows Creating Initial Commit text when isCreatingInitialCommit is true', () => {
    render(
      <GitFileList
        gitStatus={{ hasCommits: false }}
        gitOps={{ isCreatingInitialCommit: true }}
        onCreateInitialCommit={vi.fn()}
      />
    );
    expect(screen.getByText('Creating Initial Commit...')).toBeInTheDocument();
  });
});
