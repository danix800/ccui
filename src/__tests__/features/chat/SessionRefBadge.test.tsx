import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import SessionRefBadge from '@/features/chat/components/SessionRefBadge';

describe('SessionRefBadge', () => {
  it('renders project label and title', () => {
    render(
      <SessionRefBadge
        title="My session"
        projectPath="/repo/claudecodeui"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
        onNavigate={() => {}}
      />
    );
    expect(screen.getByText(/claudecodeui/)).toBeInTheDocument();
    expect(screen.getByText(/My session/)).toBeInTheDocument();
  });

  it('renders worktree label as parent/worktreeName', () => {
    render(
      <SessionRefBadge
        title="t"
        projectPath="/repo/claudecodeui/.worktrees/feat-x"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
        onNavigate={() => {}}
      />
    );
    expect(screen.getByText(/claudecodeui\/feat-x/)).toBeInTheDocument();
  });

  it('fires onNavigate with (projectPath, appSessionId) on click', () => {
    const onNavigate = vi.fn();
    render(
      <SessionRefBadge
        title="t"
        projectPath="/repo/a"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
        onNavigate={onNavigate}
      />
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onNavigate).toHaveBeenCalledWith('/repo/a', 'app-1234abcd-ffff-0000-1111-222233334444');
  });

  it('renders a non-clickable span when onNavigate is omitted', () => {
    render(
      <SessionRefBadge
        title="t"
        projectPath="/repo/a"
        appSessionId="app-1234abcd-ffff-0000-1111-222233334444"
      />
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/t/)).toBeInTheDocument();
  });
});
