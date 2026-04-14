import { Moon, Sun } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import LanguageSelector from '@/components/LanguageSelector';
import { useTheme } from '@/contexts/useTheme';
import DarkModeToggle from '@/features/settings/components/DarkModeToggle';

const AppearanceSettings = () => {
  const { t } = useTranslation('settings');
  const { isDarkMode } = useTheme();

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('quickSettings.sections.appearance')}
      </h4>

      <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          {isDarkMode ? (
            <Moon className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          ) : (
            <Sun className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          )}
          {t('quickSettings.darkMode')}
        </span>
        <DarkModeToggle />
      </div>

      {/* Language Selector */}
      <div>
        <LanguageSelector compact={true} />
      </div>
    </div>
  );
};

export default AppearanceSettings;
