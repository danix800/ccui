import { Link2, Plus, Search, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import ReactDOM from 'react-dom';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useSessionLinks } from '@/hooks/useSessionLinks';
import { cn } from '@/utils/twUtils';

import type { SessionLink } from '@/hooks/useSessionLinks';
import type { SessionListItem } from '@shared/models';

interface SessionLinksModalProps {
  session: SessionListItem;
  allSessions: SessionListItem[];
  onClose: () => void;
  onSessionClick: (session: SessionListItem) => void;
  onLinkCountChange?: (delta: number) => void;
}

function getLinkTypeBadge(
  linkType: string,
  t: (key: string) => string
): { label: string; className: string } {
  if (linkType === 'parent_child') {
    return {
      label: t('links.typeParentChild'),
      className: 'border-violet-400 text-violet-400',
    };
  }
  if (linkType === 'send_message') {
    return {
      label: t('links.typeSendMessage'),
      className: 'border-blue-400 text-blue-400',
    };
  }
  return {
    label: t('links.typeManual'),
    className: 'border-gray-400 text-gray-400',
  };
}

const SessionLinksModal: React.FC<SessionLinksModalProps> = ({
  session,
  allSessions,
  onClose,
  onSessionClick,
  onLinkCountChange,
}) => {
  const { t } = useTranslation('sidebar');
  const { links, loading, createLink, removeLink } = useSessionLinks(session.id);
  const [searchQuery, setSearchQuery] = useState('');

  const linkedIds = useMemo(() => new Set(links.map((l) => l.linkedSessionId)), [links]);

  const filteredSessions = useMemo(() => {
    return allSessions.filter((s) => {
      if (s.id === session.id) return false;
      if (linkedIds.has(s.id)) return false;
      if (!searchQuery) return true;
      return s.summary.toLowerCase().includes(searchQuery.toLowerCase());
    });
  }, [allSessions, session.id, linkedIds, searchQuery]);

  const handleCreate = async (targetId: string) => {
    await createLink(targetId);
    onLinkCountChange?.(1);
  };

  const handleRemove = async (targetId: string) => {
    await removeLink(targetId);
    onLinkCountChange?.(-1);
  };

  const handleClickLinkedSession = (link: SessionLink) => {
    const target = allSessions.find((s) => s.id === link.linkedSessionId);
    if (target) {
      onClose();
      onSessionClick(target);
    }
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
          <Link2 className="w-5 h-5 text-violet-400" />
          <h3 className="text-base font-semibold text-foreground flex-1">{t('links.title')}</h3>
          <button
            className="w-6 h-6 rounded-md hover:bg-accent flex items-center justify-center"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Existing links */}
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-2">
              {t('links.existing')} ({links.length})
            </div>
            {loading ? (
              <div className="py-4 flex justify-center">
                <div className="w-5 h-5 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
              </div>
            ) : links.length === 0 ? (
              <div className="text-xs text-muted-foreground py-3 text-center">
                {t('links.empty')}
              </div>
            ) : (
              <div className="space-y-1">
                {links.map((link) => {
                  const badge = getLinkTypeBadge(link.linkType, t);
                  return (
                    <div
                      key={link.linkedSessionId}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent/50 group"
                    >
                      <ClaudeLogo className="w-3 h-3 flex-shrink-0" />
                      <button
                        className="flex-1 min-w-0 text-left"
                        onClick={() => handleClickLinkedSession(link)}
                      >
                        <span className="text-xs truncate block text-foreground">
                          {link.summary || link.linkedSessionId.slice(0, 16)}
                        </span>
                      </button>
                      <Badge
                        variant="outline"
                        className={cn('text-[9px] px-1 py-0 h-3.5', badge.className)}
                      >
                        {badge.label}
                      </Badge>
                      <button
                        className="w-5 h-5 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-red-100 dark:hover:bg-red-900/30 transition-opacity"
                        onClick={() => handleRemove(link.linkedSessionId)}
                        title={t('links.remove')}
                      >
                        <X className="w-3 h-3 text-red-500" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add link section */}
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-2">{t('links.add')}</div>
            <div className="relative mb-2">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder={t('links.search')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-7 pr-3 py-1.5 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="max-h-48 overflow-y-auto space-y-0.5">
              {filteredSessions.length === 0 ? (
                <div className="text-xs text-muted-foreground py-2 text-center">
                  {searchQuery ? t('links.noMatch') : t('links.noAvailable')}
                </div>
              ) : (
                filteredSessions.slice(0, 20).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent/50"
                  >
                    <ClaudeLogo className="w-3 h-3 flex-shrink-0" />
                    <span className="flex-1 min-w-0 text-xs truncate text-foreground">
                      {s.summary || 'New Session'}
                    </span>
                    <button
                      className="w-5 h-5 rounded flex items-center justify-center hover:bg-green-100 dark:hover:bg-green-900/30"
                      onClick={() => handleCreate(s.id)}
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
            {t('links.close')}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SessionLinksModal;
