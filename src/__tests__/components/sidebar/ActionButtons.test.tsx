import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ActionButtons from '@/components/sidebar/ActionButtons';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

describe('ActionButtons', () => {
  const defaultProps = {
    setIsRefreshing: vi.fn(),
    setShowNewProject: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when isLoading is true', () => {
    const { container } = render(<ActionButtons {...defaultProps} isLoading />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when isMobile is true', () => {
    const { container } = render(<ActionButtons {...defaultProps} isMobile />);
    expect(container.firstChild).toBeNull();
  });

  it('renders buttons when not loading and not mobile', () => {
    render(<ActionButtons {...defaultProps} />);
    expect(screen.getByTitle('tooltips.createProject')).toBeInTheDocument();
    expect(screen.getByTitle('tooltips.refresh')).toBeInTheDocument();
    expect(screen.getByTitle('Expand all')).toBeInTheDocument();
    expect(screen.getByTitle('Collapse all')).toBeInTheDocument();
  });

  it('calls setShowNewProject(true) when New Project button is clicked', () => {
    const setShowNewProject = vi.fn();
    render(<ActionButtons {...defaultProps} setShowNewProject={setShowNewProject} />);
    fireEvent.click(screen.getByTitle('tooltips.createProject'));
    expect(setShowNewProject).toHaveBeenCalledWith(true);
  });

  it('calls onRefresh and manages isRefreshing when refresh button is clicked', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const setIsRefreshing = vi.fn();
    render(
      <ActionButtons {...defaultProps} onRefresh={onRefresh} setIsRefreshing={setIsRefreshing} />
    );
    fireEvent.click(screen.getByTitle('tooltips.refresh'));
    expect(setIsRefreshing).toHaveBeenCalledWith(true);
    await waitFor(() => {
      expect(setIsRefreshing).toHaveBeenCalledWith(false);
    });
  });

  it('disables refresh button when isRefreshing is true', () => {
    render(<ActionButtons {...defaultProps} isRefreshing />);
    const refreshBtn = screen.getByTitle('tooltips.refresh');
    expect(refreshBtn).toBeDisabled();
  });

  it('calls onExpandAll when expand button is clicked', () => {
    const onExpandAll = vi.fn();
    render(<ActionButtons {...defaultProps} onExpandAll={onExpandAll} />);
    fireEvent.click(screen.getByTitle('Expand all'));
    expect(onExpandAll).toHaveBeenCalled();
  });

  it('calls onCollapseAll when collapse button is clicked', () => {
    const onCollapseAll = vi.fn();
    render(<ActionButtons {...defaultProps} onCollapseAll={onCollapseAll} />);
    fireEvent.click(screen.getByTitle('Collapse all'));
    expect(onCollapseAll).toHaveBeenCalled();
  });

  it('does not throw when onRefresh is undefined', async () => {
    const setIsRefreshing = vi.fn();
    render(<ActionButtons {...defaultProps} setIsRefreshing={setIsRefreshing} />);
    fireEvent.click(screen.getByTitle('tooltips.refresh'));
    await waitFor(() => {
      expect(setIsRefreshing).toHaveBeenCalledWith(false);
    });
  });
});
