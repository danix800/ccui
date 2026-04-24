import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import MobileSidebarOverlay from '@/components/MobileSidebarOverlay';

// Sidebar is complex - mock it
vi.mock('@/components/Sidebar', () => ({
  default: () => <div data-testid="sidebar-mock">Sidebar</div>,
}));

const defaultProps = {
  sidebarOpen: true,
  setSidebarOpen: vi.fn(),
  activeSessions: {},
  additionalSessions: {},
  loadingSessions: {},
  initialSessionsLoaded: {},
  currentTime: new Date(),
  loadMoreSessions: vi.fn(),
};

describe('MobileSidebarOverlay', () => {
  it('renders when sidebarOpen is true', () => {
    render(<MobileSidebarOverlay {...defaultProps} sidebarOpen={true} />);
    expect(screen.getByTestId('sidebar-mock')).toBeInTheDocument();
  });

  it('renders when sidebarOpen is false (still in DOM, just hidden by CSS)', () => {
    const { container } = render(<MobileSidebarOverlay {...defaultProps} sidebarOpen={false} />);
    // The component still renders but with opacity-0 / invisible
    expect(container.querySelector('[class*="opacity-0"]')).toBeInTheDocument();
  });

  it('applies "opacity-100 visible" when open', () => {
    const { container } = render(<MobileSidebarOverlay {...defaultProps} sidebarOpen={true} />);
    const overlay = container.firstChild as HTMLElement;
    expect(overlay.className).toContain('opacity-100');
    expect(overlay.className).toContain('visible');
  });

  it('applies "opacity-0 invisible" when closed', () => {
    const { container } = render(<MobileSidebarOverlay {...defaultProps} sidebarOpen={false} />);
    const overlay = container.firstChild as HTMLElement;
    expect(overlay.className).toContain('opacity-0');
    expect(overlay.className).toContain('invisible');
  });

  it('calls setSidebarOpen(false) when backdrop button clicked', () => {
    const setSidebarOpen = vi.fn();
    render(
      <MobileSidebarOverlay {...defaultProps} sidebarOpen={true} setSidebarOpen={setSidebarOpen} />
    );
    // The backdrop is a button with aria-label "Close sidebar"
    fireEvent.click(screen.getByLabelText('Close sidebar'));
    expect(setSidebarOpen).toHaveBeenCalledWith(false);
  });

  it('renders the Sidebar component', () => {
    render(<MobileSidebarOverlay {...defaultProps} />);
    expect(screen.getByTestId('sidebar-mock')).toBeInTheDocument();
  });

  it('applies translate-x-0 when open', () => {
    const { container } = render(<MobileSidebarOverlay {...defaultProps} sidebarOpen={true} />);
    const sidebarContainer = container.querySelector('[class*="translate-x"]')!;
    expect(sidebarContainer.className).toContain('translate-x-0');
  });

  it('applies -translate-x-full when closed', () => {
    const { container } = render(<MobileSidebarOverlay {...defaultProps} sidebarOpen={false} />);
    const sidebarContainer = container.querySelector('[class*="-translate-x-full"]')!;
    expect(sidebarContainer).toBeInTheDocument();
  });
});
