import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import GitStatusLegend from '@/components/git/GitStatusLegend';

describe('GitStatusLegend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when isMobile is true', () => {
    const { container } = render(<GitStatusLegend isMobile={true} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the toggle button on desktop', () => {
    render(<GitStatusLegend isMobile={false} showLegend={false} onToggleLegend={vi.fn()} />);
    expect(screen.getByText('File Status Guide')).toBeInTheDocument();
  });

  it('calls onToggleLegend when button is clicked', () => {
    const onToggleLegend = vi.fn();
    render(<GitStatusLegend showLegend={false} onToggleLegend={onToggleLegend} />);
    fireEvent.click(screen.getByText('File Status Guide'));
    expect(onToggleLegend).toHaveBeenCalled();
  });

  it('shows legend content when showLegend is true', () => {
    render(<GitStatusLegend showLegend={true} onToggleLegend={vi.fn()} />);
    expect(screen.getByText('Modified')).toBeInTheDocument();
    expect(screen.getByText('Added')).toBeInTheDocument();
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    expect(screen.getByText('Untracked')).toBeInTheDocument();
  });

  it('shows status letters in legend', () => {
    render(<GitStatusLegend showLegend={true} onToggleLegend={vi.fn()} />);
    expect(screen.getByText('M')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('D')).toBeInTheDocument();
    expect(screen.getByText('U')).toBeInTheDocument();
  });

  it('hides legend content when showLegend is false', () => {
    render(<GitStatusLegend showLegend={false} onToggleLegend={vi.fn()} />);
    expect(screen.queryByText('Modified')).not.toBeInTheDocument();
  });
});
