import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SplitViewSidebar from '@/components/split-view/SplitViewSidebar';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

describe('SplitViewSidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders add and remove row buttons', () => {
    render(<SplitViewSidebar gridRows={2} onAddRow={vi.fn()} onRemoveRow={vi.fn()} />);
    expect(screen.getByTitle('Add row')).toBeInTheDocument();
    expect(screen.getByTitle('Remove row')).toBeInTheDocument();
  });

  it('shows row count text', () => {
    render(<SplitViewSidebar gridRows={2} />);
    expect(screen.getByText(/2\s*rows/)).toBeInTheDocument();
  });

  it('shows singular "row" for gridRows=1', () => {
    render(<SplitViewSidebar gridRows={1} />);
    expect(screen.getByText(/1\s*row/)).toBeInTheDocument();
  });

  it('disables add button when gridRows >= 4', () => {
    render(<SplitViewSidebar gridRows={4} onAddRow={vi.fn()} />);
    expect(screen.getByTitle('Add row')).toBeDisabled();
  });

  it('disables remove button when gridRows <= 1', () => {
    render(<SplitViewSidebar gridRows={1} onRemoveRow={vi.fn()} />);
    expect(screen.getByTitle('Remove row')).toBeDisabled();
  });

  it('calls onAddRow when add button is clicked', () => {
    const onAddRow = vi.fn();
    render(<SplitViewSidebar gridRows={2} onAddRow={onAddRow} />);
    fireEvent.click(screen.getByTitle('Add row'));
    expect(onAddRow).toHaveBeenCalled();
  });

  it('calls onRemoveRow when remove button is clicked', () => {
    const onRemoveRow = vi.fn();
    render(<SplitViewSidebar gridRows={2} onRemoveRow={onRemoveRow} />);
    fireEvent.click(screen.getByTitle('Remove row'));
    expect(onRemoveRow).toHaveBeenCalled();
  });

  it('enables add button when gridRows is 3', () => {
    render(<SplitViewSidebar gridRows={3} onAddRow={vi.fn()} />);
    expect(screen.getByTitle('Add row')).not.toBeDisabled();
  });

  it('enables remove button when gridRows is 2', () => {
    render(<SplitViewSidebar gridRows={2} onRemoveRow={vi.fn()} />);
    expect(screen.getByTitle('Remove row')).not.toBeDisabled();
  });
});
