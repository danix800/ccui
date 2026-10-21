/**
 * TabNavigation.jsx - Tab navigation component
 */

import { Bookmark as BookmarkIcon, GitBranch } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import BookmarksPopover from '@/components/BookmarksPopover';
import ClaudeLogo from '@/components/ClaudeLogo';
import CodexLogo from '@/components/CodexLogo';
import CursorLogo from '@/components/CursorLogo';
import DshLogo from '@/components/DshLogo';
import OpencodeLogo from '@/components/OpencodeLogo';
import Tooltip from '@/components/Tooltip';

import type { Bookmark } from '@/hooks/useBookmarks';

type SelectedProject = {
  displayName?: string;
  gitInfo?: { branch: string; isWorktree: boolean };
};

type SelectedSession = {
  provider?: string;
  summary?: string | null;
};

interface TabNavigationProps {
  activeTab: string;
  bookmarkState?: {
    count: number;
    list: Bookmark[];
    chatMessages: Array<{ id?: string | number; content?: string | unknown }>;
    onNavigate: (messageId: string, messageIndex?: number) => void;
    onRemove: (messageId: string) => void;
  } | null;
  inboxSlot?: React.ReactNode;
  isMobile?: boolean;
  onMenuClick?: () => void;
  selectedProject?: SelectedProject;
  selectedSession?: SelectedSession | null;
  setActiveTab: (tab: string) => void;
  shouldShowTasksTab: boolean;
}

const TabNavigation: React.FC<TabNavigationProps> = ({
  activeTab,
  setActiveTab,
  bookmarkState,
  selectedSession,
  selectedProject,
  shouldShowTasksTab,
  isMobile,
  onMenuClick,
  inboxSlot,
}) => {
  const { t } = useTranslation();
  const [showBookmarks, setShowBookmarks] = useState(false);
  const bookmarkBtnRef = useRef<HTMLButtonElement>(null);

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
              ) : selectedSession.provider === 'dsh' ? (
                <DshLogo className="w-4 h-4" />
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
                <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
                  <span className="truncate">
                    {selectedProject!.displayName}
                    {selectedProject?.gitInfo && (
                      <span
                        className={`ml-1 text-gray-400 dark:text-gray-500${selectedProject.gitInfo.isWorktree ? ' italic' : ''}`}
                      >
                        • <GitBranch className="w-3 h-3 inline -mt-px" />{' '}
                        {selectedProject.gitInfo.branch}
                      </span>
                    )}
                  </span>
                  {bookmarkState && (
                    <div className="flex-shrink-0">
                      <button
                        ref={bookmarkBtnRef}
                        onClick={() => setShowBookmarks(!showBookmarks)}
                        className="relative p-0.5 rounded text-gray-400 hover:text-blue-500 transition-colors"
                        title="Bookmarks"
                      >
                        <BookmarkIcon className="w-3.5 h-3.5" />
                        {bookmarkState.count > 0 && (
                          <span className="absolute -top-0.5 -right-1 min-w-3.5 h-3.5 text-[9px] bg-blue-500 text-white rounded-full flex items-center justify-center leading-none">
                            {bookmarkState.count}
                          </span>
                        )}
                      </button>
                      {showBookmarks && (
                        <BookmarksPopover
                          bookmarks={bookmarkState.list}
                          chatMessages={bookmarkState.chatMessages}
                          onNavigate={bookmarkState.onNavigate}
                          onRemove={bookmarkState.onRemove}
                          onClose={() => setShowBookmarks(false)}
                          anchorRef={bookmarkBtnRef}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : activeTab === 'chat' && !selectedSession ? (
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-gray-900 dark:text-white">
                  {t('mainContent.newSession')}
                </h2>
                <div className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {selectedProject!.displayName}
                  {selectedProject?.gitInfo && (
                    <span
                      className={`ml-1 text-gray-400 dark:text-gray-500${selectedProject.gitInfo.isWorktree ? ' italic' : ''}`}
                    >
                      • <GitBranch className="w-3 h-3 inline -mt-px" />{' '}
                      {selectedProject.gitInfo.branch}
                    </span>
                  )}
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
                  {selectedProject?.gitInfo && (
                    <span
                      className={`ml-1 text-gray-400 dark:text-gray-500${selectedProject.gitInfo.isWorktree ? ' italic' : ''}`}
                    >
                      • <GitBranch className="w-3 h-3 inline -mt-px" />{' '}
                      {selectedProject.gitInfo.branch}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inbox slot — visible on all viewport widths */}
      {inboxSlot && (
        <div className="flex-shrink-0 mr-2" data-testid="inbox-slot">
          {inboxSlot}
        </div>
      )}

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
          <Tooltip content={t('tabs.editor')} position="bottom">
            <button
              onClick={() => window.dispatchEvent(new Event('toggle-editor'))}
              className="relative px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all duration-200 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700"
            >
              <span className="flex items-center gap-1 sm:gap-1.5">
                <svg
                  className="w-3 sm:w-3.5 h-3 sm:h-3.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
                </svg>
                <span className="hidden md:hidden lg:inline">{t('tabs.editor')}</span>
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
        </div>
      </div>
    </div>
  );
};

export default TabNavigation;
