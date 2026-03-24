/**
 * TabNavigation.jsx - Tab navigation component
 */

import React from 'react';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo';
import CodexLogo from '@/components/CodexLogo';
import CursorLogo from '@/components/CursorLogo';
import OpencodeLogo from '@/components/OpencodeLogo';
import Tooltip from '@/components/Tooltip';

type SelectedProject = {
  displayName?: string;
};

type SelectedSession = {
  provider?: string;
  summary?: string | null;
};

interface TabNavigationProps {
  activeTab: string;
  isMobile?: boolean;
  isSplitEnabled?: boolean;
  onMenuClick?: () => void;
  onSplitChange?: (enabled: boolean) => void;
  selectedProject?: SelectedProject;
  selectedSession?: SelectedSession | null;
  setActiveTab: (tab: string) => void;
  shouldShowTasksTab: boolean;
}

const TabNavigation: React.FC<TabNavigationProps> = ({
  activeTab,
  setActiveTab,
  selectedSession,
  selectedProject,
  shouldShowTasksTab,
  isSplitEnabled,
  onSplitChange,
  isMobile,
  onMenuClick,
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex items-center justify-between relative">
      <div className="flex items-center space-x-2 min-w-0 flex-1">
        {isMobile && (
          <button
            onClick={onMenuClick}
            onTouchStart={(e) => {
              e.preventDefault();
              onMenuClick?.();
            }}
            className="p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 touch-manipulation active:scale-95 pwa-menu-button flex-shrink-0"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>
        )}
        <div className="min-w-0 flex items-center gap-2 flex-1 overflow-x-auto scrollbar-hide">
          {activeTab === 'chat' && selectedSession && (
            <div className="w-5 h-5 flex-shrink-0 flex items-center justify-center">
              {selectedSession.provider === 'cursor' ? (
                <CursorLogo className="w-4 h-4" />
              ) : selectedSession.provider === 'codex' ? (
                <CodexLogo className="w-4 h-4" />
              ) : selectedSession.provider === 'opencode' ? (
                <OpencodeLogo className="w-4 h-4" />
              ) : (
                <ClaudeLogo className="w-4 h-4" />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1">
            {activeTab === 'chat' && selectedSession ? (
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-gray-900 dark:text-white whitespace-nowrap overflow-x-auto scrollbar-hide">
                  {selectedSession.summary || 'New Session'}
                </h2>
                <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {selectedProject!.displayName}
                </div>
              </div>
            ) : activeTab === 'chat' && !selectedSession ? (
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-gray-900 dark:text-white">
                  {t('mainContent.newSession')}
                </h2>
                <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {selectedProject!.displayName}
                </div>
              </div>
            ) : (
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-gray-900 dark:text-white">
                  {activeTab === 'files'
                    ? t('mainContent.projectFiles')
                    : activeTab === 'git'
                      ? t('tabs.git')
                      : activeTab === 'tasks' && shouldShowTasksTab
                        ? 'TaskMaster'
                        : activeTab === 'archives'
                          ? t('tabs.archives', 'Archives')
                          : 'Project'}
                </h2>
                <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {selectedProject!.displayName}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modern Tab Navigation - Right Side */}
      <div className="flex-shrink-0 hidden sm:block">
        <div className="relative flex bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
          <Tooltip content={t('tabs.chat')} position="bottom">
            <button
              onClick={() => setActiveTab('chat')}
              className={`relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md ${
                activeTab === 'chat'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <span className="flex items-center gap-1 sm:gap-1.5">
                <svg
                  className="w-3 sm:w-3.5 h-3 sm:h-3.5"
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
                <span className="hidden md:hidden lg:inline">{t('tabs.chat')}</span>
              </span>
            </button>
          </Tooltip>
          {/* CLI tab temporarily hidden
          <Tooltip content={t('tabs.cli')} position="bottom">
            <button
              onClick={() => setActiveTab('cli')}
              className={`relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all duration-200 ${
                activeTab === 'cli'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <span className="flex items-center gap-1 sm:gap-1.5">
                <svg
                  className="w-3 sm:w-3.5 h-3 sm:h-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z"
                  />
                </svg>
                <span className="hidden md:hidden lg:inline">{t('tabs.cli')}</span>
              </span>
            </button>
          </Tooltip>
          */}
          <Tooltip content={t('tabs.files')} position="bottom">
            <button
              onClick={() => setActiveTab('files')}
              className={`relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all duration-200 ${
                activeTab === 'files'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <span className="flex items-center gap-1 sm:gap-1.5">
                <svg
                  className="w-3 sm:w-3.5 h-3 sm:h-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-5l-2-2H5a2 2 0 00-2 2z"
                  />
                </svg>
                <span className="hidden md:hidden lg:inline">{t('tabs.files')}</span>
              </span>
            </button>
          </Tooltip>
          <Tooltip content={t('tabs.git')} position="bottom">
            <button
              onClick={() => setActiveTab('git')}
              className={`relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all duration-200 ${
                activeTab === 'git'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <span className="flex items-center gap-1 sm:gap-1.5">
                <svg
                  className="w-3 sm:w-3.5 h-3 sm:h-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg>
                <span className="hidden md:hidden lg:inline">{t('tabs.git')}</span>
              </span>
            </button>
          </Tooltip>
          {shouldShowTasksTab && (
            <Tooltip content={t('tabs.tasks')} position="bottom">
              <button
                onClick={() => setActiveTab('tasks')}
                className={`relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all duration-200 ${
                  activeTab === 'tasks'
                    ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                <span className="flex items-center gap-1 sm:gap-1.5">
                  <svg
                    className="w-3 sm:w-3.5 h-3 sm:h-3.5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                    />
                  </svg>
                  <span className="hidden md:hidden lg:inline">{t('tabs.tasks')}</span>
                </span>
              </button>
            </Tooltip>
          )}
          <Tooltip content={t('tabs.archives', 'Archives')} position="bottom">
            <button
              onClick={() => setActiveTab('archives')}
              className={`relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all duration-200 ${
                activeTab === 'archives'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <span className="flex items-center gap-1 sm:gap-1.5">
                <svg
                  className="w-3 sm:w-3.5 h-3 sm:h-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4"
                  />
                </svg>
                <span className="hidden md:hidden lg:inline">{t('tabs.archives', 'Archives')}</span>
              </span>
            </button>
          </Tooltip>
          {/* Split View Toggle - Only show on large screens */}
          {!isMobile && activeTab === 'chat' && (
            <Tooltip
              content={
                isSplitEnabled
                  ? t('splitView.disable', 'Exit split view')
                  : t('splitView.enable', 'Split view')
              }
              position="bottom"
            >
              <button
                onClick={() => onSplitChange?.(!isSplitEnabled)}
                className={`relative px-3 py-2 text-sm font-medium rounded-lg transition-all duration-200 ml-2 ${
                  isSplitEnabled
                    ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 ring-1 ring-blue-300 dark:ring-blue-700'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                <span className="flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7"
                    />
                  </svg>
                  <span className="hidden sm:inline">{t('tabs.split', 'Split')}</span>
                </span>
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  );
};

export default TabNavigation;
