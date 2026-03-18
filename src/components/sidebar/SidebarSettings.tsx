import { Settings } from 'lucide-react';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';

import type { SessionStatus } from '@/features/chat/hooks/useSessions';
import type { ProjectViewModel } from '@shared/models';

interface SidebarSettingsProps {
  onShowSettings?: () => void;
  activeSessions?: Record<string, SessionStatus>;
  projects?: ProjectViewModel[];
}

const SidebarSettings: React.FC<SidebarSettingsProps> = ({
  onShowSettings,
  activeSessions,
  projects,
}) => {
  const { t } = useTranslation('sidebar');

  const { totalProjects, activeProjects, runningCount } = useMemo(() => {
    const total = (projects ?? []).length;

    if (!activeSessions) return { totalProjects: total, activeProjects: 0, runningCount: 0 };

    const activeEntries = Object.values(activeSessions).filter(
      (s) => s.status === 'running' || s.status === 'waiting_input'
    );
    const running = activeEntries.length;

    const activeProjectPaths = new Set(activeEntries.map((s) => s.projectPath).filter(Boolean));

    return { totalProjects: total, activeProjects: activeProjectPaths.size, runningCount: running };
  }, [activeSessions, projects]);

  return (
    <div className="md:p-2 md:border-t md:border-border flex-shrink-0">
      {/* Mobile Settings */}
      <div className="md:hidden p-4 pb-20 border-t border-border/50 space-y-2">
        {/* Settings Button - Mobile */}
        <button
          data-testid="settings-button"
          className="w-full h-14 bg-muted/50 hover:bg-muted/70 rounded-2xl flex items-center justify-start gap-4 px-4 active:scale-[0.98] transition-all duration-150"
          onClick={onShowSettings}
        >
          <div className="w-10 h-10 rounded-2xl bg-background/80 flex items-center justify-center">
            <Settings className="w-5 h-5 text-muted-foreground" />
          </div>
          <span className="text-lg font-medium text-foreground">{t('actions.settings')}</span>
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground font-medium">
            <span>{totalProjects}</span>
            <span className="text-muted-foreground/50">·</span>
            <span className={activeProjects > 0 ? 'text-blue-500' : ''}>{activeProjects}</span>
            <span className="text-muted-foreground/50">·</span>
            <span className={runningCount > 0 ? 'text-blue-500' : ''}>{runningCount}</span>
          </span>
        </button>
      </div>

      {/* Desktop Settings */}
      <div className="hidden md:flex flex-col gap-1">
        {/* Settings Button - Desktop */}
        <Button
          data-testid="settings-button"
          variant="ghost"
          className="w-full justify-start gap-2 p-2 h-auto font-normal text-muted-foreground hover:text-foreground hover:bg-accent transition-colors duration-200"
          onClick={onShowSettings}
        >
          <Settings className="w-3 h-3" />
          <span className="text-xs">{t('actions.settings')}</span>
          <span className="ml-auto inline-flex items-center gap-0.5 text-[10px] text-muted-foreground font-medium">
            <span>{totalProjects}</span>
            <span className="text-muted-foreground/50">·</span>
            <span className={activeProjects > 0 ? 'text-blue-500' : ''}>{activeProjects}</span>
            <span className="text-muted-foreground/50">·</span>
            <span className={runningCount > 0 ? 'text-blue-500' : ''}>{runningCount}</span>
          </span>
        </Button>
      </div>
    </div>
  );
};

export default SidebarSettings;
