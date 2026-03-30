import { MessageSquare, RefreshCw, FolderPlus } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { useVersionInfo } from '@/hooks/useVersionInfo';

import type { SetStateAction } from 'react';

interface SidebarHeaderProps {
  isMobile?: boolean;
  isPWA?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  onToggleSidebar?: () => void;
  setIsRefreshing: React.Dispatch<SetStateAction<boolean>>;
  setShowNewProject: React.Dispatch<SetStateAction<boolean>>;
}

const SidebarHeader: React.FC<SidebarHeaderProps> = ({
  isPWA,
  isMobile,
  onToggleSidebar,
  onRefresh,
  setShowNewProject,
  isRefreshing,
  setIsRefreshing,
}) => {
  const { t } = useTranslation('sidebar');
  const { versionInfo } = useVersionInfo();

  // Format version string for display
  // Normal: "branch:commit" | Drifted/dirty: "branch:oldCommit→newCommit*"
  let versionText = '';
  let versionColor = 'text-muted-foreground/60';
  if (versionInfo) {
    const { branch, startedCommit, headCommit, dirty, drifted } = versionInfo;
    const dirtySuffix = dirty ? '*' : '';
    if (drifted) {
      versionText = `${branch}:${startedCommit}:${headCommit}${dirtySuffix}`;
      versionColor = 'text-red-500';
    } else if (dirty) {
      versionText = `${branch}:${headCommit}${dirtySuffix}`;
      versionColor = 'text-red-500';
    } else {
      versionText = `${branch}:${headCommit}`;
      versionColor = 'text-emerald-500/70';
    }
  }

  return (
    <div className="md:p-2 md:border-b md:border-border">
      {/* Desktop Header */}
      <div className="hidden md:flex items-center justify-between">
        {import.meta.env.VITE_IS_PLATFORM === 'true' ? (
          <a
            href="https://cloudcli.ai/dashboard"
            className="flex min-w-0 items-center gap-3 hover:opacity-80 transition-opacity group"
            title={t('tooltips.viewEnvironments')}
          >
            <div className="w-8 h-8 shrink-0 bg-primary rounded-lg flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow">
              <MessageSquare className="w-4 h-4 text-primary-foreground" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-foreground">{t('app.title')}</h1>
              <p className={`text-[10px] font-mono ${versionColor} truncate`}>
                {versionText || t('app.subtitle')}
              </p>
            </div>
          </a>
        ) : (
          <a
            href="/"
            className="flex min-w-0 items-center gap-3 hover:opacity-80 transition-opacity"
          >
            <div className="w-8 h-8 shrink-0 bg-primary rounded-lg flex items-center justify-center shadow-sm">
              <MessageSquare className="w-4 h-4 text-primary-foreground" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-foreground">{t('app.title')}</h1>
              <p className={`text-[10px] font-mono ${versionColor} truncate`}>
                {versionText || t('app.subtitle')}
              </p>
            </div>
          </a>
        )}
        {onToggleSidebar && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 px-0 hover:bg-accent transition-colors duration-200"
            onClick={onToggleSidebar}
            title={t('tooltips.hideSidebar')}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 19l-7-7 7-7"
              />
            </svg>
          </Button>
        )}
      </div>

      {/* Mobile Header */}
      <div
        className="md:hidden p-3 border-b border-border"
        style={isPWA && isMobile ? { paddingTop: '16px' } : {}}
      >
        <div className="flex items-center justify-between">
          {import.meta.env.VITE_IS_PLATFORM === 'true' ? (
            <a
              href="https://cloudcli.ai/dashboard"
              className="flex items-center gap-3 active:opacity-70 transition-opacity"
              title={t('tooltips.viewEnvironments')}
            >
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                <MessageSquare className="w-4 h-4 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-foreground">{t('app.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('app.subtitle')}</p>
                {versionText && (
                  <p className={`text-[10px] font-mono ${versionColor} truncate`}>{versionText}</p>
                )}
              </div>
            </a>
          ) : (
            <a href="/" className="flex items-center gap-3 active:opacity-70 transition-opacity">
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                <MessageSquare className="w-4 h-4 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-foreground">{t('app.title')}</h1>
                {versionText && (
                  <p className={`text-[10px] font-mono ${versionColor} truncate`}>{versionText}</p>
                )}
              </div>
            </a>
          )}
          <div className="flex gap-2">
            <button
              className="w-8 h-8 rounded-md bg-background border border-border flex items-center justify-center active:scale-95 transition-all duration-150"
              onClick={async () => {
                setIsRefreshing(true);
                try {
                  await onRefresh?.();
                } finally {
                  setIsRefreshing(false);
                }
              }}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={`w-4 h-4 text-muted-foreground ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              className="w-8 h-8 rounded-md bg-primary text-primary-foreground flex items-center justify-center active:scale-95 transition-all duration-150"
              onClick={() => setShowNewProject(true)}
            >
              <FolderPlus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SidebarHeader;
