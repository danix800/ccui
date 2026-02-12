import { Settings as SettingsIcon, Sparkles } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

interface CollapsedSidebarProps {
  onExpandSidebar: () => void;
  onShowSettings: () => void;
  updateAvailable: boolean;
  onShowVersionModal: () => void;
}

/**
 * Collapsed sidebar component with expand button, settings, and update indicator
 */
const CollapsedSidebar: React.FC<CollapsedSidebarProps> = ({
  onExpandSidebar,
  onShowSettings,
  updateAvailable,
  onShowVersionModal,
}) => {
  const { t } = useTranslation('common');

  return (
    <div className="h-full flex flex-col items-center py-4 gap-4">
      {/* Expand Button */}
      <button
        onClick={onExpandSidebar}
        className="p-2 hover:bg-accent rounded-md transition-colors duration-200 group"
        aria-label={t('versionUpdate.ariaLabels.showSidebar')}
        title={t('versionUpdate.ariaLabels.showSidebar')}
      >
        <svg
          className="w-5 h-5 text-foreground group-hover:scale-110 transition-transform"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M13 5l7 7-7 7M5 5l7 7-7 7"
          />
        </svg>
      </button>

      {/* Settings Icon */}
      <button
        onClick={onShowSettings}
        className="p-2 hover:bg-accent rounded-md transition-colors duration-200"
        aria-label={t('versionUpdate.ariaLabels.settings')}
        title={t('versionUpdate.ariaLabels.settings')}
      >
        <SettingsIcon className="w-5 h-5 text-muted-foreground hover:text-foreground transition-colors" />
      </button>

      {/* Update Indicator */}
      {updateAvailable && (
        <button
          onClick={onShowVersionModal}
          className="relative p-2 hover:bg-accent rounded-md transition-colors duration-200"
          aria-label={t('versionUpdate.ariaLabels.updateAvailable')}
          title={t('versionUpdate.ariaLabels.updateAvailable')}
        >
          <Sparkles className="w-5 h-5 text-blue-500" />
          <span className="absolute top-1 right-1 w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
        </button>
      )}
    </div>
  );
};

export default CollapsedSidebar;
