import React from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';

import type { ReleaseInfo } from '@/types/hooks';

interface VersionUpdateNotificationProps {
  latestVersion?: string;
  onShowVersionModal?: () => void;
  releaseInfo?: ReleaseInfo | null;
  updateAvailable?: boolean | null;
}

const VersionUpdateNotification: React.FC<VersionUpdateNotificationProps> = ({
  updateAvailable,
  onShowVersionModal,
  releaseInfo,
  latestVersion,
}) => {
  const { t } = useTranslation('sidebar');

  if (!updateAvailable) return null;

  return (
    <div className="md:p-2 border-t border-border/50 flex-shrink-0">
      {/* Desktop Version Notification */}
      <div className="hidden md:block">
        <Button
          variant="ghost"
          className="w-full justify-start gap-3 p-3 h-auto font-normal text-left hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors duration-200 border border-blue-200 dark:border-blue-700 rounded-lg mb-2"
          onClick={onShowVersionModal}
        >
          <div className="relative">
            <svg
              className="w-4 h-4 text-blue-600 dark:text-blue-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10"
              />
            </svg>
            <div className="absolute -top-1 -right-1 w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-blue-700 dark:text-blue-300">
              {releaseInfo?.title || `Version ${latestVersion}`}
            </div>
            <div className="text-xs text-blue-600 dark:text-blue-400">
              {t('version.updateAvailable')}
            </div>
          </div>
        </Button>
      </div>

      {/* Mobile Version Notification */}
      <div className="md:hidden p-3 pb-2">
        <button
          className="w-full h-12 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-xl flex items-center justify-start gap-3 px-4 active:scale-[0.98] transition-all duration-150"
          onClick={onShowVersionModal}
        >
          <div className="relative">
            <svg
              className="w-5 h-5 text-blue-600 dark:text-blue-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10"
              />
            </svg>
            <div className="absolute -top-1 -right-1 w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
          </div>
          <div className="min-w-0 flex-1 text-left">
            <div className="text-sm font-medium text-blue-700 dark:text-blue-300">
              {releaseInfo?.title || `Version ${latestVersion}`}
            </div>
            <div className="text-xs text-blue-600 dark:text-blue-400">
              {t('version.updateAvailable')}
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};

export default VersionUpdateNotification;
