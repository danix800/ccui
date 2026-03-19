import React, { useCallback, useEffect, useState } from 'react';

import {
  SHORTCUT_GROUPS,
  shortcutConfigToSymbol,
  useKeyboardShortcutConfig,
} from '@/hooks/useKeyboardShortcutConfig';

import type {
  ShortcutAction,
  ShortcutConfig,
  ShortcutEntry,
  ShortcutModifiers,
} from '@/hooks/useKeyboardShortcutConfig';

function RecordingOverlay({
  onRecord,
  onCancel,
}: {
  onRecord: (config: ShortcutConfig) => void;
  onCancel: () => void;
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
        <p className="text-lg font-medium mb-2">Press new shortcut</p>
        <p className="text-sm text-muted-foreground mb-4">
          Press the key combination you want to use, or Escape to cancel.
        </p>
        <button
          onClick={onCancel}
          className="px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function ShortcutRow({
  entry,
  isConflicting,
  onEdit,
}: {
  entry: ShortcutEntry;
  isConflicting: boolean;
  onEdit: (action: ShortcutAction) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2 px-3 rounded-md hover:bg-muted/50">
      <span className="text-sm">{entry.label}</span>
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
          Edit
        </button>
      </div>
    </div>
  );
}

const KeyboardShortcutsSettings: React.FC = () => {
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
  const groups = Object.entries(SHORTCUT_GROUPS).map(([groupId, groupLabel]) => ({
    id: groupId,
    label: groupLabel,
    entries: shortcuts.filter((s) => s.group === groupId),
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-medium">Keyboard Shortcuts</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Customize keyboard shortcuts. Default prefix: ⌃⌘⇧ (Ctrl+Cmd+Shift).
          </p>
        </div>
        <button
          onClick={resetToDefaults}
          className="px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
        >
          Reset to Defaults
        </button>
      </div>

      {conflicts.size > 0 && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md p-3">
          <p className="text-sm text-red-600 dark:text-red-400 font-medium">
            Shortcut conflicts detected
          </p>
          <p className="text-xs text-red-500 dark:text-red-400 mt-1">
            The following shortcuts share the same key combination. Only the first match will
            trigger.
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
              />
            ))}
          </div>
        </div>
      ))}

      {recordingAction && <RecordingOverlay onRecord={handleRecord} onCancel={handleCancel} />}
    </div>
  );
};

export default KeyboardShortcutsSettings;
