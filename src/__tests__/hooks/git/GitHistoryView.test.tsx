import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import GitHistoryView from '@/components/git/GitHistoryView';

vi.mock('@/features/git/components/CommitHistoryItem', () => ({
  default: ({
    commit,
    isExpanded,
    onToggleExpanded,
  }: {
    commit: { hash: string; message: string };
    isExpanded: boolean;
    onToggleExpanded: () => void;
  }) => (
    <div data-testid={`commit-${commit.hash}`}>
      <span>{commit.message}</span>
      <button onClick={onToggleExpanded}>{isExpanded ? 'Collapse' : 'Expand'}</button>
    </div>
  ),
}));

const mockCommits = [
  { hash: 'abc123', message: 'Initial commit', author: 'Dev', date: '2024-01-01' },
  { hash: 'def456', message: 'Add feature', author: 'Dev', date: '2024-01-02' },
];

describe('GitHistoryView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading spinner when isLoading is true', () => {
    const { container } = render(<GitHistoryView gitOps={{ isLoading: true }} />);
    expect(container.querySelector('.animate-spin')).toBeTruthy();
  });

  it('shows empty state when no commits', () => {
    render(<GitHistoryView recentCommits={[]} />);
    expect(screen.getByText('No commits found')).toBeInTheDocument();
  });

  it('shows empty state when recentCommits is undefined', () => {
    render(<GitHistoryView />);
    expect(screen.getByText('No commits found')).toBeInTheDocument();
  });

  it('renders all commits', () => {
    render(<GitHistoryView recentCommits={mockCommits} expandedCommits={new Set()} />);
    expect(screen.getByTestId('commit-abc123')).toBeInTheDocument();
    expect(screen.getByTestId('commit-def456')).toBeInTheDocument();
    expect(screen.getByText('Initial commit')).toBeInTheDocument();
    expect(screen.getByText('Add feature')).toBeInTheDocument();
  });

  it('calls onToggleCommitExpanded when toggle button is clicked', () => {
    const onToggleCommitExpanded = vi.fn();
    render(
      <GitHistoryView
        recentCommits={[mockCommits[0]]}
        expandedCommits={new Set()}
        onToggleCommitExpanded={onToggleCommitExpanded}
      />
    );
    fireEvent.click(screen.getByText('Expand'));
    expect(onToggleCommitExpanded).toHaveBeenCalledWith('abc123');
  });

  it('shows Load more button when hasMore is true', () => {
    render(
      <GitHistoryView
        recentCommits={mockCommits}
        expandedCommits={new Set()}
        hasMore={true}
        onLoadMore={vi.fn()}
      />
    );
    expect(screen.getByText('Load more...')).toBeInTheDocument();
  });

  it('does not show Load more button when hasMore is false', () => {
    render(
      <GitHistoryView recentCommits={mockCommits} expandedCommits={new Set()} hasMore={false} />
    );
    expect(screen.queryByText('Load more...')).not.toBeInTheDocument();
  });

  it('calls onLoadMore and shows loading state', async () => {
    let resolveLoad: (() => void) | undefined;
    const onLoadMore = vi.fn().mockImplementation(
      () =>
        new Promise<void>((res) => {
          resolveLoad = res;
        })
    );

    render(
      <GitHistoryView
        recentCommits={mockCommits}
        expandedCommits={new Set()}
        hasMore={true}
        onLoadMore={onLoadMore}
      />
    );
    fireEvent.click(screen.getByText('Load more...'));
    await waitFor(() => {
      expect(screen.getByText('Loading...')).toBeInTheDocument();
    });
    resolveLoad!();
    await waitFor(() => {
      expect(screen.getByText('Load more...')).toBeInTheDocument();
    });
  });

  it('passes expanded state to commits', () => {
    const expandedCommits = new Set(['abc123']);
    render(<GitHistoryView recentCommits={mockCommits} expandedCommits={expandedCommits} />);
    expect(screen.getByText('Collapse')).toBeInTheDocument();
  });
});
