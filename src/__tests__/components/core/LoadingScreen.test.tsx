import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import LoadingScreen from '@/components/LoadingScreen';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

describe('LoadingScreen', () => {
  it('renders a loading heading', () => {
    render(<LoadingScreen />);
    expect(screen.getByText('mainContent.loading')).toBeInTheDocument();
  });

  it('renders the workspace setup message', () => {
    render(<LoadingScreen />);
    expect(screen.getByText('mainContent.settingUpWorkspace')).toBeInTheDocument();
  });

  it('does not show the menu button when isMobile is false', () => {
    render(<LoadingScreen isMobile={false} onMenuClick={vi.fn()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the menu button when isMobile is true', () => {
    render(<LoadingScreen isMobile={true} onMenuClick={vi.fn()} />);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('calls onMenuClick when the menu button is clicked', () => {
    const onClick = vi.fn();
    render(<LoadingScreen isMobile={true} onMenuClick={onClick} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('renders the spinning indicator element', () => {
    const { container } = render(<LoadingScreen />);
    // The spinner div has border-t-blue-500
    const spinner = container.querySelector('.border-t-blue-500');
    expect(spinner).toBeInTheDocument();
  });
});
