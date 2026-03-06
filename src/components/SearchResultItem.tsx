import { User, Bot, Clock, ChevronRight } from 'lucide-react';
import React from 'react';

import type { SearchResult } from '@/components/GlobalSearch';

interface SearchResultItemProps {
  onClick?: () => void;
  result: SearchResult;
}

const SearchResultItem: React.FC<SearchResultItemProps> = ({ result, onClick }) => {
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInMs = now.getTime() - date.getTime();
    const diffInMinutes = Math.floor(diffInMs / (1000 * 60));
    const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
    const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));

    if (diffInMinutes < 1) {
      return 'just now';
    } else if (diffInMinutes < 60) {
      return `${diffInMinutes}m ago`;
    } else if (diffInHours < 24) {
      return `${diffInHours}h ago`;
    } else if (diffInDays < 7) {
      return `${diffInDays}d ago`;
    } else {
      return date.toLocaleDateString();
    }
  };

  const getRoleIcon = (role: string) => {
    return role === 'user' ? (
      <User className="w-4 h-4 text-blue-500" />
    ) : (
      <Bot className="w-4 h-4 text-green-500" />
    );
  };

  const getRoleColor = (role: string) => {
    return role === 'user'
      ? 'text-blue-600 dark:text-blue-400'
      : 'text-green-600 dark:text-green-400';
  };

  const cleanSnippet = (snippet: string) => {
    // Remove HTML entities and clean up the snippet
    return snippet
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'");
  };

  return (
    <div
      onClick={onClick}
      className="px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer transition-colors"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center space-x-2">
          {getRoleIcon(result.role)}
          <span className={`text-sm font-medium ${getRoleColor(result.role)}`}>
            {result.role === 'user' ? 'User' : 'Assistant'}
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400">in {result.project_path}</span>
        </div>
        <div className="flex items-center text-xs text-gray-500 dark:text-gray-400">
          <Clock className="w-3 h-3 mr-1" />
          {formatDate(result.created_at)}
        </div>
      </div>

      {/* Snippet with highlighted matches */}
      <div
        className="text-sm text-gray-700 dark:text-gray-300 line-clamp-2"
        dangerouslySetInnerHTML={{
          __html: cleanSnippet(result.snippet),
        }}
      />

      {/* Session info */}
      <div className="mt-2 flex items-center justify-between">
        <div className="text-xs text-gray-500 dark:text-gray-400">
          Session: {result.session_id.substring(0, 8)}...
        </div>
        <ChevronRight className="w-4 h-4 text-gray-400" />
      </div>
    </div>
  );
};

export default SearchResultItem;
