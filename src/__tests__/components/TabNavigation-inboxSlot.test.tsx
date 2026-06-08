import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import TabNavigation from '@/components/TabNavigation';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (s: string, fallback?: string) => fallback ?? s }),
}));

vi.mock('@/components/BookmarksPopover', () => ({ default: () => null }));
vi.mock('@/components/ClaudeLogo', () => ({ default: () => null }));
vi.mock('@/components/CodexLogo', () => ({ default: () => null }));
vi.mock('@/components/CursorLogo', () => ({ default: () => null }));
vi.mock('@/components/OpencodeLogo', () => ({ default: () => null }));
vi.mock('@/components/Tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('TabNavigation inboxSlot', () => {
  it('does NOT render the slot wrapper when inboxSlot is null', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={() => {}}
        selectedProject={{ displayName: 'p' }}
        shouldShowTasksTab={false}
        inboxSlot={null}
      />
    );
    expect(screen.queryByTestId('inbox-slot')).toBeNull();
  });

  it('renders the slot wrapper with the provided node', () => {
    render(
      <TabNavigation
        activeTab="chat"
        setActiveTab={() => {}}
        selectedProject={{ displayName: 'p' }}
        shouldShowTasksTab={false}
        inboxSlot={<span data-testid="slot-content">x</span>}
      />
    );
    expect(screen.getByTestId('inbox-slot')).toBeInTheDocument();
    expect(screen.getByTestId('slot-content')).toBeInTheDocument();
  });
});
