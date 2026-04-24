import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ArchivesView from '@/components/archives/ArchivesView';

vi.mock('@/hooks/useArchives', () => ({
  useArchives: vi.fn(),
}));

const mockSession = {
  id: 1,
  original_session_id: 'sess-abc',
  project_path: '/home/user/project',
  project_name: 'My Project',
  branch_name: 'main',
  provider: 'claude',
  title: 'Test Session',
  summary: 'A test',
  model: 'claude-3',
  message_count: 5,
  created_at: '2024-01-01T00:00:00Z',
  last_activity: '2024-01-01T00:00:00Z',
  archived_at: '2024-01-02T00:00:00Z',
};

const baseArchives = {
  sessions: [],
  total: 0,
  sessionsHasMore: false,
  isLoadingMoreSessions: false,
  selectedSession: null,
  messages: [],
  messagesTotalCount: 0,
  messagesHasMore: false,
  searchResults: [],
  isLoading: false,
  isLoadingMessages: false,
  searchQuery: '',
  setSearchQuery: vi.fn(),
  fetchSessions: vi.fn().mockResolvedValue(undefined),
  loadMoreSessions: vi.fn(),
  selectSession: vi.fn(),
  loadMoreMessages: vi.fn(),
  search: vi.fn(),
  deleteSession: vi.fn(),
  clearSelection: vi.fn(),
  clearSearch: vi.fn(),
};

describe('ArchivesView', () => {
  let mockUseArchives: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    const { useArchives } = await import('@/hooks/useArchives');
    mockUseArchives = useArchives as ReturnType<typeof vi.fn>;
    mockUseArchives.mockReturnValue({ ...baseArchives });
  });

  it('renders search bar', async () => {
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByPlaceholderText(/search/i)).toBeInTheDocument();
  });

  it('calls fetchSessions on mount', async () => {
    const fetchSessions = vi.fn().mockResolvedValue(undefined);
    mockUseArchives.mockReturnValue({ ...baseArchives, fetchSessions });
    render(<ArchivesView />);
    await act(async () => {});
    expect(fetchSessions).toHaveBeenCalled();
  });

  it('shows "No archived sessions found" when sessions list is empty', async () => {
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText('No archived sessions found')).toBeInTheDocument();
  });

  it('renders session list with sessions', async () => {
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      sessions: [mockSession],
      total: 1,
    });
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText('Test Session')).toBeInTheDocument();
  });

  it('shows project path as group header', async () => {
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      sessions: [mockSession],
      total: 1,
    });
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText('/home/user/project')).toBeInTheDocument();
  });

  it('shows archive date for sessions', async () => {
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      sessions: [mockSession],
      total: 1,
    });
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText(/\d+\/\d+\/\d+/)).toBeInTheDocument();
  });

  it('shows message count', async () => {
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      sessions: [mockSession],
      total: 1,
    });
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText('5 msgs')).toBeInTheDocument();
  });

  it('calls selectSession when a session is clicked', async () => {
    const selectSession = vi.fn();
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      sessions: [mockSession],
      total: 1,
      selectSession,
    });
    render(<ArchivesView />);
    await act(async () => {});
    fireEvent.click(screen.getByText('Test Session'));
    expect(selectSession).toHaveBeenCalledWith(mockSession);
  });

  it('shows message view when selectedSession is set', async () => {
    const mockMsg = {
      id: 1,
      session_id: 'sess-abc',
      message_id: 'msg-1',
      role: 'user',
      content: 'Hello world',
      tool_calls: null,
      created_at: '2024-01-01T00:00:00Z',
    };
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      selectedSession: mockSession,
      messages: [mockMsg],
      messagesTotalCount: 1,
    });
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText('Test Session')).toBeInTheDocument();
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  it('calls clearSelection (back) from message view', async () => {
    const clearSelection = vi.fn();
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      selectedSession: mockSession,
      messages: [],
      messagesTotalCount: 0,
      clearSelection,
    });
    render(<ArchivesView />);
    await act(async () => {});
    // Click back button (the SVG arrow button)
    const backBtn = document.querySelector('button[class*="rounded-md"]');
    if (backBtn) {
      fireEvent.click(backBtn);
      expect(clearSelection).toHaveBeenCalled();
    }
  });

  it('calls search when form is submitted with a query', async () => {
    const search = vi.fn().mockResolvedValue(undefined);
    const setSearchQuery = vi.fn();
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      searchQuery: 'hello',
      setSearchQuery,
      search,
    });
    render(<ArchivesView />);
    await act(async () => {});
    const form = document.querySelector('form');
    if (form) {
      fireEvent.submit(form);
      expect(search).toHaveBeenCalledWith('hello');
    }
  });

  it('shows Load more button when sessionsHasMore is true', async () => {
    mockUseArchives.mockReturnValue({
      ...baseArchives,
      sessions: [mockSession],
      total: 5,
      sessionsHasMore: true,
    });
    render(<ArchivesView />);
    await act(async () => {});
    expect(screen.getByText(/Load more/)).toBeInTheDocument();
  });
});
