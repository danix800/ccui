import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useArchives } from '@/hooks/useArchives';

import type { ArchivedMessage, ArchivedSession } from '@/hooks/useArchives';

// ============================================================================
// ArchiveSessionList - Grouped session list with project/branch hierarchy
// ============================================================================

interface GroupedSessions {
  projectName: string;
  projectPath: string;
  branches: {
    branchName: string | null;
    sessions: ArchivedSession[];
  }[];
}

function groupSessions(sessions: ArchivedSession[]): GroupedSessions[] {
  const projectMap = new Map<
    string,
    { name: string; branches: Map<string | null, ArchivedSession[]> }
  >();

  for (const session of sessions) {
    const projectPath = session.project_path;
    if (!projectMap.has(projectPath)) {
      projectMap.set(projectPath, {
        name: session.project_name || 'Unknown',
        branches: new Map(),
      });
    }
    const entry = projectMap.get(projectPath)!;
    const branch = session.branch_name;
    if (!entry.branches.has(branch)) {
      entry.branches.set(branch, []);
    }
    entry.branches.get(branch)!.push(session);
  }

  return Array.from(projectMap.entries())
    .map(([projectPath, entry]) => ({
      projectName: entry.name,
      projectPath,
      branches: Array.from(entry.branches.entries()).map(([branchName, branchSessions]) => ({
        branchName,
        sessions: branchSessions,
      })),
    }))
    .sort((a, b) => a.projectPath.localeCompare(b.projectPath));
}

export interface ArchiveSessionListHandle {
  expandAll: () => void;
  collapseAll: () => void;
}

interface ArchiveSessionListProps {
  sessions: ArchivedSession[];
  onSelect: (session: ArchivedSession) => void;
  onDelete: (sessionId: string) => void;
}

