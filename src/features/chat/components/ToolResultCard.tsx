import React from 'react';

/** Valid variant types for the card */
type CardVariant = 'success' | 'info' | 'warning' | 'error';

interface ToolResultCardProps {
  children: React.ReactNode;
  className?: string;
  filePath?: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  title?: string;
  variant?: CardVariant;
}

/**
 * Reusable card component for tool results with consistent styling
 * @param {Object} props - Component props
 * @param {string} props.title - Card title
 * @param {React.ReactNode} props.children - Card content
 * @param {string} props.variant - Card variant (success, info, warning, etc.)
 * @param {React.ReactNode} props.icon - Optional icon element
 * @param {string} props.className - Additional CSS classes
 * @returns {JSX.Element} Tool result card component
 */
const ToolResultCard: React.FC<ToolResultCardProps> = ({
  title,
  children,
  variant = 'info',
  icon,
  className = '',
}) => {
  const variantStyles = {
    success:
      'bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/20 dark:to-emerald-950/20 border-green-200/60 dark:border-green-800/60 text-green-900 dark:text-green-100',
    info: 'bg-gradient-to-br from-blue-50 to-sky-50 dark:from-blue-950/20 dark:to-sky-950/20 border-blue-200/60 dark:border-blue-800/60 text-blue-900 dark:text-blue-100',
    warning:
      'bg-gradient-to-br from-amber-50 to-yellow-50 dark:from-amber-950/20 dark:to-yellow-950/20 border-amber-200/60 dark:border-amber-800/60 text-amber-900 dark:text-amber-100',
    error:
      'bg-gradient-to-br from-red-50 to-rose-50 dark:from-red-950/20 dark:to-rose-950/20 border-red-200/60 dark:border-red-800/60 text-red-900 dark:text-red-100',
  };

  const overlayStyles = {
    success:
      'bg-gradient-to-br from-green-500/5 to-emerald-500/5 dark:from-green-400/5 dark:to-emerald-400/5',
    info: 'bg-gradient-to-br from-blue-500/5 to-sky-500/5 dark:from-blue-400/5 dark:to-sky-400/5',
    warning:
      'bg-gradient-to-br from-amber-500/5 to-yellow-500/5 dark:from-amber-400/5 dark:to-yellow-400/5',
    error: 'bg-gradient-to-br from-red-500/5 to-rose-500/5 dark:from-red-400/5 dark:to-rose-400/5',
  };

  return (
    <div
      className={`relative border rounded-lg p-4 backdrop-blur-sm ${variantStyles[variant]} ${className}`}
    >
      {/* Decorative gradient overlay */}
      <div className={`absolute inset-0 rounded-lg opacity-50 ${overlayStyles[variant]}`}></div>

      <div className="relative flex items-start gap-3">
        {icon && <div className="flex-shrink-0 mt-0.5">{icon}</div>}
        <div className="flex-1">
          {title && (
            <div className="flex items-center gap-2 mb-2">
              <span className="font-medium">{title}</span>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
};

export default ToolResultCard;

/**
 * Specialized success icon for tool results
 */
export function SuccessIcon({ className = 'w-6 h-6' }) {
  return (
    <div
      className={`${className} rounded-lg flex items-center justify-center shadow-md bg-gradient-to-br from-green-500 to-emerald-600 dark:from-green-400 dark:to-emerald-500 shadow-green-500/20`}
    >
      <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
      </svg>
    </div>
  );
}

/**
 * Specialized error icon for tool results
 */
export function ErrorIcon({ className = 'w-6 h-6' }) {
  return (
    <div
      className={`${className} rounded-lg flex items-center justify-center shadow-md bg-gradient-to-br from-red-500 to-rose-600 dark:from-red-400 dark:to-rose-500 shadow-red-500/20`}
    >
      <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2.5}
          d="M6 18L18 6M6 6l12 12"
        />
      </svg>
    </div>
  );
}

/**
 * Specialized file icon for file-related results
 */
export function FileIcon({ className = 'w-6 h-6' }) {
  return (
    <div
      className={`${className} rounded-lg flex items-center justify-center shadow-md bg-gradient-to-br from-green-500 to-emerald-600 dark:from-green-400 dark:to-emerald-500 shadow-green-500/20`}
    >
      <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2.5}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    </div>
  );
}

/**
 * Specialized question icon for interactive prompts
 */
export function QuestionIcon({ className = 'w-6 h-6' }) {
  return (
    <div
      className={`${className} rounded-lg flex items-center justify-center shadow-md bg-gradient-to-br from-blue-500 to-sky-600 dark:from-blue-400 dark:to-sky-500 shadow-blue-500/20`}
    >
      <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2.5}
          d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
    </div>
  );
}

/** Props for FileButton component */
interface FileButtonProps {
  filePath: string;
  onClick?: () => void;
  className?: string;
}

/**
 * Reusable clickable file button component
 * @param {Object} props - Component props
 * @param {string} props.filePath - Full file path
 * @param {Function} props.onClick - Click handler function
 * @param {string} props.className - Additional CSS classes
 * @returns {JSX.Element} Clickable file button
 */
export function FileButton({ filePath, onClick, className = '' }: FileButtonProps) {
  return (
    <button
      onClick={onClick}
      className={`text-xs font-mono bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/30 dark:to-emerald-900/30 border border-green-200/60 dark:border-green-800/60 px-2 py-1 rounded text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 hover:bg-gradient-to-br hover:from-green-100 hover:to-emerald-100 dark:hover:from-green-900/50 dark:hover:to-emerald-900/50 underline cursor-pointer transition-all duration-200 ${className}`}
    >
      {filePath}
    </button>
  );
}
