import { Settings as SettingsIcon } from 'lucide-react';
import React from 'react';

interface CollapsedSidebarProps {
  onExpandSidebar: () => void;
  onShowSettings: () => void;
}

/**
 * Collapsed sidebar component with expand button and settings
 */
const CollapsedSidebar: React.FC<CollapsedSidebarProps> = ({ onExpandSidebar, onShowSettings }) => {
  return (
    <div className="h-full flex flex-col items-center py-4 gap-4">
      {/* Expand Button */}
      <button
        onClick={onExpandSidebar}
        className="p-2 hover:bg-accent rounded-md transition-colors duration-200 group"
        aria-label="Show sidebar"
        title="Show sidebar"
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
        aria-label="Settings"
        title="Settings"
      >
        <SettingsIcon className="w-5 h-5 text-muted-foreground hover:text-foreground transition-colors" />
      </button>
    </div>
  );
};

export default CollapsedSidebar;
