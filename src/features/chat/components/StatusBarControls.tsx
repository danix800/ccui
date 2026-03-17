import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import ThinkingModeSelector from '@/components/ThinkingModeSelector';
import TokenUsagePie from '@/components/TokenUsagePie';

import type { TokenBudget } from '@/features/chat/types';

interface StatusBarControlsProps {
  variant?: string; // 'dark' for active status bar, 'light' for idle bar
  onModeSwitch?: () => void;
  onThinkingModeChange?: (mode: string) => void;
  onToggleCommandMenu?: () => void;
  permissionMode?: string;
  provider?: string;
  showCommandMenu?: boolean;
  slashCommands?: unknown[];
  thinkingMode?: string;
  tokenBudget?: TokenBudget;
}

/** Format a token count for display: 1200 → "1.2K", 1200000 → "1.2M" */
function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/** Format cost: $0.0423 → "$0.04", $1.234 → "$1.23" */
function formatCost(usd: number): string {
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

/**
 * StatusBarControls - Controls shown inside the status bar when session is active
 * Includes permission mode button, thinking mode selector, token usage, and slash commands
 */
const StatusBarControls: React.FC<StatusBarControlsProps> = ({
  provider,
  permissionMode,
  onModeSwitch,
  thinkingMode,
  onThinkingModeChange,
  tokenBudget,
  showCommandMenu: _showCommandMenu,
  onToggleCommandMenu,
  slashCommands,
  variant = 'dark', // 'dark' for active status bar, 'light' for idle bar
}) => {
  const { t } = useTranslation('chat');
  const [showBreakdown, setShowBreakdown] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const toggleBreakdown = useCallback(() => {
    setShowBreakdown((prev) => !prev);
  }, []);

  const modeButtonClass =
    variant === 'dark'
      ? permissionMode === 'default'
        ? 'bg-gray-600 dark:bg-gray-600 text-white border-gray-500'
        : permissionMode === 'acceptEdits'
          ? 'bg-green-600 dark:bg-green-700 text-white border-green-500'
          : permissionMode === 'bypassPermissions'
            ? 'bg-orange-600 dark:bg-orange-700 text-white border-orange-500'
            : 'bg-blue-600 dark:bg-blue-700 text-white border-blue-500'
      : permissionMode === 'default'
        ? 'bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-500'
        : permissionMode === 'acceptEdits'
          ? 'bg-green-100 dark:bg-green-800 text-green-700 dark:text-green-200 border-green-300 dark:border-green-600'
          : permissionMode === 'bypassPermissions'
            ? 'bg-orange-100 dark:bg-orange-800 text-orange-700 dark:text-orange-200 border-orange-300 dark:border-orange-600'
            : 'bg-blue-100 dark:bg-blue-800 text-blue-700 dark:text-blue-200 border-blue-300 dark:border-blue-600';

  const modeDotClass =
    variant === 'dark'
      ? permissionMode === 'default'
        ? 'bg-gray-300'
        : permissionMode === 'acceptEdits'
          ? 'bg-green-300'
          : permissionMode === 'bypassPermissions'
            ? 'bg-orange-300'
            : 'bg-blue-300'
      : permissionMode === 'default'
        ? 'bg-gray-500'
        : permissionMode === 'acceptEdits'
          ? 'bg-green-500'
          : permissionMode === 'bypassPermissions'
            ? 'bg-orange-500'
            : 'bg-blue-500';

  const commandButtonClass =
    variant === 'dark'
      ? 'text-gray-300 hover:text-white'
      : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200';

  const badgeClass = variant === 'dark' ? 'bg-blue-600' : 'bg-blue-600';

  const hasCostInfo = tokenBudget?.costUsd != null && tokenBudget.costUsd > 0;

  return (
    <>
      {/* Permission Mode Button */}
      <button
        type="button"
        onClick={onModeSwitch}
        className={`px-2 py-1 rounded-md text-xs font-medium border transition-all duration-200 ${modeButtonClass}`}
        title={t('input.clickToChangeMode')}
      >
        <div className="flex items-center gap-1.5">
          <div className={`w-1.5 h-1.5 rounded-full ${modeDotClass}`} />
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

      {/* Token usage pie chart + cost */}
      {tokenBudget && (
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={toggleBreakdown}
            className="flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer"
            title="Click for token breakdown"
          >
            <TokenUsagePie
              used={tokenBudget.used || 0}
              total={tokenBudget.total || parseInt(import.meta.env.VITE_CONTEXT_WINDOW) || 160000}
            />
            {hasCostInfo && (
              <span className="text-xs text-gray-400 dark:text-gray-500 tabular-nums">
                {formatCost(tokenBudget.costUsd!)}
              </span>
            )}
          </button>

          {/* Token Breakdown Popover */}
          {showBreakdown && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowBreakdown(false)} />
              <div className="absolute bottom-full right-0 mb-2 z-50 w-56 bg-gray-900 dark:bg-gray-800 border border-gray-700 rounded-lg shadow-xl p-3 text-xs">
                <div className="text-gray-300 font-medium mb-2">Token Breakdown</div>
                <div className="space-y-1.5">
                  {tokenBudget.inputTokens != null && (
                    <div className="flex justify-between text-gray-400">
                      <span>Input</span>
                      <span className="tabular-nums">
                        {formatTokenCount(tokenBudget.inputTokens)}
                      </span>
                    </div>
                  )}
                  {tokenBudget.outputTokens != null && (
                    <div className="flex justify-between text-gray-400">
                      <span>Output</span>
                      <span className="tabular-nums">
                        {formatTokenCount(tokenBudget.outputTokens)}
                      </span>
                    </div>
                  )}
                  {tokenBudget.cacheReadTokens != null && tokenBudget.cacheReadTokens > 0 && (
                    <div className="flex justify-between text-gray-400">
                      <span>Cache Read</span>
                      <span className="tabular-nums">
                        {formatTokenCount(tokenBudget.cacheReadTokens)}
                      </span>
                    </div>
                  )}
                  {tokenBudget.cacheCreationTokens != null &&
                    tokenBudget.cacheCreationTokens > 0 && (
                      <div className="flex justify-between text-gray-400">
                        <span>Cache Write</span>
                        <span className="tabular-nums">
                          {formatTokenCount(tokenBudget.cacheCreationTokens)}
                        </span>
                      </div>
                    )}
                </div>
                {tokenBudget.model && (
                  <div className="mt-2 pt-2 border-t border-gray-700 flex justify-between text-gray-500">
                    <span>Model</span>
                    <span className="truncate ml-2">{tokenBudget.model}</span>
                  </div>
                )}
                {hasCostInfo && (
                  <div className="mt-1.5 pt-1.5 border-t border-gray-700 flex justify-between text-gray-300 font-medium">
                    <span>Est. Cost</span>
                    <span className="tabular-nums">{formatCost(tokenBudget.costUsd!)}</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Slash commands button */}
      <button
        type="button"
        onClick={onToggleCommandMenu}
        className={`relative w-7 h-7 rounded-full flex items-center justify-center transition-colors ${commandButtonClass}`}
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
            className={`absolute -top-1 -right-1 ${badgeClass} text-white text-xs font-bold rounded-full w-4 h-4 flex items-center justify-center`}
            style={{ fontSize: '9px' }}
          >
            {slashCommands?.length ?? 0}
          </span>
        )}
      </button>
    </>
  );
};

export default React.memo(StatusBarControls);
