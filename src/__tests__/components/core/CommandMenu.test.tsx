import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CommandMenu from '@/components/CommandMenu';

import type { Command } from '@/utils/commandGrouper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/hooks/useKeyboardNavigation', () => ({
  default: () => ({ current: null }),
}));

vi.mock('@/hooks/useMenuOperations', () => ({
  default: () => ({ menuPosition: { top: 100, left: 50 } }),
}));

vi.mock('@/utils/commandGrouper', () => ({
  processCommands: (commands: unknown[], _frequent: unknown[]) => ({
    groupedCommands: {
      commands: {
        default: commands,
      },
    },
    orderedNamespaces: commands.length > 0 ? ['default'] : [],
    commandsWithIndex: (commands as Array<{ name: string; namespace?: string }>).map((c, i) => ({
      ...c,
      namespace: 'default',
      globalIndex: i,
    })),
  }),
  namespaceLabels: { default: 'Default' },
  namespaceIcons: { default: '📂' },
}));

const sampleCommands: Command[] = [
  { name: '/help', description: 'Show help', namespace: 'default' },
  { name: '/clear', description: 'Clear chat', namespace: 'default' },
];

describe('CommandMenu', () => {
  it('renders nothing when isOpen=false', () => {
    const { container } = render(<CommandMenu isOpen={false} commands={sampleCommands} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the menu when isOpen=true with commands', () => {
    render(<CommandMenu isOpen={true} commands={sampleCommands} />);
    expect(screen.getByText('/help')).toBeInTheDocument();
    expect(screen.getByText('/clear')).toBeInTheDocument();
  });

  it('renders empty state message when commands is empty', () => {
    render(<CommandMenu isOpen={true} commands={[]} />);
    expect(screen.getByText('No commands available')).toBeInTheDocument();
  });

  it('calls onSelect when a command item is clicked', () => {
    const onSelect = vi.fn();
    render(<CommandMenu isOpen={true} commands={sampleCommands} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('/help'));
    expect(onSelect).toHaveBeenCalledWith(sampleCommands[0], 0, false);
  });

  it('calls onSelect with isHover=true on mouse enter', () => {
    const onSelect = vi.fn();
    render(<CommandMenu isOpen={true} commands={sampleCommands} onSelect={onSelect} />);
    fireEvent.mouseEnter(screen.getByText('/help').closest('[role="option"]')!);
    expect(onSelect).toHaveBeenCalledWith(sampleCommands[0], 0, true);
  });

  it('renders command descriptions', () => {
    render(<CommandMenu isOpen={true} commands={sampleCommands} />);
    expect(screen.getByText('Show help')).toBeInTheDocument();
    expect(screen.getByText('Clear chat')).toBeInTheDocument();
  });

  it('renders with role="listbox"', () => {
    render(<CommandMenu isOpen={true} commands={sampleCommands} />);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('marks the selected item with aria-selected="true"', () => {
    render(<CommandMenu isOpen={true} commands={sampleCommands} selectedIndex={0} />);
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('renders metadata badge when command has metadata type', () => {
    const cmdWithMeta: Command[] = [
      { name: '/tool', namespace: 'default', metadata: { type: 'built-in' } },
    ];
    render(<CommandMenu isOpen={true} commands={cmdWithMeta} />);
    expect(screen.getByText('built-in')).toBeInTheDocument();
  });
});
