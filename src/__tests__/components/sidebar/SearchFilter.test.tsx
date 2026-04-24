import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SearchFilter from '@/components/sidebar/SearchFilter';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('SearchFilter', () => {
  const defaultProps = {
    searchFilter: '',
    onSearchChange: vi.fn(),
    providerFilter: 'all' as const,
    onProviderFilterChange: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the search input', () => {
    render(<SearchFilter {...defaultProps} />);
    expect(screen.getByPlaceholderText('projects.searchPlaceholder')).toBeInTheDocument();
  });

  it('calls onSearchChange when user types', () => {
    const onSearchChange = vi.fn();
    render(<SearchFilter {...defaultProps} onSearchChange={onSearchChange} />);
    fireEvent.change(screen.getByPlaceholderText('projects.searchPlaceholder'), {
      target: { value: 'hello' },
    });
    expect(onSearchChange).toHaveBeenCalledWith('hello');
  });

  it('shows clear button when searchFilter is non-empty', () => {
    render(<SearchFilter {...defaultProps} searchFilter="test" />);
    // X icon button should be present
    const clearBtn = document.querySelector('button[class*="right"]') as HTMLButtonElement;
    expect(clearBtn).toBeInTheDocument();
  });

  it('does not show clear button when searchFilter is empty', () => {
    const { container } = render(<SearchFilter {...defaultProps} searchFilter="" />);
    // There should be only the dropdown button, not an X clear button inside the search area
    const inputContainer = container.querySelector('.relative.flex-1');
    const buttons = inputContainer?.querySelectorAll('button');
    expect(buttons?.length).toBe(0);
  });

  it('calls onSearchChange with empty string when clear button is clicked', () => {
    const onSearchChange = vi.fn();
    render(<SearchFilter {...defaultProps} searchFilter="abc" onSearchChange={onSearchChange} />);
    // Find the clear button (X inside the input container)
    const clearBtn = document.querySelector('.relative.flex-1 button') as HTMLButtonElement;
    fireEvent.click(clearBtn);
    expect(onSearchChange).toHaveBeenCalledWith('');
  });

  describe('ProviderDropdown', () => {
    it('shows the current provider label', () => {
      render(<SearchFilter {...defaultProps} providerFilter="claude" />);
      expect(screen.getByText('Claude')).toBeInTheDocument();
    });

    it('shows All when providerFilter is all', () => {
      render(<SearchFilter {...defaultProps} providerFilter="all" />);
      expect(screen.getByText('All')).toBeInTheDocument();
    });

    it('opens the dropdown when dropdown button is clicked', () => {
      render(<SearchFilter {...defaultProps} />);
      const dropdownBtn = screen.getByText('All').closest('button')!;
      fireEvent.click(dropdownBtn);
      expect(screen.getByText('Claude')).toBeInTheDocument();
      expect(screen.getByText('Cursor')).toBeInTheDocument();
      expect(screen.getByText('Codex')).toBeInTheDocument();
      expect(screen.getByText('Opencode')).toBeInTheDocument();
    });

    it('calls onProviderFilterChange when a provider is selected', () => {
      const onProviderFilterChange = vi.fn();
      render(<SearchFilter {...defaultProps} onProviderFilterChange={onProviderFilterChange} />);
      fireEvent.click(screen.getByText('All').closest('button')!);
      fireEvent.click(screen.getAllByText('Claude')[0]);
      expect(onProviderFilterChange).toHaveBeenCalledWith('claude');
    });

    it('closes dropdown after selecting a provider', () => {
      render(<SearchFilter {...defaultProps} />);
      fireEvent.click(screen.getByText('All').closest('button')!);
      // All options visible
      expect(screen.getByText('Cursor')).toBeInTheDocument();
      fireEvent.click(screen.getAllByText('Claude')[0]);
      // Dropdown closed - Cursor no longer in DOM as dropdown option
      expect(screen.queryByText('Cursor')).not.toBeInTheDocument();
    });

    it('closes dropdown when clicking outside', () => {
      render(<SearchFilter {...defaultProps} />);
      fireEvent.click(screen.getByText('All').closest('button')!);
      expect(screen.getByText('Cursor')).toBeInTheDocument();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByText('Cursor')).not.toBeInTheDocument();
    });
  });
});
