import React, { useState, useRef, useEffect, memo } from 'react';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo';
import CodexLogo from '@/components/CodexLogo';
import CursorLogo from '@/components/CursorLogo';
import DshLogo from '@/components/DshLogo';
import OpencodeLogo from '@/components/OpencodeLogo';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface SessionSelectorProps {
  onNewSession?: () => void;
  onSessionSelect?: (session: SessionListItem) => void;
  selectedProject?: ProjectViewModel;
  selectedSession?: SessionListItem | null;
}

/**
 * SessionSelector - Dropdown to select a session for a panel
 */
const SessionSelector: React.FC<SessionSelectorProps> = memo(
  ({ selectedProject, selectedSession, onSessionSelect, onNewSession }) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown when clicking outside
    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
          setIsOpen(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    if (!selectedProject) {
      return (
        <div className="text-xs text-gray-400 dark:text-gray-500 px-2 py-1">
          {t('splitView.selectProjectFirst', 'Select a project first')}
        </div>
      );
    }

    const allSessions = selectedProject.sessions || [];

    return (
      <div className="relative" ref={dropdownRef}>
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 px-2 py-1 text-xs bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors min-w-0 max-w-[160px]"
        >
          {selectedSession ? (
            <>
              <div className="w-3.5 h-3.5 flex-shrink-0">
                {selectedSession.provider === 'cursor' ? (
                  <CursorLogo className="w-3.5 h-3.5" />
                ) : selectedSession.provider === 'codex' ? (
                  <CodexLogo className="w-3.5 h-3.5" />
                ) : selectedSession.provider === 'opencode' ? (
                  <OpencodeLogo className="w-3.5 h-3.5" />
                ) : selectedSession.provider === 'dsh' ? (
                  <DshLogo className="w-3.5 h-3.5" />
                ) : (
                  <ClaudeLogo className="w-3.5 h-3.5" />
                )}
              </div>
              <span className="truncate">{selectedSession.summary || 'New Session'}</span>
            </>
          ) : (
            <>
              <svg
                className="w-3.5 h-3.5 flex-shrink-0 text-gray-500"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                />
              </svg>
              <span className="text-gray-500 dark:text-gray-400">
                {t('splitView.selectSession', 'Select session...')}
              </span>
            </>
          )}
          <svg
            className="w-3 h-3 flex-shrink-0 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {isOpen && (
          <div className="absolute top-full left-0 mt-1 w-64 max-h-80 overflow-y-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-50">
            {/* New Session Option */}
            <button
              onClick={() => {
                onNewSession?.();
                setIsOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 border-b border-gray-200 dark:border-gray-700"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
              {t('splitView.newSession', 'New Session')}
            </button>

            {/* Session List */}
            {allSessions.length === 0 ? (
              <div className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400 text-center">
                {t('splitView.noSessions', 'No sessions yet')}
              </div>
            ) : (
              allSessions.map((session) => (
                <button
                  key={session.id}
                  onClick={() => {
                    onSessionSelect?.(session);
                    setIsOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 ${
                    selectedSession?.id === session.id ? 'bg-blue-50 dark:bg-blue-900/20' : ''
                  }`}
                >
                  <div className="w-4 h-4 flex-shrink-0">
                    {session.provider === 'cursor' ? (
                      <CursorLogo className="w-4 h-4" />
                    ) : session.provider === 'codex' ? (
                      <CodexLogo className="w-4 h-4" />
                    ) : session.provider === 'opencode' ? (
                      <OpencodeLogo className="w-4 h-4" />
                    ) : session.provider === 'dsh' ? (
                      <DshLogo className="w-4 h-4" />
                    ) : (
                      <ClaudeLogo className="w-4 h-4" />
                    )}
                  </div>
                  <span className="truncate flex-1 text-left">
                    {session.summary || 'New Session'}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  }
);

export default SessionSelector;
