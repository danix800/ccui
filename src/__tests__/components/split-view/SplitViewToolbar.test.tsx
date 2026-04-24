import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SplitViewToolbar from '@/components/split-view/SplitViewToolbar';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

describe('SplitViewToolbar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders grid dimensions', () => {
    render(<SplitViewToolbar gridRows={2} gridColumns={3} />);
    expect(screen.getByText('2×3')).toBeInTheDocument();
  });

  it('shows column count', () => {
    render(<SplitViewToolbar gridRows={1} gridColumns={2} />);
    expect(screen.getByText('2 cols')).toBeInTheDocument();
  });

  it('shows singular "col" for 1 column', () => {
    render(<SplitViewToolbar gridRows={1} gridColumns={1} />);
    expect(screen.getByText('1 col')).toBeInTheDocument();
  });

  it('disables add column button when gridColumns >= 4', () => {
    render(
      <SplitViewToolbar
        gridRows={1}
        gridColumns={4}
        onAddColumn={vi.fn()}
        onRemoveColumn={vi.fn()}
      />
    );
    expect(screen.getByTitle('Add column')).toBeDisabled();
  });

  it('disables remove column button when gridColumns <= 1', () => {
    render(
      <SplitViewToolbar
        gridRows={1}
        gridColumns={1}
        onAddColumn={vi.fn()}
        onRemoveColumn={vi.fn()}
      />
    );
    expect(screen.getByTitle('Remove column')).toBeDisabled();
  });

  it('calls onAddColumn when add column button is clicked', () => {
    const onAddColumn = vi.fn();
    render(
      <SplitViewToolbar
        gridRows={1}
        gridColumns={2}
        onAddColumn={onAddColumn}
        onRemoveColumn={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTitle('Add column'));
    expect(onAddColumn).toHaveBeenCalled();
  });

  it('calls onRemoveColumn when remove column button is clicked', () => {
    const onRemoveColumn = vi.fn();
    render(
      <SplitViewToolbar
        gridRows={1}
        gridColumns={2}
        onAddColumn={vi.fn()}
        onRemoveColumn={onRemoveColumn}
      />
    );
    fireEvent.click(screen.getByTitle('Remove column'));
    expect(onRemoveColumn).toHaveBeenCalled();
  });

  it('calls onExitSplitView when exit button is clicked', () => {
    const onExitSplitView = vi.fn();
    render(<SplitViewToolbar gridRows={1} gridColumns={2} onExitSplitView={onExitSplitView} />);
    fireEvent.click(screen.getByTitle('Exit split view'));
    expect(onExitSplitView).toHaveBeenCalled();
  });
});
