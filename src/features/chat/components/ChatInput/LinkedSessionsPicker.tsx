import { Link2, Search, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { cn } from '@/utils/twUtils';

const log = createLogger('LinkedSessionsPicker');

interface SearchResultSession {
  id: string;
  summary: string;
  projectPath: string;
  projectName: string;
  lastActivity: string;
  provider: string;
}

interface LinkedSessionsPickerProps {
  projectPath: string;
  linkedSessionIds: string[];
  onChange: (ids: string[]) => void;
}

export function LinkedSessionsPicker({
  projectPath,
  linkedSessionIds,
  onChange,
}: LinkedSessionsPickerProps) {
  const { t } = useTranslation('chat');
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultSession[]>([]);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const fetchSearchResults = useCallback(
    async (query: string) => {
      setSearching(true);
      try {
        const params = new URLSearchParams();
        if (query) params.set('q', query);
        if (linkedSessionIds.length > 0) params.set('excludeIds', linkedSessionIds.join(','));
        params.set('projectPath', projectPath);
        const resp = await authenticatedFetch(
          `/api/internal/knowledge/session-links/search?${params.toString()}`
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            success: boolean;
            sessions: SearchResultSession[];
          };
          setSearchResults(data.sessions ?? []);
        }
      } catch (err) {
        log.error('Search sessions error', { err });
      } finally {
        setSearching(false);
      }
    },
    [linkedSessionIds, projectPath]
  );

  // Debounced search
  useEffect(() => {
    if (!isOpen) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void fetchSearchResults(searchQuery);
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchQuery, fetchSearchResults, isOpen]);

  // Close popover on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const handleAdd = (sessionId: string) => {
    onChange([...linkedSessionIds, sessionId]);
  };

  const handleRemove = (sessionId: string) => {
    onChange(linkedSessionIds.filter((id) => id !== sessionId));
  };

  return (
    <div className="relative inline-flex items-center gap-1 flex-wrap">
      {linkedSessionIds.map((id) => (
        <span
          key={id}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700"
        >
          <Link2 className="w-3 h-3" />
          <span className="max-w-[80px] truncate">{id.slice(4, 12)}</span>
          <button
            type="button"
            onClick={() => handleRemove(id)}
            className="ml-0.5 hover:text-red-500 transition-colors"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs transition-colors',
          'text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400',
          'border border-dashed border-gray-300 dark:border-gray-600 hover:border-blue-400 dark:hover:border-blue-500'
        )}
      >
        <Link2 className="w-3 h-3" />
        {t('linkedSessions.addButton', '+ Link Sessions')}
      </button>

      {isOpen && (
        <div
          ref={popoverRef}
          className="absolute bottom-full left-0 mb-2 w-80 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-50 overflow-hidden"
        >
          <div className="p-2 border-b border-gray-200 dark:border-gray-700">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('linkedSessions.searchPlaceholder', 'Search sessions...')}
                className="w-full pl-7 pr-2 py-1.5 text-sm bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-600 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 text-gray-900 dark:text-gray-100 placeholder-gray-400"
              />
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto">
            {searching && (
              <div className="px-3 py-2 text-xs text-gray-400 text-center">
                {t('linkedSessions.searching', 'Searching...')}
              </div>
            )}
            {!searching && searchResults.length === 0 && (
              <div className="px-3 py-2 text-xs text-gray-400 text-center">
                {t('linkedSessions.noResults', 'No sessions found')}
              </div>
            )}
            {searchResults.map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => handleAdd(session.id)}
                className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-start gap-2 transition-colors"
              >
                <Link2 className="w-3.5 h-3.5 mt-0.5 text-gray-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-gray-800 dark:text-gray-200 truncate">
                    {session.summary || session.id.slice(0, 16)}
                  </div>
                  <div className="text-[10px] text-gray-400 truncate">{session.projectName}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
