// src/features/presentation/PresentationToolbar.tsx
import React from 'react';
import { useTranslation } from 'react-i18next';

import type { FilterLevel, FontSize } from '@/features/presentation/types';

interface PresentationToolbarProps {
  visible: boolean;
  filterLevel: FilterLevel;
  fontSize: FontSize;
  onExit: () => void;
  onFilterChange: (level: FilterLevel) => void;
  onFontSizeChange: (size: FontSize) => void;
}

const FONT_LABELS: Record<FontSize, string> = {
  normal: 'A',
  large: 'A+',
  xlarge: 'A++',
};

const PresentationToolbar: React.FC<PresentationToolbarProps> = ({
  visible,
  filterLevel,
  fontSize,
  onExit,
  onFilterChange,
  onFontSizeChange,
}) => {
  const { t } = useTranslation('chat');
  const filterLevels: FilterLevel[] = ['all', 'smart', 'conversation'];
  const fontSizes: FontSize[] = ['normal', 'large', 'xlarge'];

  const filterLabels: Record<FilterLevel, string> = {
    all: t('fab.filterAll', 'All'),
    smart: t('fab.filterSmart', 'Smart'),
    conversation: t('fab.filterChat', 'Chat'),
  };

  return (
    <div
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[10000] transition-all duration-300 ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
      }`}
    >
      <div className="flex items-center gap-4 px-5 py-2.5 rounded-full bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border border-gray-200 dark:border-gray-700 shadow-2xl">
        {/* Exit button */}
        <button
          onClick={onExit}
          className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors text-sm"
          title={t('fab.presentExitTitle', 'Exit (ESC)')}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
          <span>{t('fab.presentExit', 'Exit')}</span>
        </button>

        <div className="w-px h-5 bg-gray-200 dark:bg-gray-600" />

        {/* Font size */}
        <div className="flex items-center gap-1">
          {fontSizes.map((size) => (
            <button
              key={size}
              onClick={() => onFontSizeChange(size)}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                fontSize === size
                  ? 'bg-blue-500/20 dark:bg-blue-500/30 text-blue-600 dark:text-blue-400'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {FONT_LABELS[size]}
            </button>
          ))}
        </div>

        <div className="w-px h-5 bg-gray-200 dark:bg-gray-600" />

        {/* Filter level */}
        <div className="flex items-center gap-1">
          {filterLevels.map((level) => (
            <button
              key={level}
              onClick={() => onFilterChange(level)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                filterLevel === level
                  ? 'bg-blue-500/20 dark:bg-blue-500/30 text-blue-600 dark:text-blue-400'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {filterLabels[level]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default PresentationToolbar;
