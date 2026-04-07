import { Search, X, Loader2, FileText, MessageSquare, AlertCircle } from 'lucide-react';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

import SearchResultItem from '@/components/SearchResultItem';
import { createLogger } from '@/utils/logger';

const log = createLogger('GlobalSearch');

interface GlobalSearchProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export interface SearchResult {
  session_id: string;
  app_session_id: string | null;
  message_id: string;
  project_path: string;
  role: string;
  snippet: string;
  created_at: string;
}

interface SearchStats {
  totalMessages: number;
  totalSessions: number;
  totalProjects: number;
}

const GlobalSearch: React.FC<GlobalSearchProps> = ({ isOpen, onClose }) => {
  const [query, setQuery] = useState<string>('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<SearchStats | null>(null);
  const [offset, setOffset] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigate = useNavigate();

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  // Handle ESC key to close modal
  useEffect(() => {
    if (!isOpen) return;

    const handleEscKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }
    };

    // Use capture phase to intercept ESC at the earliest possible moment
    document.addEventListener('keydown', handleEscKeyDown, true);

    return () => {
      document.removeEventListener('keydown', handleEscKeyDown, true);
    };
  }, [isOpen, onClose]);

  // Load stats when component mounts
  useEffect(() => {
    if (isOpen) {
      loadStats();
    }
  }, [isOpen]);

  const loadStats = async () => {
    try {
      const response = await fetch('/api/search/stats', {
        headers: {
          Authorization: `Bearer ${localStorage.getItem('auth-token')}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to load stats');
      }

      const data = await response.json();
      setStats(data);
    } catch (err) {
      log.error('failed to load search stats', { err });
    }
  };

  const performSearch = useCallback(async (searchQuery: string, searchOffset: number = 0) => {
    if (!searchQuery.trim()) {
      setResults([]);
      setHasMore(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        q: searchQuery,
        limit: '20',
        offset: String(searchOffset),
      });

      const token = localStorage.getItem('auth-token');
      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`/api/search?${params}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || errorData.error || `Search failed (${response.status})`
        );
      }

      const data = await response.json();

      if (searchOffset === 0) {
        setResults(data.results);
      } else {
        setResults((prev) => [...prev, ...data.results]);
      }

      setHasMore(data.results.length === data.limit && data.total > searchOffset + data.limit);
      setOffset(searchOffset);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Search failed';
      setError(errorMessage);
      if (searchOffset === 0) {
        setResults([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounced search
  useEffect(() => {
    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }

    searchTimeout.current = setTimeout(() => {
      performSearch(query, 0);
    }, 300);

    return () => {
      if (searchTimeout.current) {
        clearTimeout(searchTimeout.current);
      }
    };
  }, [query, performSearch]);

  const loadMore = () => {
    if (!loading && hasMore) {
      performSearch(query, offset + 20);
    }
  };

  const handleResultClick = (result: SearchResult): void => {
    // Close the search modal
    onClose?.();

    // app_session_id is resolved server-side by the search API.
    // Fall back to raw provider session_id only as a last resort.
    const sessionId = result.app_session_id || result.session_id;

    navigate(`/session/${sessionId}`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-start justify-center pt-20"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-3xl max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Header */}
        <div className="p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
              placeholder="Search messages across all sessions..."
              className="w-full pl-10 pr-10 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                       bg-white dark:bg-gray-900 text-gray-900 dark:text-white
                       focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              onClick={onClose}
              className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400
                       hover:text-gray-600 dark:hover:text-gray-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Stats */}
          {stats && (
            <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {stats.totalMessages === 0
                ? 'No messages indexed yet. Indexing is in progress...'
                : `Searching ${stats.totalMessages.toLocaleString()} messages across ${stats.totalSessions} sessions in ${stats.totalProjects} projects`}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto">
          {loading && results.length === 0 ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-12 px-4">
              <AlertCircle className="w-12 h-12 text-red-500 mb-2" />
              <p className="text-gray-600 dark:text-gray-400">{error}</p>
            </div>
          ) : results.length === 0 && query ? (
            <div className="flex flex-col items-center justify-center py-12 px-4">
              <FileText className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-2" />
              <p className="text-gray-600 dark:text-gray-400">No results found for "{query}"</p>
            </div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-4">
              <MessageSquare className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-2" />
              <p className="text-gray-600 dark:text-gray-400">Start typing to search messages</p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-gray-200 dark:divide-gray-700">
                {results.map((result, index) => (
                  <SearchResultItem
                    key={`${result.session_id}-${result.message_id}-${index}`}
                    result={result}
                    onClick={() => handleResultClick(result)}
                  />
                ))}
              </div>

              {/* Load more */}
              {hasMore && (
                <div className="p-4 text-center">
                  <button
                    onClick={loadMore}
                    disabled={loading}
                    className="px-4 py-2 text-sm text-blue-600 dark:text-blue-400 hover:bg-gray-100
                             dark:hover:bg-gray-700 rounded-lg disabled:opacity-50"
                  >
                    {loading ? (
                      <span className="flex items-center">
                        <Loader2 className="w-4 h-4 animate-spin mr-2" />
                        Loading...
                      </span>
                    ) : (
                      'Load more results'
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default GlobalSearch;
