import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

import FloatingHub from '@/components/FloatingHub';

vi.mock('@/components/hub/HubBoard', () => ({
  default: () => <div data-testid="hub-board-mock" />,
}));

beforeEach(() => {
  window.localStorage.clear();
});

describe('FloatingHub', () => {
  it('renders nothing when visible=false', () => {
    const { container } = render(<FloatingHub visible={false} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the window + HubBoard when visible=true', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    expect(screen.getByTestId('floating-hub')).toBeInTheDocument();
    expect(screen.getByTestId('hub-board-mock')).toBeInTheDocument();
  });

  it('calls onClose when the close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingHub visible={true} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('floating-hub-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles minimized state when the minimize button is clicked', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    expect(screen.getByTestId('floating-hub-minimize')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('floating-hub-minimize'));
    // After minimize, the HubBoard mock should be unmounted.
    expect(screen.queryByTestId('hub-board-mock')).toBeNull();
  });

  it('toggles maximized state when the maximize button is clicked', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('floating-hub-maximize'));
    expect(window.localStorage.getItem('floatingHubMaximized')).toBe('true');
  });

  it('renders an "Open in new tab" link to /hub', () => {
    render(<FloatingHub visible={true} onClose={() => {}} />);
    const link = screen.getByTestId('floating-hub-open-page');
    expect(link).toHaveAttribute('href', '/hub');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
