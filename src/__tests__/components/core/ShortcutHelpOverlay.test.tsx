import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ShortcutHelpOverlay from '@/components/ShortcutHelpOverlay';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/hooks/useKeyboardShortcutConfig', () => ({
  useKeyboardShortcutConfig: () => ({
    shortcuts: [
      { action: 'toggleSearch', group: 'fab', config: { key: 'k', meta: true } },
      { action: 'toggleSidebar', group: 'sidebar', config: { key: 's', meta: false } },
    ],
  }),
  shortcutConfigToSymbol: (config: { key: string; meta?: boolean }) =>
    config.meta ? `⌘${config.key}` : config.key,
}));

function dispatchToggle() {
  window.dispatchEvent(new Event('toggle-shortcut-help'));
}

describe('ShortcutHelpOverlay', () => {
  it('renders nothing when not visible', () => {
    const { container } = render(<ShortcutHelpOverlay />);
    expect(container.firstChild).toBeNull();
  });

  it('shows the overlay when toggle-shortcut-help event fires', async () => {
    render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    expect(screen.getByText('shortcuts.helpOverlay.title')).toBeInTheDocument();
  });

  it('hides the overlay when toggle-shortcut-help fires again', async () => {
    render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    expect(screen.getByText('shortcuts.helpOverlay.title')).toBeInTheDocument();

    await act(async () => {
      dispatchToggle();
    });
    expect(screen.queryByText('shortcuts.helpOverlay.title')).not.toBeInTheDocument();
  });

  it('closes when the X button is clicked', async () => {
    render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    const closeBtn = screen.getByRole('button');
    await act(async () => {
      fireEvent.click(closeBtn);
    });
    expect(screen.queryByText('shortcuts.helpOverlay.title')).not.toBeInTheDocument();
  });

  it('closes when the backdrop is clicked', async () => {
    const { container } = render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    // The overlay backdrop is the first (outermost) fixed div
    const backdrop = container.querySelector('.fixed');
    await act(async () => {
      fireEvent.click(backdrop!);
    });
    expect(screen.queryByText('shortcuts.helpOverlay.title')).not.toBeInTheDocument();
  });

  it('closes when Escape is pressed', async () => {
    render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByText('shortcuts.helpOverlay.title')).not.toBeInTheDocument();
  });

  it('displays shortcut actions', async () => {
    render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    expect(screen.getByText('shortcuts.actions.toggleSearch')).toBeInTheDocument();
  });

  it('renders keyboard symbols', async () => {
    render(<ShortcutHelpOverlay />);
    await act(async () => {
      dispatchToggle();
    });
    expect(screen.getByText('⌘k')).toBeInTheDocument();
  });
});
