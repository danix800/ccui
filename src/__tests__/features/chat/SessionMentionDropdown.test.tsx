import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import SessionMentionDropdown from '@/features/chat/components/ChatInput/SessionMentionDropdown';

import type { SessionPickerItem } from '@/hooks/useSessionMentions';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) => {
      if (key === 'fileTree.justNow') return '刚刚';
      if (key === 'fileTree.minAgo') return `${opts?.count}分钟前`;
      if (key === 'fileTree.hoursAgo') return `${opts?.count}小时前`;
      if (key === 'fileTree.daysAgo') return `${opts?.count}天前`;
      return key;
    },
  }),
}));

const session = (overrides: Partial<SessionPickerItem> = {}): SessionPickerItem => ({
  id: 'app-1234abcd-ffff-0000-1111-222233334444',
  summary: '看 pge v2 剩一些 backlog',
  projectPath: '/Users/me/projects/claudecodeui',
  projectName: 'claudecodeui',
  lastActivity: new Date().toISOString(),
  provider: 'claude',
  lastUserMessage: '看 pge v2 剩一些 backlog,主要还需要做哪些事',
  branch: 'main',
  ...overrides,
});

describe('SessionMentionDropdown', () => {
  it('renders empty state when no sessions', () => {
    render(
      <SessionMentionDropdown
        sessions={[]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/无匹配会话|No matching sessions/i)).toBeInTheDocument();
  });

  it('shows lastUserMessage as title when present', () => {
    render(
      <SessionMentionDropdown
        sessions={[session()]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/主要还需要做哪些事/)).toBeInTheDocument();
  });

  it('falls back to summary when no lastUserMessage', () => {
    render(
      <SessionMentionDropdown
        sessions={[session({ lastUserMessage: null, summary: 'fallback summary' })]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText('fallback summary')).toBeInTheDocument();
  });

  it('renders worktree project label as parent/worktreeName', () => {
    const s = session({
      projectPath: '/Users/me/projects/claudecodeui/.worktrees/feat-x',
    });
    render(
      <SessionMentionDropdown
        sessions={[s]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/claudecodeui\/feat-x/)).toBeInTheDocument();
  });

  it('renders branch when present', () => {
    render(
      <SessionMentionDropdown
        sessions={[session({ branch: 'feature/x' })]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText(/feature\/x/)).toBeInTheDocument();
  });

  it('hides branch segment when branch is null', () => {
    render(
      <SessionMentionDropdown
        sessions={[session({ branch: null })]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    // No "·" between project label and time when branch missing
    expect(screen.queryByText(/main|feature\/x/)).not.toBeInTheDocument();
  });

  it('renders short app-id', () => {
    render(
      <SessionMentionDropdown
        sessions={[session()]}
        selectedIndex={-1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    expect(screen.getByText('app-1234abcd')).toBeInTheDocument();
  });

  it('fires onSelect on click', () => {
    const onSelect = vi.fn();
    const s = session();
    render(
      <SessionMentionDropdown
        sessions={[s]}
        selectedIndex={-1}
        onSelect={onSelect}
        onHover={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /看 pge|主要还需要做哪些事/ }));
    expect(onSelect).toHaveBeenCalledWith(s);
  });

  it('applies highlighted style when selectedIndex matches', () => {
    const { container } = render(
      <SessionMentionDropdown
        sessions={[session(), session({ id: 'app-other-id-here-aaaa-bbbb-cccccccc' })]}
        selectedIndex={1}
        onSelect={() => {}}
        onHover={() => {}}
      />
    );
    const items = container.querySelectorAll('[data-session-item]');
    expect(items[1].getAttribute('data-selected')).toBe('true');
    expect(items[0].getAttribute('data-selected')).toBe('false');
  });
});
