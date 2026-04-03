import React from 'react';

import ClaudeLogo from '@/components/ClaudeLogo.jsx';
import CodexLogo from '@/components/CodexLogo.jsx';
import CursorLogo from '@/components/CursorLogo';
import OpencodeLogo from '@/components/OpencodeLogo';

/**
 * ThinkingIndicator - Shows animated "thinking" state when Claude/Cursor/Codex is processing
 */
function ThinkingIndicator() {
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
          <div className="flex items-center space-x-1 pb-4 pl-4">
            <div className="animate-pulse">●</div>
            <div className="animate-pulse" style={{ animationDelay: '0.2s' }}>
              ●
            </div>
            <div className="animate-pulse" style={{ animationDelay: '0.4s' }}>
              ●
            </div>
            <span className="ml-2">Thinking...</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default React.memo(ThinkingIndicator);
