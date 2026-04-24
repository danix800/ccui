import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SidebarHeader from '@/components/sidebar/SidebarHeader';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/hooks/useVersionInfo', () => ({
  useVersionInfo: vi.fn(() => ({ versionInfo: null, error: null })),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('SidebarHeader', () => {
  const defaultProps = {
    setIsRefreshing: vi.fn(),
    setShowNewProject: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    // Reset to null version info by default
    const { useVersionInfo } = await import('@/hooks/useVersionInfo');
    vi.mocked(useVersionInfo).mockReturnValue({
      versionInfo: null,
      error: null,
    });
  });

  it('renders the app title', () => {
    render(<SidebarHeader {...defaultProps} />);
    expect(screen.getAllByText('app.title').length).toBeGreaterThan(0);
  });

  it('renders subtitle when no version info', () => {
    render(<SidebarHeader {...defaultProps} />);
    // subtitle shown on desktop when no version text
    expect(screen.getAllByText('app.subtitle').length).toBeGreaterThan(0);
  });

  it('renders toggle sidebar button when onToggleSidebar is provided', () => {
    const onToggleSidebar = vi.fn();
    render(<SidebarHeader {...defaultProps} onToggleSidebar={onToggleSidebar} />);
    const btn = screen.getByTitle('tooltips.hideSidebar');
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onToggleSidebar).toHaveBeenCalled();
  });

  it('does not render toggle sidebar button when onToggleSidebar is not provided', () => {
    render(<SidebarHeader {...defaultProps} />);
    expect(screen.queryByTitle('tooltips.hideSidebar')).not.toBeInTheDocument();
  });

  it('renders version text for clean repo', async () => {
    const { useVersionInfo } = await import('@/hooks/useVersionInfo');
    vi.mocked(useVersionInfo).mockReturnValue({
      versionInfo: {
        branch: 'main',
        headCommit: 'abc1234',
        startedCommit: 'abc1234',
        dirty: false,
        drifted: false,
      },
      error: null,
    });
    render(<SidebarHeader {...defaultProps} />);
    expect(screen.getAllByText('main:abc1234').length).toBeGreaterThan(0);
  });

  it('renders dirty version text in red', async () => {
    const { useVersionInfo } = await import('@/hooks/useVersionInfo');
    vi.mocked(useVersionInfo).mockReturnValue({
      versionInfo: {
        branch: 'feature',
        headCommit: 'def5678',
        startedCommit: 'def5678',
        dirty: true,
        drifted: false,
      },
      error: null,
    });
    render(<SidebarHeader {...defaultProps} />);
    expect(screen.getAllByText('feature:def5678*').length).toBeGreaterThan(0);
  });

  it('renders drifted version text', async () => {
    const { useVersionInfo } = await import('@/hooks/useVersionInfo');
    vi.mocked(useVersionInfo).mockReturnValue({
      versionInfo: {
        branch: 'main',
        startedCommit: 'abc',
        headCommit: 'xyz',
        dirty: false,
        drifted: true,
      },
      error: null,
    });
    render(<SidebarHeader {...defaultProps} />);
    expect(screen.getAllByText('main:abc:xyz').length).toBeGreaterThan(0);
  });

  it('renders both desktop and mobile headers', () => {
    const { container } = render(<SidebarHeader {...defaultProps} />);
    // desktop: hidden md:flex, mobile: md:hidden
    const desktopHeader = container.querySelector('.hidden.md\\:flex');
    const mobileHeader = container.querySelector('.md\\:hidden');
    expect(desktopHeader).toBeInTheDocument();
    expect(mobileHeader).toBeInTheDocument();
  });

  it('applies PWA padding style when isPWA and isMobile', () => {
    const { container } = render(<SidebarHeader {...defaultProps} isPWA={true} isMobile={true} />);
    // Find the inner div of the mobile header that has the padding style
    const divWithPadding = Array.from(container.querySelectorAll('div')).find(
      (el) => (el as HTMLElement).style.paddingTop === '16px'
    );
    expect(divWithPadding).toBeTruthy();
  });
});
