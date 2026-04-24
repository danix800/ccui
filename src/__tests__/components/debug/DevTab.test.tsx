import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import DevTab from '@/components/debug/DevTab';
import { ThemeContext } from '@/contexts/useTheme';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/hooks/useProjects', () => ({
  useStarredProjects: () => ({
    starredProjects: new Set<string>(),
  }),
}));

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };

function renderDevTab(isDark = false) {
  return render(
    <ThemeContext.Provider
      value={isDark ? { isDarkMode: true, toggleDarkMode: vi.fn() } : lightTheme}
    >
      <DevTab />
    </ThemeContext.Provider>
  );
}

const mockWorktreeResponse = {
  worktrees: [
    {
      name: 'main',
      path: '/project',
      branch: 'main',
      isMain: true,
      hasLog: false,
      server: null,
      git: null,
    },
    {
      name: 'feature-test',
      path: '/project/.worktrees/feature-test',
      branch: 'feature/feature-test',
      isMain: false,
      hasLog: true,
      server: {
        running: true,
        pid: 1234,
        port: 3001,
        startedAt: '2024-01-01',
        mode: 'dev',
        clientPort: 5173,
        commitSha: null,
      },
      git: { headCommit: 'abc1234', dirty: false, startedCommit: 'abc1234', drifted: false },
    },
  ],
  currentPath: '/project',
};

describe('DevTab', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('shows loading state initially', () => {
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
    renderDevTab();
    expect(screen.getByText('debug.dev.loading')).toBeInTheDocument();
  });

  it('renders worktree table after data loads', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    // The current worktree 'main' has '* ' prefix, so full text is '* main (main)'
    // Use regex for partial match
    await waitFor(() => {
      expect(screen.getByText(/main \(main\)/)).toBeInTheDocument();
    });
  });

  it('renders all table column headers', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('debug.dev.name')).toBeInTheDocument();
      expect(screen.getByText('debug.dev.status')).toBeInTheDocument();
      expect(screen.getByText('debug.dev.backendPort')).toBeInTheDocument();
    });
  });

  it('shows running status for running worktrees', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('debug.dev.running')).toBeInTheDocument();
    });
  });

  it('renders the refresh button', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('debug.dev.refresh')).toBeInTheDocument();
    });
  });

  it('shows the title', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('debug.dev.title')).toBeInTheDocument();
    });
  });

  it('shows empty state when no worktrees', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ worktrees: [], currentPath: '/project' }),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('debug.dev.empty')).toBeInTheDocument();
    });
  });

  it('marks current worktree with asterisk', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      // The current path is '/project' which matches 'main' worktree
      expect(screen.getByText(/\* /)).toBeInTheDocument();
    });
  });

  it('shows port number for running worktree', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('3001')).toBeInTheDocument();
    });
  });

  it('shows log button for worktrees with log', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    // Trigger log fetch when toggling log
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ content: 'log content', exists: true }),
    } as Response);

    await waitFor(() => {
      // The log button (FileText icon button) should appear for 'feature-test' which has hasLog:true
      expect(screen.getByTitle('server.log')).toBeInTheDocument();
    });
  });

  it('shows git commit sha for running worktrees', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('abc1234')).toBeInTheDocument();
    });
  });

  it('calls refresh fetch when refresh button clicked', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockWorktreeResponse),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);

    renderDevTab();

    await waitFor(() => {
      expect(screen.getByText('debug.dev.refresh')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('debug.dev.refresh'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it('renders in dark mode without crashing', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ worktrees: [], currentPath: '' }),
    } as Response);

    renderDevTab(true);

    await waitFor(() => {
      expect(screen.getByText('debug.dev.empty')).toBeInTheDocument();
    });
  });
});
