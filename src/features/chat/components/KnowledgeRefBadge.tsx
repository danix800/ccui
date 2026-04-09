import { ThumbsDown, ThumbsUp } from 'lucide-react';
import React from 'react';

const CATEGORY_COLORS: Record<string, string> = {
  pattern: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  decision: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  gotcha: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  preference: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  fact: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

export interface KnowledgeToolEntry {
  id: string;
  content: string;
  category: string;
  confidence: number;
}

interface KnowledgeRefBadgeProps {
  entries: KnowledgeToolEntry[];
  feedbacks: Record<string, 'good' | 'poor'>;
  onFeedback: (entryId: string, rating: 'good' | 'poor' | null) => void;
}

export const KnowledgeRefBadge: React.FC<KnowledgeRefBadgeProps> = ({
  entries,
  feedbacks,
  onFeedback,
}) => {
  if (entries.length === 0) return null;

  return (
    <div className="mt-2 space-y-1 border-t border-gray-200 dark:border-gray-700 pt-2">
      {entries.map((entry) => {
        const fb = feedbacks[entry.id] ?? null;
        return (
          <div key={entry.id} className="flex items-center gap-2 text-xs">
            <span
              className={`px-1 py-0.5 rounded text-[10px] font-medium ${CATEGORY_COLORS[entry.category] ?? ''}`}
            >
              {entry.category}
            </span>
            <span className="flex-1 truncate text-gray-600 dark:text-gray-400">
              {entry.content.slice(0, 50)}
            </span>
            <span className="text-gray-400 tabular-nums">{entry.confidence.toFixed(2)}</span>
            <button
              onClick={() => onFeedback(entry.id, fb === 'good' ? null : 'good')}
              className={`p-0.5 rounded ${fb === 'good' ? 'text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/40' : 'text-gray-300 hover:text-green-500'}`}
            >
              <ThumbsUp className="w-3 h-3" />
            </button>
            <button
              onClick={() => onFeedback(entry.id, fb === 'poor' ? null : 'poor')}
              className={`p-0.5 rounded ${fb === 'poor' ? 'text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/40' : 'text-gray-300 hover:text-red-500'}`}
            >
              <ThumbsDown className="w-3 h-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
