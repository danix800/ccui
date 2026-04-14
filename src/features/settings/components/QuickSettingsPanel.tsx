// QuickSettingsPanel.tsx - Simplified version with only Dark Mode toggle
import { Settings2, Moon, Sun } from 'lucide-react';
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';
import DraggableHandle from '@/features/settings/components/DraggableHandle';

interface QuickSettingsPanelProps {
  isMobile?: boolean;
  isOpen: boolean;
  onToggle: (isOpen: boolean) => void;
}

const QuickSettingsPanel: React.FC<QuickSettingsPanelProps> = ({
  isOpen,
  onToggle,
  isMobile,
}: QuickSettingsPanelProps) => {
  const { t } = useTranslation('settings');
  const { isDarkMode, toggleDarkMode } = useTheme();
  const [localIsOpen, setLocalIsOpen] = useState<boolean>(isOpen);

  useEffect(() => {
    setLocalIsOpen(isOpen);
  }, [isOpen]);

  const handleToggle = async (): Promise<void> => {
    const newState = !localIsOpen;
    setLocalIsOpen(newState);
    onToggle(newState);
  };

  return (
    <>
      {/* Pull Tab - Combined drag handle and toggle button */}
      <DraggableHandle isOpen={localIsOpen} onToggle={handleToggle} isMobile={isMobile} />

      {/* Panel */}
      <div
        className={`fixed top-0 right-0 h-auto bg-background border-l border-border shadow-xl transform transition-transform duration-150 ease-out z-40 ${
          localIsOpen ? 'translate-x-0' : 'translate-x-full'
        } ${isMobile ? 'h-screen' : ''}`}
      >
        <div className="flex flex-col">
          {/* Header */}
          <div className="p-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-gray-600 dark:text-gray-400" />
              {t('quickSettings.title')}
            </h3>
          </div>

          {/* Quick Settings Content - Only Dark Mode */}
          <div className="p-3 min-w-[240px]">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
                {isDarkMode ? (
                  <Moon className="h-4 w-4 text-gray-600 dark:text-gray-400" />
                ) : (
                  <Sun className="h-4 w-4 text-gray-600 dark:text-gray-400" />
                )}
                {t('quickSettings.darkMode')}
              </span>
              <button
                onClick={toggleDarkMode}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  isDarkMode ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    isDarkMode ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {t('settings.appearance.description', 'More settings in Settings panel')}
            </p>
          </div>
        </div>
      </div>

      {/* Backdrop */}
      {localIsOpen && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-30 transition-opacity duration-150 ease-out"
          onClick={handleToggle}
        />
      )}
    </>
  );
};

export default QuickSettingsPanel;
