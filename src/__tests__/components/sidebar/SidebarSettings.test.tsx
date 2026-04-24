import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SidebarSettings from '@/components/sidebar/SidebarSettings';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const makeProject = (name: string) => ({
  name,
  displayName: name,
  path: `/path/${name}`,
  sessionMeta: { totalCount: 0, hasMore: false },
});

describe('SidebarSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders settings button', () => {
    render(<SidebarSettings />);
    expect(screen.getAllByTestId('settings-button').length).toBeGreaterThan(0);
  });

  it('calls onShowSettings when settings button is clicked (desktop)', () => {
    const onShowSettings = vi.fn();
    render(<SidebarSettings onShowSettings={onShowSettings} />);
    // there are two buttons (mobile and desktop), click the first one
    fireEvent.click(screen.getAllByTestId('settings-button')[0]);
    expect(onShowSettings).toHaveBeenCalled();
  });

  it('shows total project count', () => {
    const projects = [makeProject('a'), makeProject('b'), makeProject('c')];
    render(<SidebarSettings projects={projects as never} />);
    // Should show "3" for total
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);
  });

  it('shows 0 active projects when no sessions are running', () => {
    const projects = [makeProject('a'), makeProject('b')];
    render(<SidebarSettings projects={projects as never} activeSessions={{}} />);
    // active projects should be 0
    const zeroes = screen.getAllByText('0');
    expect(zeroes.length).toBeGreaterThan(0);
  });

  it('shows active project count when sessions are running', () => {
    const projects = [makeProject('proj1'), makeProject('proj2')];
    const activeSessions = {
      'sess-1': { status: 'running', projectPath: '/path/proj1' },
      'sess-2': { status: 'idle', projectPath: '/path/proj2' },
    };
    render(
      <SidebarSettings projects={projects as never} activeSessions={activeSessions as never} />
    );
    // 1 running session → 1 active project
    const ones = screen.getAllByText('1');
    expect(ones.length).toBeGreaterThan(0);
  });

  it('shows running count for running + waiting_input sessions', () => {
    const projects = [makeProject('p1')];
    const activeSessions = {
      s1: { status: 'running', projectPath: '/path/p1' },
      s2: { status: 'waiting_input', projectPath: '/path/p1' },
    };
    render(
      <SidebarSettings projects={projects as never} activeSessions={activeSessions as never} />
    );
    // running count = 2
    const twos = screen.getAllByText('2');
    expect(twos.length).toBeGreaterThan(0);
  });

  it('shows 0 counts when no projects and no sessions', () => {
    render(<SidebarSettings projects={[]} activeSessions={{}} />);
    const zeroes = screen.getAllByText('0');
    expect(zeroes.length).toBeGreaterThan(0);
  });

  it('renders with no props without crashing', () => {
    expect(() => render(<SidebarSettings />)).not.toThrow();
  });
});
