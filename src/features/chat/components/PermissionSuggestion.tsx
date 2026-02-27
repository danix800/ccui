import React from 'react';

type PermissionGrantState = 'idle' | 'pending' | 'granted' | 'error';

type PermissionSuggestionData = {
  isAllowed: boolean;
  toolName: string;
  entry: string;
};

interface PermissionSuggestionProps {
  onGrantPermission?: () => void;
  onShowSettings?: () => void;
  permissionGrantState?: PermissionGrantState;
  permissionSuggestion?: PermissionSuggestionData;
}

/**
 * PermissionSuggestion component - Renders permission suggestion UI for Claude permissions
 * @component
 */
const PermissionSuggestion: React.FC<PermissionSuggestionProps> = ({
  permissionSuggestion,
  permissionGrantState,
  onGrantPermission,
  onShowSettings,
}: PermissionSuggestionProps) => {
  if (!permissionSuggestion) return null;

  return (
    <div className="mt-4 border-t border-red-200/60 dark:border-red-800/60 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onGrantPermission}
          disabled={permissionSuggestion.isAllowed || permissionGrantState === 'granted'}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
            permissionSuggestion.isAllowed || permissionGrantState === 'granted'
              ? 'bg-green-100 dark:bg-green-900/30 border-green-300/70 dark:border-green-800/60 text-green-800 dark:text-green-200 cursor-default'
              : 'bg-white/80 dark:bg-gray-900/40 border-red-300/70 dark:border-red-800/60 text-red-700 dark:text-red-200 hover:bg-white dark:hover:bg-gray-900/70'
          }`}
        >
          {permissionSuggestion.isAllowed || permissionGrantState === 'granted'
            ? 'Permission added'
            : `Grant permission for ${permissionSuggestion.toolName}`}
        </button>
        {onShowSettings && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShowSettings();
            }}
            className="text-xs text-red-700 dark:text-red-200 underline hover:text-red-800 dark:hover:text-red-100"
          >
            Open settings
          </button>
        )}
      </div>
      <div className="mt-2 text-xs text-red-700/90 dark:text-red-200/80">
        Adds <span className="font-mono">{permissionSuggestion.entry}</span> to Allowed Tools.
      </div>
      {permissionGrantState === 'error' && (
        <div className="mt-2 text-xs text-red-700 dark:text-red-200">
          Unable to update permissions. Please try again.
        </div>
      )}
      {(permissionSuggestion.isAllowed || permissionGrantState === 'granted') && (
        <div className="mt-2 text-xs text-green-700 dark:text-green-200">
          Permission saved. Retry the request to use the tool.
        </div>
      )}
    </div>
  );
};

export default PermissionSuggestion;
