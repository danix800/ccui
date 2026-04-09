import { BookOpen, ChevronDown, ChevronUp, ThumbsDown, ThumbsUp } from 'lucide-react';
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
  feedbacks: Record<string, 'good' | 'poor'>;
  feedbackLoading: Record<string, boolean>;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}

export const KnowledgeInjectionCard: React.FC<KnowledgeInjectionCardProps> = ({
  entries,
  feedbacks,
  feedbackLoading,
  onFeedback,
}) => {
  const { t } = useTranslation('chat');
  const [expanded, setExpanded] = useState(false);

  if (entries.length === 0) return null;

  if (!expanded) {
    return (
      <div className="mx-4 mb-2">
        <button
          onClick={() => setExpanded(true)}
          className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
        >
          <BookOpen className="w-4 h-4" />
          <span>
            {t('memory.injection.collapsedSummary', {
              count: entries.length,
            })}
          </span>
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div className="mx-4 mb-3">
      <div className="border border-blue-200 dark:border-blue-800 rounded-lg bg-blue-50/50 dark:bg-blue-950/30">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-blue-200/50 dark:border-blue-800/50">
          <div className="flex items-center gap-2 text-sm font-medium text-blue-700 dark:text-blue-300">
            <BookOpen className="w-4 h-4" />
            {t('memory.injection.title', { count: entries.length })}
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
              feedback={feedbacks[entry.id] ?? null}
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
  feedback: 'good' | 'poor' | null;
  loading: boolean;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}> = ({ index, entry, feedback, loading, onFeedback }) => {
  const handleFeedback = (rating: 'good' | 'poor') => {
    if (loading) return;
    onFeedback(entry.id, feedback === rating ? null : rating);
  };

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-sm overflow-hidden">
      <span className="flex-shrink-0 w-3 text-left text-[10px] text-gray-400 tabular-nums">
        {index}
      </span>
      <span
        className={`flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}
      >
        {entry.category}
      </span>
      <ContentPopover content={entry.content}>
        <span className="block truncate text-gray-700 dark:text-gray-300 cursor-default">
          {entry.content}
        </span>
      </ContentPopover>
      <span className="flex-shrink-0 text-xs text-gray-400 tabular-nums w-8 text-right">
        {entry.confidence.toFixed(2)}
      </span>
      <div className="flex gap-1 flex-shrink-0">
        <button
          onClick={() => handleFeedback('good')}
          disabled={loading}
          className={`p-0.5 rounded transition-colors ${
            feedback === 'good'
              ? 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/40'
              : 'text-gray-300 hover:text-green-500 dark:text-gray-600 dark:hover:text-green-400'
          }`}
        >
          <ThumbsUp className="w-3 h-3" />
        </button>
        <button
          onClick={() => handleFeedback('poor')}
          disabled={loading}
          className={`p-0.5 rounded transition-colors ${
            feedback === 'poor'
              ? 'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/40'
              : 'text-gray-300 hover:text-red-500 dark:text-gray-600 dark:hover:text-red-400'
          }`}
        >
          <ThumbsDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
