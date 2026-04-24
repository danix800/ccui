import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ListenersTab from '@/components/debug/ListenersTab';
import { ThemeContext } from '@/contexts/useTheme';

import type { EventListenerStats } from '@/hooks/useMemoryDebug';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && Object.keys(opts).length > 0) {
        return `${key}:${JSON.stringify(opts)}`;
      }
      return key;
    },
  }),
}));

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };
const darkTheme = { isDarkMode: true, toggleDarkMode: vi.fn() };

const mockStats: EventListenerStats = {
  process: {
    totalListeners: 5,
    maxListeners: 10,
    events: {
      uncaughtException: 2,
      unhandledRejection: 3,
    },
  },
  websocketServer: {
    totalListeners: 2,
    connectedClients: 2,
    events: {
      connection: 1,
      close: 1,
    },
  },
  ptySessions: {
    activeCount: 1,
    sessions: [{ key: 'session-1', status: 'running', hasWebSocket: true }],
  },
  defaultMaxListeners: 11,
};

const defaultProps = {
  stats: null as EventListenerStats | null,
  loading: false,
  onRefresh: vi.fn(),
};

function renderWithTheme(
  props: { stats: EventListenerStats | null; loading: boolean; onRefresh: () => void },
  isDark = false
) {
  return render(
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <ListenersTab {...props} />
    </ThemeContext.Provider>
  );
}

describe('ListenersTab', () => {
  it('renders loading state when stats is null', () => {
    renderWithTheme(defaultProps);
    expect(screen.getByText('debug.listeners.loading')).toBeInTheDocument();
  });

  it('calls onRefresh when component mounts and stats is null', () => {
    const onRefresh = vi.fn();
    renderWithTheme({ ...defaultProps, onRefresh });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not call onRefresh on mount when stats is already provided', () => {
    const onRefresh = vi.fn();
    renderWithTheme({ ...defaultProps, stats: mockStats, onRefresh });
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('renders refresh button', () => {
    renderWithTheme(defaultProps);
    expect(screen.getByText('debug.listeners.refresh')).toBeInTheDocument();
  });

  it('calls onRefresh when refresh button is clicked', () => {
    const onRefresh = vi.fn();
    renderWithTheme({ ...defaultProps, stats: mockStats, onRefresh });
    fireEvent.click(screen.getByText('debug.listeners.refresh'));
    expect(onRefresh).toHaveBeenCalled();
  });

  it('disables refresh button when loading is true', () => {
    renderWithTheme({ ...defaultProps, loading: true });
    const button = screen.getByText('debug.listeners.refresh').closest('button');
    expect(button).toBeDisabled();
  });

  it('renders process events when stats is provided', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText('uncaughtException')).toBeInTheDocument();
    expect(screen.getByText('unhandledRejection')).toBeInTheDocument();
  });

  it('renders process event counts', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders websocket server section when available', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText('connection')).toBeInTheDocument();
  });

  it('renders pty session info when available', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText('session-1')).toBeInTheDocument();
  });

  it('shows "(ws)" next to running session with websocket', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText('running (ws)')).toBeInTheDocument();
  });

  it('shows warning when total listeners exceed max listeners', () => {
    const exceedingStats: EventListenerStats = {
      ...mockStats,
      process: {
        totalListeners: 15,
        maxListeners: 10,
        events: { test: 15 },
      },
    };
    renderWithTheme({ ...defaultProps, stats: exceedingStats });
    expect(screen.getByText(/debug\.listeners\.exceedMax/)).toBeInTheDocument();
  });

  it('does not show warning when total listeners are within max', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.queryByText(/debug\.listeners\.exceedMax/)).not.toBeInTheDocument();
  });

  it('shows defaultMaxListeners value', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText(/defaultMaxListeners = 11/)).toBeInTheDocument();
  });

  it('shows "no active sessions" when pty sessions is empty', () => {
    const noSessionsStats: EventListenerStats = {
      ...mockStats,
      ptySessions: { activeCount: 0, sessions: [] },
    };
    renderWithTheme({ ...defaultProps, stats: noSessionsStats });
    expect(screen.getByText('debug.listeners.noActiveSessions')).toBeInTheDocument();
  });

  it('renders in dark mode without crashing', () => {
    renderWithTheme(defaultProps, true);
    expect(screen.getByText('debug.listeners.refresh')).toBeInTheDocument();
  });

  it('renders the title', () => {
    renderWithTheme({ ...defaultProps, stats: mockStats });
    expect(screen.getByText('debug.listeners.title')).toBeInTheDocument();
  });
});
