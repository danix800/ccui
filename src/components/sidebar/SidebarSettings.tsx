import { Settings } from 'lucide-react';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';

import type { SessionStatus } from '@/features/chat/hooks/useSessions';

interface SidebarSettingsProps {
  onShowSettings?: () => void;
  activeSessions?: Record<string, SessionStatus>;
}

const SidebarSettings: React.FC<SidebarSettingsProps> = ({ onShowSettings, activeSessions }) => {
  const { t } = useTranslation('sidebar');

  const runningCount = useMemo(() => {
    if (!activeSessions) return 0;
    return Object.values(activeSessions).filter((s) => s.status === 'running').length;
  }, [activeSessions]);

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
          {runningCount > 0 && (
            <span className="ml-auto inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-blue-500/15 text-blue-500 text-xs font-medium">
              {runningCount}
            </span>
          )}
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
          {runningCount > 0 && (
            <span className="ml-auto inline-flex items-center justify-center min-w-[1rem] h-4 px-1 rounded-full bg-blue-500/15 text-blue-500 text-[10px] font-medium">
              {runningCount}
            </span>
          )}
        </Button>
      </div>
    </div>
  );
};

export default SidebarSettings;
