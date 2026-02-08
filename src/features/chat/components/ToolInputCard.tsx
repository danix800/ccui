import React from 'react';

interface ToolInputCardProps {
  children: React.ReactNode;
  className?: string;
  diffLines?: any[];
  filePath?: any;
  icon?: any;
  onClick?: () => void;
  onFileClick?: () => void;
  open?: any;
  statusLabel?: any;
  statusType?: any;
  summary?: any;
  title?: string;
}

/**
 * Common card structure for tool inputs with expandable details
 * @param {Object} props - Component props
 * @param {React.ReactNode} props.children - Card content
 * @param {boolean} props.open - Whether the details should be open
 * @param {React.ReactNode} props.summary - Summary content (header)
 * @param {string} props.className - Additional CSS classes
 * @returns {JSX.Element} Tool input card
 */
export const ToolInputCard: React.FC<ToolInputCardProps> = ({  children, open = false, summary, className = ''  }) => {
  return (
    <details className={`relative mt-3 group/details ${className}`} open={open}>
      <summary className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors duration-200 p-2.5 rounded-lg hover:bg-white/50 dark:hover:bg-gray-800/50">
        <svg className="w-4 h-4 transition-transform duration-200 group-open/details:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        {summary}
      </summary>
      <div className="mt-3 pl-6">
        {children}
      </div>
    </details>
  );
}

/**
 * Common file display card with header and content
 * @param {Object} props - Component props
 * @param {string} props.filePath - File path to display
 * @param {Function} props.onFileClick - File click handler
 * @param {string} props.statusLabel - Status label (e.g., "Diff", "New File")
 * @param {string} props.statusType - Status type for styling ("diff", "new", "info")
 * @param {React.ReactNode} props.children - Card content
 * @returns {JSX.Element} File display card
 */
export function FileDisplayCard({ filePath, onFileClick, statusLabel, statusType = 'info', children }) {
  const getStatusClasses = (type) => {
    switch (type) {
      case 'new':
        return 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400';
      case 'diff':
        return 'bg-gray-100 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400';
      default:
        return 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400';
    }
  };

  return (
    <div className="bg-white dark:bg-gray-900/50 border border-gray-200/60 dark:border-gray-700/60 rounded-lg overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-r from-gray-50 to-gray-100/50 dark:from-gray-800/80 dark:to-gray-800/40 border-b border-gray-200/60 dark:border-gray-700/60 backdrop-blur-sm">
        <button
          onClick={onFileClick}
          className="text-xs font-mono text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 truncate cursor-pointer font-medium transition-colors"
        >
          {filePath}
        </button>
        <span className={`text-xs font-medium px-2 py-0.5 rounded ${getStatusClasses(statusType)}`}>
          {statusLabel}
        </span>
      </div>
      {children}
    </div>
  );
}

/**
 * Diff display component for showing code changes
 * @param {Object} props - Component props
 * @param {Array} props.diffLines - Array of diff lines from createDiff
 * @returns {JSX.Element} Diff display
 */
export function DiffDisplay({ diffLines }) {
  return (
    <div className="text-xs font-mono">
      {diffLines.map((diffLine, i) => (
        <div key={i} className="flex">
          <span className={`w-8 text-center border-r ${
            diffLine.type === 'removed'
              ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800'
              : 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800'
          }`}>
            {diffLine.type === 'removed' ? '-' : '+'}
          </span>
          <span className={`px-2 py-0.5 flex-1 whitespace-pre-wrap ${
            diffLine.type === 'removed'
              ? 'bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200'
              : 'bg-green-50 dark:bg-green-900/20 text-green-800 dark:text-green-200'
          }`}>
            {diffLine.content}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Summary content for tool inputs with icon and title
 * @param {Object} props - Component props
 * @param {string} props.icon - Icon/emoji to display
 * @param {string} props.title - Title text
 * @param {React.ReactNode} props.children - Additional content (e.g., file button)
 * @returns {JSX.Element} Summary content
 */
export function ToolSummary({ icon, title, children }) {
  return (
    <>
      <span className="flex items-center gap-2">
        {icon && <span className="text-lg leading-none">{icon}</span>}
        <span>{title}</span>
      </span>
      {children}
    </>
  );
}

/**
 * File button for summary headers
 * @param {Object} props - Component props
 * @param {string} props.filePath - Full file path
 * @param {Function} props.onClick - Click handler
 * @returns {JSX.Element} File button
 */
export function FileButton({ filePath, onClick }) {
  const filename = filePath.split('/').pop();

  return (
    <button
      onClick={onClick}
      className="px-2.5 py-1 rounded-md bg-white/60 dark:bg-gray-800/60 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 font-mono text-xs font-medium transition-all duration-200 shadow-sm"
    >
      {filename}
    </button>
  );
}