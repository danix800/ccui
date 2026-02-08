import React from 'react';

interface ToolResultCardProps {
  children: React.ReactNode;
  className?: string;
  filePath?: any;
  icon?: any;
  onClick?: () => void;
  title?: string;
  variant?: any;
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
  className = ''
 }) => {
  const variantStyles = {
    success: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-900 dark:text-green-100',
    info: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-100',
    warning: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100',
    error: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
  };

  return (
    <div className={`border rounded-lg p-4 ${variantStyles[variant]} ${className}`}>
      <div className="flex items-start gap-3">
        {icon && (
          <div className="flex-shrink-0 mt-0.5">
            {icon}
          </div>
        )}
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
}

export default ToolResultCard;

/**
 * Specialized success icon for tool results
 */
export function SuccessIcon({ className = "w-4 h-4" }) {
  return (
    <svg className={`text-green-700 dark:text-green-300 ${className}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

/**
 * Specialized file icon for file-related results
 */
export function FileIcon({ className = "w-4 h-4" }) {
  return (
    <svg className={`text-green-600 dark:text-green-400 ${className}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

/**
 * Specialized question icon for interactive prompts
 */
export function QuestionIcon({ className = "w-5 h-5" }) {
  return (
    <svg className={`text-white ${className}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

/**
 * Reusable clickable file button component
 * @param {Object} props - Component props
 * @param {string} props.filePath - Full file path
 * @param {Function} props.onClick - Click handler function
 * @param {string} props.className - Additional CSS classes
 * @returns {JSX.Element} Clickable file button
 */
export function FileButton({ filePath, onClick, className = '' }) {
  return (
    <button
      onClick={onClick}
      className={`text-xs font-mono bg-green-100 dark:bg-green-800/30 px-2 py-1 rounded text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 underline cursor-pointer ${className}`}
    >
      {filePath}
    </button>
  );
}