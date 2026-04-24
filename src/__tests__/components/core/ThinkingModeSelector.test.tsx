import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ThinkingModeSelector from '@/components/ThinkingModeSelector';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, _opts?: object) => k }),
}));

describe('ThinkingModeSelector', () => {
  it('renders the toggle button', () => {
    render(<ThinkingModeSelector selectedMode="none" />);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('does not show the dropdown by default', () => {
    render(<ThinkingModeSelector selectedMode="none" />);
    expect(screen.queryByText('thinkingMode.selector.title')).not.toBeInTheDocument();
  });

  it('opens the dropdown when the button is clicked', () => {
    render(<ThinkingModeSelector selectedMode="none" />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('thinkingMode.selector.title')).toBeInTheDocument();
  });

  it('shows all mode options when open', () => {
    render(<ThinkingModeSelector selectedMode="none" />);
    fireEvent.click(screen.getByRole('button'));
    // Each mode has its translated name rendered via t()
    expect(screen.getByText('thinkingMode.modes.none.name')).toBeInTheDocument();
    expect(screen.getByText('thinkingMode.modes.think.name')).toBeInTheDocument();
    expect(screen.getByText('thinkingMode.modes.ultrathink.name')).toBeInTheDocument();
  });

  it('calls onModeChange when a mode is selected', () => {
    const onModeChange = vi.fn();
    render(<ThinkingModeSelector selectedMode="none" onModeChange={onModeChange} />);
    fireEvent.click(screen.getByRole('button')); // open
    // Click on "think" mode button (second button in the list)
    const modeButtons = screen.getAllByRole('button');
    // First button is the toggle, mode buttons follow
    fireEvent.click(modeButtons[2]); // think mode
    expect(onModeChange).toHaveBeenCalled();
  });

  it('closes the dropdown after mode selection', () => {
    render(<ThinkingModeSelector selectedMode="none" />);
    fireEvent.click(screen.getByRole('button')); // open
    expect(screen.getByText('thinkingMode.selector.title')).toBeInTheDocument();

    const modeButtons = screen.getAllByRole('button');
    fireEvent.click(modeButtons[1]); // pick first mode
    expect(screen.queryByText('thinkingMode.selector.title')).not.toBeInTheDocument();
  });

  it('calls onClose when the X button is clicked', () => {
    const onClose = vi.fn();
    render(<ThinkingModeSelector selectedMode="none" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button')); // open

    // The X button is the last button in the header
    const buttons = screen.getAllByRole('button');
    const _xButton = buttons.find((b) => b.querySelector('svg'));
    // Just close via the X
    const closeBtn = buttons[1]; // second button = X in header
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
  });

  it('marks the selected mode as active', () => {
    render(<ThinkingModeSelector selectedMode="think" />);
    fireEvent.click(screen.getByRole('button')); // open
    expect(screen.getByText('thinkingMode.selector.active')).toBeInTheDocument();
  });

  it('applies the className prop', () => {
    const { container } = render(<ThinkingModeSelector selectedMode="none" className="my-class" />);
    expect(container.firstChild).toHaveClass('my-class');
  });
});
