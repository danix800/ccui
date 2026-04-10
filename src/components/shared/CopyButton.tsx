import React from 'react';
import { useTranslation } from 'react-i18next';

interface CopyButtonProps {
  className?: string;
  text?: unknown;
  variant?: 'default' | 'message' | 'user' | 'ghost';
  /** Optional text label shown next to the icon */
  label?: string;
}

/**
 * CopyButton - Reusable button component for copying text to clipboard
 *
 * @param {string} text - The text to copy to clipboard
 * @param {string} variant - Button style variant ('default', 'message', 'user')
 * @param {string} className - Additional CSS classes
 */
const CopyButton: React.FC<CopyButtonProps> = ({
  text,
  variant = 'default',
  className = '',
  label,
}) => {
  const { t } = useTranslation('chat');
  const [copied, setCopied] = React.useState(false);

  const handleCopy = (): void => {
    const textToCopy = text as string;
    const doSet = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };
    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(textToCopy)
          .then(doSet)
          .catch(() => {
            // Fallback
            const ta = document.createElement('textarea');
            ta.value = textToCopy;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try {
              document.execCommand('copy');
            } catch {
              // intentionally empty - clipboard fallback silently fails if unavailable
            }
            document.body.removeChild(ta);
            doSet();
          });
      } else {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          // intentionally empty - clipboard fallback silently fails if unavailable
        }
        document.body.removeChild(ta);
        doSet();
      }
    } catch {
      // intentionally empty - outer try-catch for entire copy operation
    }
  };

  const baseClass =
    variant === 'message'
      ? 'p-1.5 rounded-md text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-all'
      : variant === 'user'
        ? 'p-1 rounded-md text-blue-200 hover:text-white hover:bg-blue-500/30 transition-all'
        : variant === 'ghost'
          ? 'p-1.5 rounded-md text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-all'
          : 'text-xs px-2 py-1 rounded-md bg-gray-700/80 hover:bg-gray-700 text-white border border-gray-600';

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`${baseClass} ${className}`}
      title={copied ? t('message.copied') : t('message.copy')}
      aria-label={copied ? t('message.copied') : t('message.copy')}
    >
      {copied ? (
        <svg className="w-3.5 h-3.5 text-green-500" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
            clipRule="evenodd"
          />
        </svg>
      ) : (
        <svg
          className="w-3.5 h-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
          <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"></path>
        </svg>
      )}
      {label && <span>{label}</span>}
    </button>
  );
};

export default CopyButton;
