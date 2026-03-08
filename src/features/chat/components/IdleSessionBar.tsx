import React from 'react';
import { useTranslation } from 'react-i18next';

import ThinkingModeSelector from '@/components/ThinkingModeSelector';
import TokenUsagePie from '@/components/TokenUsagePie';

import type { TokenBudget } from '@/features/chat/types';
import type { SessionListItem } from '@shared/models';

/** Provider type */
type Provider = 'claude' | 'cursor' | 'codex' | 'opencode';

/** Slash command */
interface SlashCommand {
  name: string;
  description?: string;
}

interface IdleSessionBarProps {
  currentSessionId?: string | null;
  onEndSession?: () => void;
  onModeSwitch?: () => void;
  onThinkingModeChange?: (mode: string) => void;
  onToggleCommandMenu?: () => void;
  permissionMode?: string;
  provider?: Provider;
  selectedSession?: SessionListItem | null;
  showCommandMenu?: boolean;
  slashCommands?: SlashCommand[];
  thinkingMode?: string;
  tokenBudget?: TokenBudget;
}

/**
 * IdleSessionBar - Shows session idle status bar with controls
 * Displayed when a session exists but is not currently processing
 */
const IdleSessionBar: React.FC<IdleSessionBarProps> = ({
  currentSessionId: _currentSessionId,
  selectedSession: _selectedSession,
  provider,
  permissionMode,
  onModeSwitch,
  thinkingMode,
  onThinkingModeChange,
  tokenBudget,
  showCommandMenu: _showCommandMenu,
  onToggleCommandMenu,
  slashCommands,
  onEndSession,
}) => {
  const { t } = useTranslation('chat');

  return (
    <div className="w-full mb-3 sm:mb-6">
      <div className="flex items-center justify-between max-w-4xl mx-auto bg-gray-100 dark:bg-gray-800 rounded-lg px-2.5 py-2 sm:px-4 sm:py-2.5 border border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2 sm:gap-3 text-sm text-gray-600 dark:text-gray-400">
          <span className="w-2 h-2 rounded-full bg-gray-400 dark:bg-gray-500" />
          <span>Session idle</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Permission Mode Button */}
          <button
            type="button"
            onClick={onModeSwitch}
            className={`px-2 py-1 rounded-md text-xs font-medium border transition-all duration-200 ${
              permissionMode === 'default'
                ? 'bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-500'
                : permissionMode === 'acceptEdits'
                  ? 'bg-green-100 dark:bg-green-800 text-green-700 dark:text-green-200 border-green-300 dark:border-green-600'
                  : permissionMode === 'bypassPermissions'
                    ? 'bg-orange-100 dark:bg-orange-800 text-orange-700 dark:text-orange-200 border-orange-300 dark:border-orange-600'
                    : 'bg-blue-100 dark:bg-blue-800 text-blue-700 dark:text-blue-200 border-blue-300 dark:border-blue-600'
            }`}
            title={t('input.clickToChangeMode')}
          >
            <div className="flex items-center gap-1.5">
              <div
                className={`w-1.5 h-1.5 rounded-full ${
                  permissionMode === 'default'
                    ? 'bg-gray-500'
                    : permissionMode === 'acceptEdits'
                      ? 'bg-green-500'
                      : permissionMode === 'bypassPermissions'
                        ? 'bg-orange-500'
                        : 'bg-blue-500'
                }`}
              />
              <span>
                {permissionMode === 'default' && t('codex.modes.default')}
                {permissionMode === 'acceptEdits' && t('codex.modes.acceptEdits')}
                {permissionMode === 'bypassPermissions' && t('codex.modes.bypassPermissions')}
                {permissionMode === 'plan' && t('codex.modes.plan')}
              </span>
            </div>
          </button>

          {/* Thinking Mode Selector */}
          {provider === 'claude' && (
            <ThinkingModeSelector
              selectedMode={thinkingMode}
              onModeChange={onThinkingModeChange}
              className=""
            />
          )}

          {/* Token usage pie chart */}
          <TokenUsagePie
            used={tokenBudget?.used || 0}
            total={tokenBudget?.total || parseInt(import.meta.env.VITE_CONTEXT_WINDOW) || 160000}
          />

          {/* Slash commands button */}
          <button
            type="button"
            onClick={onToggleCommandMenu}
            className="relative w-7 h-7 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-full flex items-center justify-center transition-colors"
            title={t('input.showAllCommands')}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"
              />
            </svg>
            {slashCommands && slashCommands.length > 0 && (
              <span
                className="absolute -top-1 -right-1 bg-blue-600 text-white text-xs font-bold rounded-full w-4 h-4 flex items-center justify-center"
                style={{ fontSize: '9px' }}
              >
                {slashCommands?.length ?? 0}
              </span>
            )}
          </button>

          {/* End Session button */}
          <button
            onClick={onEndSession}
            className="text-xs bg-gray-500 hover:bg-gray-600 active:bg-gray-700 text-white px-2 py-1 sm:px-3 sm:py-1.5 rounded-md transition-colors flex items-center gap-1 sm:gap-1.5 font-medium"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
            <span>End Session</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default React.memo(IdleSessionBar);
