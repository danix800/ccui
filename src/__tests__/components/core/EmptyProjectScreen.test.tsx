import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import EmptyProjectScreen from '@/components/EmptyProjectScreen';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

describe('EmptyProjectScreen', () => {
  it('renders the main heading', () => {
    render(<EmptyProjectScreen />);
    expect(screen.getByText('mainContent.chooseProject')).toBeInTheDocument();
  });

  it('renders the description text', () => {
    render(<EmptyProjectScreen />);
    expect(screen.getByText('mainContent.selectProjectDescription')).toBeInTheDocument();
  });

  it('does not render the mobile menu button when isMobile is false', () => {
    render(<EmptyProjectScreen isMobile={false} onMenuClick={vi.fn()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders the mobile menu button when isMobile is true', () => {
    render(<EmptyProjectScreen isMobile={true} onMenuClick={vi.fn()} />);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('calls onMenuClick when the menu button is clicked on mobile', () => {
    const onClick = vi.fn();
    render(<EmptyProjectScreen isMobile={true} onMenuClick={onClick} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('renders the tip section', () => {
    const { container } = render(<EmptyProjectScreen />);
    // The tip section has a blue border box
    expect(container.querySelector('.border-blue-200')).toBeInTheDocument();
  });
});
