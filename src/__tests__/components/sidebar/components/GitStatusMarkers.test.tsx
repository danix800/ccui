import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import GitStatusMarkers from '@/components/sidebar/components/GitStatusMarkers';

describe('GitStatusMarkers', () => {
  it('renders nothing when gitInfo is undefined', () => {
    const { container } = render(<GitStatusMarkers />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when gitInfo.markers is undefined', () => {
    const { container } = render(<GitStatusMarkers gitInfo={{ branch: 'main' } as never} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when all markers are false', () => {
    const { container } = render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: false, M: false, A: false, D: false } } as never}
      />
    );
    // When all markers are false, no span children are rendered inside the wrapper
    // Either no wrapper or wrapper with no visible marker children
    const markerSpans = container.querySelectorAll('span span');
    expect(markerSpans.length).toBe(0);
  });

  it('renders U marker when gitInfo.markers.U is true', () => {
    render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: true, M: false, A: false, D: false } } as never}
      />
    );
    expect(screen.getByText('U')).toBeInTheDocument();
  });

  it('renders M marker when gitInfo.markers.M is true', () => {
    render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: false, M: true, A: false, D: false } } as never}
      />
    );
    expect(screen.getByText('M')).toBeInTheDocument();
  });

  it('renders A marker when gitInfo.markers.A is true', () => {
    render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: false, M: false, A: true, D: false } } as never}
      />
    );
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('renders D marker when gitInfo.markers.D is true', () => {
    render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: false, M: false, A: false, D: true } } as never}
      />
    );
    expect(screen.getByText('D')).toBeInTheDocument();
  });

  it('renders multiple markers when multiple are true', () => {
    render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: true, M: true, A: false, D: true } } as never}
      />
    );
    expect(screen.getByText('U')).toBeInTheDocument();
    expect(screen.getByText('M')).toBeInTheDocument();
    expect(screen.getByText('D')).toBeInTheDocument();
    expect(screen.queryByText('A')).not.toBeInTheDocument();
  });

  it('renders all four markers when all are true', () => {
    render(
      <GitStatusMarkers
        gitInfo={{ branch: 'main', markers: { U: true, M: true, A: true, D: true } } as never}
      />
    );
    expect(screen.getByText('U')).toBeInTheDocument();
    expect(screen.getByText('M')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('D')).toBeInTheDocument();
  });
});
