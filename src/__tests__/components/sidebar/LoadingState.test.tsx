import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import LoadingState from '@/components/sidebar/LoadingState';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('LoadingState', () => {
  it('renders loading heading', () => {
    render(<LoadingState />);
    expect(screen.getByText('projects.loadingProjects')).toBeInTheDocument();
  });

  it('renders spinner', () => {
    const { container } = render(<LoadingState />);
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('renders generic fetching text when no loadingProgress', () => {
    render(<LoadingState />);
    expect(screen.getByText('projects.fetchingProjects')).toBeInTheDocument();
  });

  it('renders generic fetching text when loadingProgress.total is 0', () => {
    render(<LoadingState loadingProgress={{ current: 0, total: 0 }} />);
    expect(screen.getByText('projects.fetchingProjects')).toBeInTheDocument();
  });

  it('renders progress bar when loadingProgress.total > 0', () => {
    const { container } = render(<LoadingState loadingProgress={{ current: 3, total: 10 }} />);
    const bar = container.querySelector('.bg-primary');
    expect(bar).toBeInTheDocument();
    expect(bar).toHaveStyle({ width: '30%' });
  });

  it('renders progress count text', () => {
    render(<LoadingState loadingProgress={{ current: 5, total: 20 }} />);
    expect(screen.getByText(/5\/20/)).toBeInTheDocument();
  });

  it('renders currentProject when provided', () => {
    render(
      <LoadingState
        loadingProgress={{
          current: 1,
          total: 5,
          currentProject: 'myorg-my-project',
        }}
      />
    );
    // renders the last 2 parts joined with /
    expect(screen.getByText('my/project')).toBeInTheDocument();
  });

  it('does not render currentProject when not provided', () => {
    const { container } = render(<LoadingState loadingProgress={{ current: 1, total: 5 }} />);
    // No truncate element with project name
    const truncatedEl = container.querySelector('.truncate');
    expect(truncatedEl).not.toBeInTheDocument();
  });

  it('calculates progress width at 100% when current equals total', () => {
    const { container } = render(<LoadingState loadingProgress={{ current: 10, total: 10 }} />);
    const bar = container.querySelector('.bg-primary');
    expect(bar).toHaveStyle({ width: '100%' });
  });
});
