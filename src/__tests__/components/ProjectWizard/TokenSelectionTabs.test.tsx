import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import TokenSelectionTabs from '@/components/ProjectWizard/TokenSelectionTabs';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'projectWizard.step2.storedToken': 'Stored Token',
        'projectWizard.step2.newToken': 'New Token',
        'projectWizard.step2.nonePublic': 'None (Public)',
      };
      return map[key] ?? key;
    },
  }),
}));

describe('TokenSelectionTabs', () => {
  const defaultProps = {
    tokenMode: 'stored' as const,
    setTokenMode: vi.fn(),
    setSelectedGithubToken: vi.fn(),
    setNewGithubToken: vi.fn(),
  };

  it('renders three tab buttons', () => {
    render(<TokenSelectionTabs {...defaultProps} />);
    expect(screen.getByText('Stored Token')).toBeInTheDocument();
    expect(screen.getByText('New Token')).toBeInTheDocument();
    expect(screen.getByText('None (Public)')).toBeInTheDocument();
  });

  it('calls setTokenMode("stored") when Stored Token is clicked', () => {
    const setTokenMode = vi.fn();
    render(<TokenSelectionTabs {...defaultProps} setTokenMode={setTokenMode} />);
    fireEvent.click(screen.getByText('Stored Token'));
    expect(setTokenMode).toHaveBeenCalledWith('stored');
  });

  it('calls setTokenMode("new") when New Token is clicked', () => {
    const setTokenMode = vi.fn();
    render(<TokenSelectionTabs {...defaultProps} setTokenMode={setTokenMode} />);
    fireEvent.click(screen.getByText('New Token'));
    expect(setTokenMode).toHaveBeenCalledWith('new');
  });

  it('calls setTokenMode("none") and clears tokens when None clicked', () => {
    const setTokenMode = vi.fn();
    const setSelectedGithubToken = vi.fn();
    const setNewGithubToken = vi.fn();
    render(
      <TokenSelectionTabs
        {...defaultProps}
        setTokenMode={setTokenMode}
        setSelectedGithubToken={setSelectedGithubToken}
        setNewGithubToken={setNewGithubToken}
      />
    );
    fireEvent.click(screen.getByText('None (Public)'));
    expect(setTokenMode).toHaveBeenCalledWith('none');
    expect(setSelectedGithubToken).toHaveBeenCalledWith('');
    expect(setNewGithubToken).toHaveBeenCalledWith('');
  });

  it('highlights "stored" tab with blue when tokenMode is "stored"', () => {
    const { container } = render(<TokenSelectionTabs {...defaultProps} tokenMode="stored" />);
    const buttons = container.querySelectorAll('button');
    expect(buttons[0].className).toContain('bg-blue-500');
  });

  it('highlights "new" tab with blue when tokenMode is "new"', () => {
    const { container } = render(<TokenSelectionTabs {...defaultProps} tokenMode="new" />);
    const buttons = container.querySelectorAll('button');
    expect(buttons[1].className).toContain('bg-blue-500');
  });

  it('highlights "none" tab with green when tokenMode is "none"', () => {
    const { container } = render(<TokenSelectionTabs {...defaultProps} tokenMode="none" />);
    const buttons = container.querySelectorAll('button');
    expect(buttons[2].className).toContain('bg-green-500');
  });
});
