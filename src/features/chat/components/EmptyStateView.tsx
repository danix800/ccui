import React from 'react';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo.jsx';
import CodexLogo from '@/components/CodexLogo.jsx';
import CursorLogo from '@/components/CursorLogo';
import DshLogo from '@/components/DshLogo';
import OpencodeLogo from '@/components/OpencodeLogo';
import NextTaskBanner from '@/features/taskmaster/components/NextTaskBanner';
import { useTasksSettings } from '@/features/taskmaster/contexts/useTasksSettings';
import {
  CLAUDE_MODELS,
  CURSOR_MODELS,
  CODEX_MODELS,
  OPENCODE_MODELS,
  DSH_MODELS,
} from '@shared/modelConstants';

import type { SessionListItem } from '@shared/models';

interface EmptyStateViewProps {
  selectedSession: SessionListItem | null;
  currentSessionId: string | null;
  provider: string | null;
  setProvider: (provider: string) => void;
  claudeModel: string;
  setClaudeModel: (model: string) => void;
  cursorModel: string;
  setCursorModel: (model: string) => void;
  codexModel: string;
  setCodexModel: (model: string) => void;
  opencodeModel: string;
  setOpencodeModel: (model: string) => void;
  dshModel: string;
  setDshModel: (model: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  setInput: (input: string) => void;
  onShowAllTasks?: () => void;
}

/**
 * EmptyStateView - The "Choose Your AI Assistant" interface
 * Displays provider selection buttons, model selectors, and task integration
 */
const EmptyStateView: React.FC<EmptyStateViewProps> = ({
  selectedSession,
  currentSessionId,
  provider,
  setProvider,
  claudeModel,
  setClaudeModel,
  cursorModel,
  setCursorModel,
  codexModel,
  setCodexModel,
  opencodeModel,
  setOpencodeModel,
  dshModel,
  setDshModel,
  textareaRef,
  setInput,
  onShowAllTasks,
}) => {
  const { t } = useTranslation('chat');
  const { tasksEnabled, isTaskMasterInstalled } = useTasksSettings();
  const providerCardClass =
    'group relative w-72 sm:w-64 h-32 bg-white dark:bg-gray-800 rounded-xl border-2 ring-2 ring-transparent transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl';

  return (
    <div className="flex items-center justify-center h-full">
      {!selectedSession && !currentSessionId && (
        <div className="text-center px-6 sm:px-4 py-8">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
            {t('providerSelection.title')}
          </h2>
          <p className="text-gray-600 dark:text-gray-400 mb-8">
            {t('providerSelection.description')}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 justify-items-center mb-8">
            {/* Claude Button */}
            <button
              onClick={() => {
                setProvider('claude');
                // Focus input after selection
                setTimeout(() => textareaRef.current?.focus(), 100);
              }}
              className={`${providerCardClass} ${
                provider === 'claude'
                  ? 'border-blue-500 shadow-lg ring-blue-500/20'
                  : 'border-gray-200 dark:border-gray-700 hover:border-blue-400'
              }`}
            >
              <div className="flex flex-col items-center justify-center h-full gap-3">
                <ClaudeLogo className="w-10 h-10" />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">Claude Code</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t('providerSelection.providerInfo.anthropic')}
                  </p>
                </div>
              </div>
              {provider === 'claude' && (
                <div className="absolute top-2 right-2">
                  <div className="w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center">
                    <svg
                      className="w-3 h-3 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={3}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </button>

            {/* Cursor Button */}
            <button
              onClick={() => {
                setProvider('cursor');
                // Focus input after selection
                setTimeout(() => textareaRef.current?.focus(), 100);
              }}
              className={`${providerCardClass} ${
                provider === 'cursor'
                  ? 'border-purple-500 shadow-lg ring-purple-500/20'
                  : 'border-gray-200 dark:border-gray-700 hover:border-purple-400'
              }`}
            >
              <div className="flex flex-col items-center justify-center h-full gap-3">
                <CursorLogo className="w-10 h-10" />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">Cursor</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t('providerSelection.providerInfo.cursorEditor')}
                  </p>
                </div>
              </div>
              {provider === 'cursor' && (
                <div className="absolute top-2 right-2">
                  <div className="w-5 h-5 bg-purple-500 rounded-full flex items-center justify-center">
                    <svg
                      className="w-3 h-3 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={3}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </button>

            {/* Codex Button */}
            <button
              onClick={() => {
                setProvider('codex');
                // Focus input after selection
                setTimeout(() => textareaRef.current?.focus(), 100);
              }}
              className={`${providerCardClass} ${
                provider === 'codex'
                  ? 'border-gray-800 dark:border-gray-300 shadow-lg ring-gray-800/20 dark:ring-gray-300/20'
                  : 'border-gray-200 dark:border-gray-700 hover:border-gray-500 dark:hover:border-gray-400'
              }`}
            >
              <div className="flex flex-col items-center justify-center h-full gap-3">
                <CodexLogo className="w-10 h-10" />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">Codex</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t('providerSelection.providerInfo.openai')}
                  </p>
                </div>
              </div>
              {provider === 'codex' && (
                <div className="absolute top-2 right-2">
                  <div className="w-5 h-5 bg-gray-800 dark:bg-gray-300 rounded-full flex items-center justify-center">
                    <svg
                      className="w-3 h-3 text-white dark:text-gray-800"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={3}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </button>

            {/* OpenCode Button */}
            <button
              onClick={() => {
                setProvider('opencode');
                setTimeout(() => textareaRef.current?.focus(), 100);
              }}
              className={`${providerCardClass} ${
                provider === 'opencode'
                  ? 'border-emerald-500 shadow-lg ring-emerald-500/20'
                  : 'border-gray-200 dark:border-gray-700 hover:border-emerald-400'
              }`}
            >
              <div className="flex flex-col items-center justify-center h-full gap-3">
                <OpencodeLogo className="w-10 h-10" />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">OpenCode</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t('providerSelection.providerInfo.opencode')}
                  </p>
                </div>
              </div>
              {provider === 'opencode' && (
                <div className="absolute top-2 right-2">
                  <div className="w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                    <svg
                      className="w-3 h-3 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={3}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </button>

            {/* DSH (DeepSeek Harness) Button */}
            <button
              onClick={() => {
                setProvider('dsh');
                setTimeout(() => textareaRef.current?.focus(), 100);
              }}
              className={`${providerCardClass} ${
                provider === 'dsh'
                  ? 'border-sky-500 shadow-lg ring-sky-500/20'
                  : 'border-gray-200 dark:border-gray-700 hover:border-sky-400'
              }`}
            >
              <div className="flex flex-col items-center justify-center h-full gap-3">
                <DshLogo className="w-10 h-10" />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">DeepSeek Harness</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t('providerSelection.providerInfo.dsh')}
                  </p>
                </div>
              </div>
              {provider === 'dsh' && (
                <div className="absolute top-2 right-2">
                  <div className="w-5 h-5 bg-sky-500 rounded-full flex items-center justify-center">
                    <svg
                      className="w-3 h-3 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={3}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  </div>
                </div>
              )}
            </button>
          </div>

          {/* Model Selection - Always reserve space to prevent jumping */}
          <div
            className={`mb-6 transition-opacity duration-200 ${provider ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          >
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t('providerSelection.selectModel')}
            </label>
            {provider === 'claude' ? (
              <select
                value={claudeModel}
                onChange={(e) => {
                  const newModel = e.target.value;
                  setClaudeModel(newModel);
                }}
                className="pl-4 pr-10 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 min-w-[140px]"
              >
                {CLAUDE_MODELS.OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            ) : provider === 'codex' ? (
              <select
                value={codexModel}
                onChange={(e) => {
                  const newModel = e.target.value;
                  setCodexModel(newModel);
                }}
                className="pl-4 pr-10 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-gray-500 focus:border-gray-500 min-w-[140px]"
              >
                {CODEX_MODELS.OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            ) : provider === 'opencode' ? (
              <select
                value={opencodeModel}
                onChange={(e) => {
                  const newModel = e.target.value;
                  setOpencodeModel(newModel);
                }}
                className="pl-4 pr-10 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 min-w-[140px]"
              >
                {OPENCODE_MODELS.OPTIONS.map(({ value, label }) => (
                  <option key={value || 'default'} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            ) : provider === 'dsh' ? (
              <select
                value={dshModel}
                onChange={(e) => {
                  const newModel = e.target.value;
                  setDshModel(newModel);
                }}
                className="pl-4 pr-10 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500 min-w-[140px]"
              >
                {DSH_MODELS.OPTIONS.map(({ value, label }) => (
                  <option key={value || 'default'} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={cursorModel}
                onChange={(e) => {
                  const newModel = e.target.value;
                  setCursorModel(newModel);
                }}
                className="pl-4 pr-10 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 min-w-[140px]"
                disabled={provider !== 'cursor'}
              >
                {CURSOR_MODELS.OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <p className="text-sm text-gray-500 dark:text-gray-400">
            {provider === 'claude'
              ? t('providerSelection.readyPrompt.claude', { model: claudeModel })
              : provider === 'cursor'
                ? t('providerSelection.readyPrompt.cursor', { model: cursorModel })
                : provider === 'codex'
                  ? t('providerSelection.readyPrompt.codex', { model: codexModel })
                  : provider === 'opencode'
                    ? t('providerSelection.readyPrompt.opencode')
                    : provider === 'dsh'
                      ? t('providerSelection.readyPrompt.dsh', { model: dshModel || 'dsh default' })
                      : t('providerSelection.readyPrompt.default')}
          </p>

          {/* Show NextTaskBanner when provider is selected and ready, only if TaskMaster is installed */}
          {provider && tasksEnabled && isTaskMasterInstalled && (
            <div className="mt-4 px-4 sm:px-0">
              <NextTaskBanner
                onStartTask={() => setInput('Start the next task')}
                onShowAllTasks={onShowAllTasks}
              />
            </div>
          )}
        </div>
      )}
      {selectedSession && (
        <div className="text-center text-gray-500 dark:text-gray-400 px-6 sm:px-4">
          <p className="font-bold text-lg sm:text-xl mb-3">{t('session.continue.title')}</p>
          <p className="text-sm sm:text-base leading-relaxed">
            {t('session.continue.description')}
          </p>

          {/* Show NextTaskBanner for existing sessions too, only if TaskMaster is installed */}
          {tasksEnabled && isTaskMasterInstalled && (
            <div className="mt-4 px-4 sm:px-0">
              <NextTaskBanner
                onStartTask={() => setInput('Start the next task')}
                onShowAllTasks={onShowAllTasks}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default EmptyStateView;