const ArchiveSessionList = React.forwardRef<ArchiveSessionListHandle, ArchiveSessionListProps>(
  ({ sessions, onSelect, onDelete }, ref) => {
    const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

    const grouped = useMemo(() => groupSessions(sessions), [sessions]);

    useEffect(() => {
      setExpandedProjects(new Set(grouped.map((g) => g.projectPath)));
    }, [grouped]);

    useImperativeHandle(
      ref,
      () => ({
        expandAll: () => setExpandedProjects(new Set(grouped.map((g) => g.projectPath))),
        collapseAll: () => setExpandedProjects(new Set()),
      }),
      [grouped]
    );

    const toggleProject = useCallback((projectPath: string) => {
      setExpandedProjects((prev) => {
        const next = new Set(prev);
        if (next.has(projectPath)) {
          next.delete(projectPath);
        } else {
          next.add(projectPath);
        }
        return next;
      });
    }, []);

    const handleDelete = useCallback(
      (e: React.MouseEvent, sessionId: string) => {
        e.stopPropagation();
        if (confirmDeleteId === sessionId) {
          onDelete(sessionId);
          setConfirmDeleteId(null);
        } else {
          setConfirmDeleteId(sessionId);
          setTimeout(() => setConfirmDeleteId(null), 3000);
        }
      },
      [confirmDeleteId, onDelete]
    );

    if (sessions.length === 0) {
      return (
        <div className="flex items-center justify-center h-full text-gray-500 dark:text-gray-400 text-sm p-8">
          No archived sessions found
        </div>
      );
    }

    return (
      <div className="space-y-1 p-2">
        {grouped.map((group) => (
          <div key={group.projectPath}>
            <button
              onClick={() => toggleProject(group.projectPath)}
              className="w-full flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
            >
              <svg
                className={`w-3 h-3 flex-shrink-0 transition-transform ${expandedProjects.has(group.projectPath) ? 'rotate-90' : ''}`}
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                  clipRule="evenodd"
                />
              </svg>
              <div className="min-w-0 flex-1 text-left">
                <div className="truncate">{group.projectPath}</div>
              </div>
              <span className="ml-auto flex-shrink-0 text-gray-400 dark:text-gray-500">
                {group.branches.reduce((acc, b) => acc + b.sessions.length, 0)}
              </span>
            </button>
            {expandedProjects.has(group.projectPath) && (
              <div className="ml-3">
                {group.branches.map((branch) => (
                  <div key={branch.branchName || '__main__'}>
                    {branch.branchName && (
                      <div className="px-2 py-1 text-xs text-gray-500 dark:text-gray-500">
                        {branch.branchName}
                      </div>
                    )}
                    {branch.sessions.map((session) => (
                      <div
                        key={session.original_session_id}
                        onClick={() => onSelect(session)}
                        className="flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer text-sm group text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs">{session.title || 'Untitled'}</div>
                          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-500">
                            <span>
                              {session.archived_at
                                ? new Date(session.archived_at).toLocaleDateString()
                                : ''}
                            </span>
                            <span>{session.message_count} msgs</span>
                          </div>
                        </div>
                        <button
                          onClick={(e) => handleDelete(e, session.original_session_id)}
                          className={`ml-2 flex-shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                            confirmDeleteId === session.original_session_id
                              ? 'text-red-500 opacity-100'
                              : 'text-gray-400 hover:text-red-500'
                          }`}
                          title={
                            confirmDeleteId === session.original_session_id
                              ? 'Click again to confirm'
                              : 'Delete permanently'
                          }
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }
);

ArchiveSessionList.displayName = 'ArchiveSessionList';

// ============================================================================
// ArchiveMessageView - Message detail view for a selected archive
// ============================================================================

interface ArchiveMessageViewProps {
  session: ArchivedSession;
  messages: ArchivedMessage[];
  isLoading: boolean;
  hasMore: boolean;
  totalCount: number;
  onLoadMore: () => void;
  onBack: () => void;
}

const ArchiveMessageView: React.FC<ArchiveMessageViewProps> = ({
  session,
  messages,
  isLoading,
  hasMore,
  totalCount,
  onLoadMore,
  onBack,
}) => {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
        <button
          onClick={onBack}
          className="p-1 rounded-md text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 19l-7-7 7-7"
            />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium text-gray-900 dark:text-white truncate">
            {session.title || 'Untitled Session'}
          </h3>
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span className="truncate">{session.project_path}</span>
            {session.branch_name && (
              <>
                <span>/</span>
                <span>{session.branch_name}</span>
              </>
            )}
            <span>{totalCount} messages</span>
            {session.model && <span>{session.model}</span>}
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`${
              msg.role === 'user'
                ? 'bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30'
                : msg.role === 'assistant'
                  ? 'bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700'
                  : 'bg-yellow-50 dark:bg-yellow-900/10 border border-yellow-100 dark:border-yellow-900/30'
            } rounded-lg px-3 py-2`}
          >
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                {msg.role || 'system'}
              </span>
              {msg.created_at && (
                <span className="text-xs text-gray-400 dark:text-gray-500">
                  {new Date(msg.created_at).toLocaleString()}
                </span>
              )}
            </div>
            <div className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words">
              {msg.content || '(empty)'}
            </div>
          </div>
        ))}
        {isLoading && (
          <div className="text-center py-4 text-gray-500 dark:text-gray-400 text-sm">
            Loading...
          </div>
        )}
        {hasMore && !isLoading && (
          <button
            onClick={onLoadMore}
            className="w-full py-2 text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
          >
            Load more messages ({messages.length} / {totalCount})
          </button>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// ArchivesView - Main archives view component
// ============================================================================

const ArchivesView: React.FC = () => {
  const listRef = useRef<ArchiveSessionListHandle>(null);
  const {
    sessions,
    total,
    sessionsHasMore,
    isLoadingMoreSessions,
    selectedSession,
    messages,
    messagesTotalCount,
    messagesHasMore,
    searchResults,
    isLoading,
    isLoadingMessages,
    searchQuery,
    setSearchQuery,
    fetchSessions,
    loadMoreSessions,
    selectSession,
    loadMoreMessages,
    search,
    deleteSession,
    clearSelection,
    clearSearch,
  } = useArchives();

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const handleSearch = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (searchQuery.trim()) {
        search(searchQuery);
      }
    },
    [searchQuery, search]
  );

  // Show message detail view
  if (selectedSession) {
    return (
      <ArchiveMessageView
        session={selectedSession}
        messages={messages}
        isLoading={isLoadingMessages}
        hasMore={messagesHasMore}
        totalCount={messagesTotalCount}
        onLoadMore={loadMoreMessages}
        onBack={clearSelection}
      />
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Search bar */}
      <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="text"
              placeholder="Search archived messages..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => listRef.current?.expandAll()}
              className="p-1.5 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded"
              title="Expand all"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m-8-8h16"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => listRef.current?.collapseAll()}
              className="p-1.5 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded"
              title="Collapse all"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 12h16" />
              </svg>
            </button>
          </div>
          {searchQuery && (
            <button
              type="button"
              onClick={clearSearch}
              className="px-3 py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </form>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center h-32 text-gray-500 dark:text-gray-400 text-sm">
            Loading...
          </div>
        ) : searchResults.length > 0 ? (
          <div className="px-4 py-3 space-y-2">
            <div className="text-xs text-gray-500 dark:text-gray-400 mb-2">
              {searchResults.length} results for &quot;{searchQuery}&quot;
            </div>
            {searchResults.map((result, idx) => (
              <div
                key={`${result.session_id}-${result.message_id}-${idx}`}
                className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                onClick={() => {
                  const session = sessions.find((s) => s.original_session_id === result.session_id);
                  if (session) selectSession(session);
                }}
              >
                <div className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                  {result.session_title || 'Untitled'} - {result.archived_at?.slice(0, 10)}
                </div>
                <div className="text-sm text-gray-800 dark:text-gray-200 line-clamp-3">
                  {result.content?.slice(0, 200)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <ArchiveSessionList
              ref={listRef}
              sessions={sessions}
              onSelect={selectSession}
              onDelete={deleteSession}
            />
            {sessions.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 text-center">
                <div className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                  Showing {sessions.length} of {total} sessions
                </div>
                {sessionsHasMore && !isLoadingMoreSessions && (
                  <button
                    onClick={() => loadMoreSessions()}
                    className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                  >
                    Load more sessions
                  </button>
                )}
                {isLoadingMoreSessions && (
                  <div className="text-sm text-gray-500 dark:text-gray-400">Loading...</div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ArchivesView;
