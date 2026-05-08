import { Link2, Plus, Search, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo';
import { Button } from '@/components/ui/button';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('LinkedSessionsPicker');

interface SearchResultSession {
  id: string;
  summary: string;
  projectPath: string;
  projectName: string;
  lastActivity: string;
  provider: string;
}

interface LinkedSessionsPickerModalProps {
  projectPath: string;
  linkedSessionIds: string[];
  onChange: (ids: string[]) => void;
  onClose: () => void;
}

export const LinkedSessionsPickerModal: React.FC<LinkedSessionsPickerModalProps> = ({
  projectPath,
  linkedSessionIds,
  onChange,
  onClose,
}) => {
  const { t } = useTranslation('sidebar');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultSession[]>([]);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const excludeIds = useMemo(() => linkedSessionIds.join(','), [linkedSessionIds]);

  const fetchSearchResults = useCallback(
    async (query: string) => {
      setSearching(true);
      try {
        const params = new URLSearchParams();
        if (query) params.set('q', query);
        if (excludeIds) params.set('excludeIds', excludeIds);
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
    [excludeIds, projectPath]
  );

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void fetchSearchResults(searchQuery);
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchQuery, fetchSearchResults]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleAdd = (sessionId: string) => {
    onChange([...linkedSessionIds, sessionId]);
    // Re-fetch to remove added session from results
    void fetchSearchResults(searchQuery);
  };

  const handleRemove = (sessionId: string) => {
    onChange(linkedSessionIds.filter((id) => id !== sessionId));
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-card border border-border rounded-xl shadow-2xl max-w-lg w-full overflow-hidden max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-border flex items-center gap-2">
          <Link2 className="w-5 h-5 text-blue-400" />
          <h3 className="text-base font-semibold text-foreground flex-1">
            {t('links.title', 'Linked Sessions')}
          </h3>
          <button
            className="w-6 h-6 rounded-md hover:bg-accent flex items-center justify-center"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Selected links */}
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-2">
              {t('links.existing', 'Selected')} ({linkedSessionIds.length})
            </div>
            {linkedSessionIds.length === 0 ? (
              <div className="text-xs text-muted-foreground py-3 text-center">
                {t('links.empty', 'No linked sessions')}
              </div>
            ) : (
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {linkedSessionIds.map((id) => (
                  <div
                    key={id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent/50 group"
                  >
                    <ClaudeLogo className="w-3 h-3 flex-shrink-0" />
                    <span className="flex-1 min-w-0 text-xs truncate text-foreground">
                      {id.slice(4, 20)}...
                    </span>
                    <button
                      className="w-5 h-5 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-red-100 dark:hover:bg-red-900/30 transition-opacity"
                      onClick={() => handleRemove(id)}
                      title={t('links.remove', 'Remove')}
                    >
                      <X className="w-3 h-3 text-red-500" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Search & add section */}
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-2">
              {t('links.add', 'Add link')}
            </div>
            <div className="relative mb-2">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder={t('links.search', 'Search sessions...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-7 pr-3 py-1.5 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                autoFocus
              />
            </div>
            <div className="max-h-48 overflow-y-auto space-y-0.5">
              {searching ? (
                <div className="py-3 flex justify-center">
                  <div className="w-4 h-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
                </div>
              ) : searchResults.length === 0 ? (
                <div className="text-xs text-muted-foreground py-2 text-center">
                  {searchQuery
                    ? t('links.noMatch', 'No matching sessions')
                    : t('links.noAvailable', 'No sessions available')}
                </div>
              ) : (
                searchResults.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent/50"
                  >
                    <ClaudeLogo className="w-3 h-3 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs truncate block text-foreground">
                        {s.summary || s.id.slice(0, 16)}
                      </span>
                      <span className="text-[10px] text-muted-foreground truncate block">
                        {s.projectName}
                      </span>
                    </div>
                    <button
                      className="w-5 h-5 rounded flex items-center justify-center hover:bg-green-100 dark:hover:bg-green-900/30"
                      onClick={() => handleAdd(s.id)}
                    >
                      <Plus className="w-3 h-3 text-green-600 dark:text-green-400" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-border">
          <Button variant="outline" className="w-full" onClick={onClose}>
            {t('links.close', 'Close')}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
};
