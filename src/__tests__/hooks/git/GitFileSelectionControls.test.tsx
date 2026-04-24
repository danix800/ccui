import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import GitFileSelectionControls from '@/components/git/GitFileSelectionControls';

describe('GitFileSelectionControls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when gitStatus is null', () => {
    const { container } = render(<GitFileSelectionControls gitStatus={null} />);
    // Should not render visible content (hidden by overflow-hidden)
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when gitStatus has error', () => {
    const { container } = render(<GitFileSelectionControls gitStatus={{ error: 'Some error' }} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows file count text', () => {
    render(
      <GitFileSelectionControls
        gitStatus={{ modified: ['a.ts', 'b.ts'], added: ['c.ts'] }}
        selectedFiles={new Set(['a.ts'])}
      />
    );
    expect(screen.getByText(/1 of 3/)).toBeInTheDocument();
  });

  it('calls onSelectAll when Select All is clicked', () => {
    const onSelectAll = vi.fn();
    render(
      <GitFileSelectionControls
        gitStatus={{ modified: ['a.ts'] }}
        selectedFiles={new Set()}
        onSelectAll={onSelectAll}
      />
    );
    fireEvent.click(screen.getByText('Select All'));
    expect(onSelectAll).toHaveBeenCalled();
  });

  it('calls onDeselectAll when Deselect All is clicked', () => {
    const onDeselectAll = vi.fn();
    render(
      <GitFileSelectionControls
        gitStatus={{ modified: ['a.ts'] }}
        selectedFiles={new Set(['a.ts'])}
        onDeselectAll={onDeselectAll}
      />
    );
    fireEvent.click(screen.getByText('Deselect All'));
    expect(onDeselectAll).toHaveBeenCalled();
  });

  it('shows mobile abbreviated labels when isMobile is true', () => {
    render(
      <GitFileSelectionControls
        gitStatus={{ modified: ['a.ts'] }}
        selectedFiles={new Set()}
        isMobile={true}
        onSelectAll={vi.fn()}
        onDeselectAll={vi.fn()}
      />
    );
    expect(screen.getByText('All')).toBeInTheDocument();
    expect(screen.getByText('None')).toBeInTheDocument();
  });

  it('shows desktop labels when isMobile is false', () => {
    render(
      <GitFileSelectionControls
        gitStatus={{ modified: ['a.ts'] }}
        selectedFiles={new Set()}
        isMobile={false}
        onSelectAll={vi.fn()}
        onDeselectAll={vi.fn()}
      />
    );
    expect(screen.getByText('Select All')).toBeInTheDocument();
    expect(screen.getByText('Deselect All')).toBeInTheDocument();
  });

  it('counts all status types in total files', () => {
    render(
      <GitFileSelectionControls
        gitStatus={{
          modified: ['m.ts'],
          added: ['a.ts'],
          deleted: ['d.ts'],
          untracked: ['u.ts'],
        }}
        selectedFiles={new Set()}
      />
    );
    expect(screen.getByText(/0 of 4/)).toBeInTheDocument();
  });
});
