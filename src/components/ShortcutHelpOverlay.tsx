import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  shortcutConfigToSymbol,
  useKeyboardShortcutConfig,
} from '@/hooks/useKeyboardShortcutConfig';

const GROUP_IDS = ['fab', 'tabs', 'sidebar', 'settings', 'help'] as const;

const ShortcutHelpOverlay: React.FC = () => {
  const { t } = useTranslation('settings');
  const { shortcuts } = useKeyboardShortcutConfig();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const handler = () => setVisible((v) => !v);
    window.addEventListener('toggle-shortcut-help', handler);
    return () => window.removeEventListener('toggle-shortcut-help', handler);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setVisible(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [visible]);

  if (!visible) return null;

  const groups = GROUP_IDS.map((groupId) => ({
    id: groupId,
    label: t(`shortcuts.groups.${groupId}`),
    entries: shortcuts.filter((s) => s.group === groupId),
  }));

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50"
      onClick={() => setVisible(false)}
    >
      <div
        className="bg-white/85 dark:bg-gray-900/85 backdrop-blur-md border border-gray-200 dark:border-gray-700 rounded-xl shadow-2xl p-5 max-w-lg w-full mx-4 max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {t('shortcuts.helpOverlay.title')}
          </h2>
          <button
            onClick={() => setVisible(false)}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div className="space-y-3">
          {groups.map((group) => (
            <div key={group.id}>
              <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                {group.label}
              </h3>
              <div className="space-y-0">
                {group.entries.map((entry) => (
                  <div
                    key={entry.action}
                    className="flex items-center justify-between py-1 px-2 rounded hover:bg-gray-50/70 dark:hover:bg-gray-800/70"
                  >
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      {t(`shortcuts.actions.${entry.action}`)}
                    </span>
                    <kbd className="px-2 py-0.5 text-xs font-mono bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded text-gray-600 dark:text-gray-400">
                      {shortcutConfigToSymbol(entry.config)}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs text-gray-400 dark:text-gray-500 mt-3 text-center">
          {t('shortcuts.helpOverlay.footer')}
        </p>
      </div>
    </div>
  );
};

export default ShortcutHelpOverlay;
