import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  shortcutConfigToSymbol,
  useKeyboardShortcutConfig,
} from '@/hooks/useKeyboardShortcutConfig';

import type {
  ShortcutAction,
  ShortcutConfig,
  ShortcutEntry,
  ShortcutModifiers,
} from '@/hooks/useKeyboardShortcutConfig';

const GROUP_IDS = ['fab', 'tabs', 'sidebar', 'settings', 'help'] as const;

function RecordingOverlay({
  onRecord,
  onCancel,
  t,
}: {
  onRecord: (config: ShortcutConfig) => void;
  onCancel: () => void;
  t: (key: string) => string;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Ignore standalone modifier keys
      if (['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) return;

      const modifiers: ShortcutModifiers = {
        meta: e.metaKey,
        ctrl: e.ctrlKey,
        shift: e.shiftKey,
        alt: e.altKey,
      };

      // Require at least one modifier
      if (!modifiers.meta && !modifiers.ctrl && !modifiers.shift && !modifiers.alt) return;

      onRecord({ modifiers, key: e.key.toLowerCase() });
    };

    const escHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', escHandler, true);
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', escHandler, true);
      window.removeEventListener('keydown', handler);
    };
  }, [onRecord, onCancel]);

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50">
      <div className="bg-background border border-border rounded-lg p-6 shadow-xl text-center max-w-sm">
        <p className="text-lg font-medium mb-2">{t('shortcuts.recording.title')}</p>
        <p className="text-sm text-muted-foreground mb-4">{t('shortcuts.recording.description')}</p>
        <button
          onClick={onCancel}
          className="px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
        >
          {t('shortcuts.cancel')}
        </button>
      </div>
    </div>
  );
}

function ShortcutRow({
  entry,
  isConflicting,
  onEdit,
  t,
}: {
  entry: ShortcutEntry;
  isConflicting: boolean;
  onEdit: (action: ShortcutAction) => void;
  t: (key: string) => string;
}) {
  return (
    <div className="flex items-center justify-between py-2 px-3 rounded-md hover:bg-muted/50">
      <span className="text-sm">{t(`shortcuts.actions.${entry.action}`)}</span>
      <div className="flex items-center gap-2">
        <kbd
          className={`px-2 py-1 text-xs font-mono rounded border ${
            isConflicting
              ? 'border-red-500 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400'
              : 'border-border bg-muted'
          }`}
        >
          {shortcutConfigToSymbol(entry.config)}
        </kbd>
        <button
          onClick={() => onEdit(entry.action)}
          className="px-2 py-1 text-xs border border-border rounded hover:bg-muted"
        >
          {t('shortcuts.edit')}
        </button>
      </div>
    </div>
  );
}

const KeyboardShortcutsSettings: React.FC = () => {
  const { t } = useTranslation('settings');
  const { shortcuts, updateShortcut, resetToDefaults, conflicts } = useKeyboardShortcutConfig();
  const [recordingAction, setRecordingAction] = useState<ShortcutAction | null>(null);

  const conflictingActions = new Set<ShortcutAction>();
  for (const actions of conflicts.values()) {
    for (const action of actions) {
      conflictingActions.add(action);
    }
  }

  const handleRecord = useCallback(
    (config: ShortcutConfig) => {
      if (recordingAction) {
        updateShortcut(recordingAction, config);
        setRecordingAction(null);
      }
    },
    [recordingAction, updateShortcut]
  );

  const handleCancel = useCallback(() => {
    setRecordingAction(null);
  }, []);

  // Group shortcuts
  const groups = GROUP_IDS.map((groupId) => ({
    id: groupId,
    label: t(`shortcuts.groups.${groupId}`),
    entries: shortcuts.filter((s) => s.group === groupId),
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-medium">{t('shortcuts.title')}</h3>
          <p className="text-sm text-muted-foreground mt-1">{t('shortcuts.description')}</p>
        </div>
        <button
          onClick={resetToDefaults}
          className="px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
        >
          {t('shortcuts.resetToDefaults')}
        </button>
      </div>

      {conflicts.size > 0 && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md p-3">
          <p className="text-sm text-red-600 dark:text-red-400 font-medium">
            {t('shortcuts.conflicts.title')}
          </p>
          <p className="text-xs text-red-500 dark:text-red-400 mt-1">
            {t('shortcuts.conflicts.description')}
          </p>
        </div>
      )}

      {groups.map((group) => (
        <div key={group.id}>
          <h4 className="text-sm font-medium text-muted-foreground mb-2 uppercase tracking-wider">
            {group.label}
          </h4>
          <div className="border border-border rounded-md divide-y divide-border">
            {group.entries.map((entry) => (
              <ShortcutRow
                key={entry.action}
                entry={entry}
                isConflicting={conflictingActions.has(entry.action)}
                onEdit={setRecordingAction}
                t={t}
              />
            ))}
          </div>
        </div>
      ))}

      {recordingAction && (
        <RecordingOverlay onRecord={handleRecord} onCancel={handleCancel} t={t} />
      )}
    </div>
  );
};

export default KeyboardShortcutsSettings;
