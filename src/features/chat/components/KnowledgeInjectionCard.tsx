import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ContentPopover } from '@/features/chat/components/KnowledgeRefBadge';

import type { KnowledgeEntry } from '@/hooks/useKnowledge';

const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

interface KnowledgeInjectionCardProps {
  entries: KnowledgeEntry[];
  feedbackLoading: Record<string, boolean>;
  onFeedback: (entryId: string, rating: 'good' | 'poor') => void;
  i18nPrefix?: string;
  forQueryKnowledge?: boolean;
}

export const KnowledgeInjectionCard: React.FC<KnowledgeInjectionCardProps> = ({
  entries,
  feedbackLoading,
  onFeedback,
  i18nPrefix = 'memory.injection',
  forQueryKnowledge: forQuery = false,
}) => {
  const { t } = useTranslation('chat');
  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem('expandKnowledge') === 'true';
    } catch {
      return false;
    }
  });

  if (entries.length === 0) return null;

  if (!expanded) {
    return (
      <div className={forQuery ? 'my-4' : 'mx-4 my-4'}>
        <button
          onClick={() => setExpanded(true)}
          className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
        >
          <BookOpen className="w-4 h-4" />
          <span>
            {t(`${i18nPrefix}.collapsedSummary`, {
              count: entries.length,
            })}
          </span>
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div className={forQuery ? 'my-4' : 'mx-4 my-4'}>
      <div className="border border-blue-200 dark:border-blue-800 rounded-lg bg-blue-50/50 dark:bg-blue-950/30">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-blue-200/50 dark:border-blue-800/50">
          <div className="flex items-center gap-2 text-sm font-medium text-blue-700 dark:text-blue-300">
            <BookOpen className="w-4 h-4" />
            {t(`${i18nPrefix}.title`, { count: entries.length })}
          </div>
          <button
            onClick={() => setExpanded(false)}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>

        {/* Entries — all shown, no pagination */}
        <div className="divide-y divide-blue-100 dark:divide-blue-900/50">
          {entries.map((entry, index) => (
            <InjectionEntryRow
              key={entry.id}
              index={index + 1}
              entry={entry}
              loading={feedbackLoading[entry.id] ?? false}
              onFeedback={onFeedback}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

const InjectionEntryRow: React.FC<{
  index: number;
  entry: KnowledgeEntry;
  loading: boolean;
  onFeedback: (entryId: string, rating: 'good' | 'poor') => void;
}> = ({ index, entry, loading, onFeedback }) => {
  const isDeleted = entry.status === 'deleted';
  const isDeprecated = entry.status === 'deprecated';
  const isContested = entry.status === 'contested';
  const isInactive = isDeleted || isDeprecated;
  return (
    <div
      className={`flex items-center gap-2 px-3 py-1.5 text-sm overflow-hidden ${isInactive ? 'opacity-50' : ''}`}
    >
      <span className="flex-shrink-0 w-3 text-left text-[10px] text-gray-400 tabular-nums">
        {index}
      </span>
      <ContentPopover content={entry.content} alwaysShow={!!entry.title} entryId={entry.id}>
        <span
          className={`block truncate cursor-default ${
            isDeleted
              ? 'line-through text-gray-400 dark:text-gray-500'
              : isDeprecated
                ? 'text-gray-400 dark:text-gray-500'
                : isContested
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-gray-700 dark:text-gray-300'
          }`}
        >
          {entry.title || entry.content}
        </span>
      </ContentPopover>
      {isDeleted && <Trash2 className="flex-shrink-0 w-3 h-3 text-red-400 dark:text-red-500" />}
      {isContested && (
        <AlertTriangle className="flex-shrink-0 w-3 h-3 text-amber-500 dark:text-amber-400" />
      )}
      <span
        className={`flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}
      >
        {entry.category}
      </span>
      <span className="flex-shrink-0 text-xs text-gray-400 tabular-nums w-8 text-right">
        {entry.confidence.toFixed(2)}
      </span>
      <div className="flex gap-1 flex-shrink-0">
        <button
          onClick={() => onFeedback(entry.id, 'good')}
          disabled={loading || isInactive}
          className={`p-0.5 rounded transition-colors ${isInactive ? 'opacity-30 cursor-not-allowed' : ''} text-gray-300 hover:text-green-500 dark:text-gray-600 dark:hover:text-green-400`}
        >
          <ThumbsUp className="w-3 h-3" />
        </button>
        <button
          onClick={() => onFeedback(entry.id, 'poor')}
          disabled={loading || isInactive}
          className={`p-0.5 rounded transition-colors ${isInactive ? 'opacity-30 cursor-not-allowed' : ''} text-gray-300 hover:text-red-500 dark:text-gray-600 dark:hover:text-red-400`}
        >
          <ThumbsDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
