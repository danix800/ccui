// src/features/presentation/PresentationOverlay.tsx
import React, { useEffect, useState } from 'react';

import { filterMessages } from '@/features/presentation/contentFilter';
import PresentationMessage from '@/features/presentation/PresentationMessage';
import PresentationToolbar from '@/features/presentation/PresentationToolbar';

import type { FilterLevel, FontSize } from '@/features/presentation/types';
import type { AppChatMessage } from '@/types/ui-message';

interface PresentationOverlayProps {
  messages: AppChatMessage[];
  filterLevel: FilterLevel;
  fontSize: FontSize;
  toolbarVisible: boolean;
  onExit: () => void;
  onFilterChange: (level: FilterLevel) => void;
  onFontSizeChange: (size: FontSize) => void;
}

const PresentationOverlay: React.FC<PresentationOverlayProps> = ({
  messages,
  filterLevel,
  fontSize,
  toolbarVisible,
  onExit,
  onFilterChange,
  onFontSizeChange,
}) => {
  const [animateIn, setAnimateIn] = useState(false);

  useEffect(() => {
    // Trigger enter animation on next frame
    requestAnimationFrame(() => setAnimateIn(true));
  }, []);

  const filtered = filterMessages(messages, filterLevel);

  return (
    <div
      className={`fixed inset-0 z-[9999] bg-white dark:bg-gray-950 transition-opacity duration-300 ${
        animateIn ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Scrollable message area */}
      <div className="h-full overflow-y-auto">
        <div
          className={`max-w-4xl mx-auto px-6 py-12 transition-transform duration-300 ${
            animateIn ? 'scale-100' : 'scale-95'
          }`}
        >
          {filtered.length === 0 ? (
            <div className="text-center text-gray-400 dark:text-gray-500 mt-20 text-lg">
              No messages to display with current filter.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <PresentationMessage key={item.message.id || idx} item={item} fontSize={fontSize} />
            ))
          )}

          {/* Bottom padding for toolbar */}
          <div className="h-24" />
        </div>
      </div>

      {/* Toolbar */}
      <PresentationToolbar
        visible={toolbarVisible}
        filterLevel={filterLevel}
        fontSize={fontSize}
        onExit={onExit}
        onFilterChange={onFilterChange}
        onFontSizeChange={onFontSizeChange}
      />
    </div>
  );
};

export default PresentationOverlay;
