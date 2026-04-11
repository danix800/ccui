import React, { useEffect, useState } from 'react';

import ClaudeLogo from '@/components/ClaudeLogo.jsx';
import CodexLogo from '@/components/CodexLogo.jsx';
import CursorLogo from '@/components/CursorLogo';
import OpencodeLogo from '@/components/OpencodeLogo';

/**
 * CompactingIndicator - Shows animated "compacting context" state
 * when the session is compressing its context window.
 * Includes a 60-second timeout to auto-hide if the end signal is lost.
 */
function CompactingIndicator({ onTimeout }: { onTimeout?: () => void }) {
  const [visible, setVisible] = useState(true);
  const provider = localStorage.getItem('selected-provider') || 'claude';

  const Logo =
    provider === 'cursor'
      ? CursorLogo
      : provider === 'codex'
        ? CodexLogo
        : provider === 'opencode'
          ? OpencodeLogo
          : ClaudeLogo;

  const name =
    provider === 'cursor'
      ? 'Cursor'
      : provider === 'codex'
        ? 'Codex'
        : provider === 'opencode'
          ? 'OpenCode'
          : 'Claude';

  // Timeout protection: auto-hide after 60s if end signal is lost
  useEffect(() => {
    const timer = setTimeout(() => {
      setVisible(false);
      onTimeout?.();
    }, 60_000);
    return () => clearTimeout(timer);
  }, [onTimeout]);

  if (!visible) return null;

  return (
    <div className="chat-message assistant">
      <div className="w-full">
        <div className="flex items-center space-x-3 mb-2 pl-3">
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm flex-shrink-0 p-1 bg-transparent">
            <Logo className="w-full h-full" />
          </div>
          <div className="text-sm font-medium text-gray-900 dark:text-white">{name}</div>
        </div>
        <div className="w-full text-sm text-gray-500 dark:text-gray-400 pl-3 sm:pl-0">
          <div className="flex items-center space-x-2 pb-4 pl-4">
            <svg
              className="animate-spin h-4 w-4 text-amber-500"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            <span className="text-amber-600 dark:text-amber-400">Compacting context...</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default React.memo(CompactingIndicator);
