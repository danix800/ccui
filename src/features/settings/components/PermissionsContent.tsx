import { Shield } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { commonClaudeTools, commonCursorCommands } from '@/constants/permissionTools';
import { HelpSection } from '@/features/settings/components/permissions/HelpSection';
import { PermissionModeCard } from '@/features/settings/components/permissions/PermissionModeCard';
import { PermissionSection } from '@/features/settings/components/permissions/PermissionSection';
import { SkipPermissionsSection } from '@/features/settings/components/permissions/SkipPermissionsSection';
import { usePermissionManagement } from '@/hooks/usePermissions';

interface PermissionsContentProps {
  agent?: string;
  allowedCommands?: string[];
  allowedTools?: string[];
  disallowedCommands?: string[];
  disallowedTools?: string[];
  newAllowedCommand?: string;
  newAllowedTool?: string;
  newDisallowedCommand?: string;
  newDisallowedTool?: string;
  permissionMode?: string;
  setAllowedCommands?: (commands: string[]) => void;
  setAllowedTools?: (tools: string[]) => void;
  setDisallowedCommands?: (commands: string[]) => void;
  setDisallowedTools?: (tools: string[]) => void;
  setNewAllowedCommand?: (command: string) => void;
  setNewAllowedTool?: (tool: string) => void;
  setNewDisallowedCommand?: (command: string) => void;
  setNewDisallowedTool?: (tool: string) => void;
  setPermissionMode?: (mode: string) => void;
  setSkipPermissions?: (skip: boolean) => void;
  skipPermissions?: boolean;
}

// Claude Permissions
interface ClaudePermissionsProps {
  skipPermissions?: boolean;
  setSkipPermissions?: (skip: boolean) => void;
  allowedTools?: string[];
  setAllowedTools?: (tools: string[]) => void;
  disallowedTools?: string[];
  setDisallowedTools?: (tools: string[]) => void;
  newAllowedTool?: string;
  setNewAllowedTool?: (tool: string) => void;
  newDisallowedTool?: string;
  setNewDisallowedTool?: (tool: string) => void;
}

function ClaudePermissions({
  skipPermissions,
  setSkipPermissions,
  allowedTools,
  setAllowedTools,
  disallowedTools,
  setDisallowedTools,
  newAllowedTool,
  setNewAllowedTool,
  newDisallowedTool,
  setNewDisallowedTool,
}: ClaudePermissionsProps) {
  const { createAddHandler, createRemoveHandler } = usePermissionManagement();

  const addAllowedTool = createAddHandler(
    allowedTools || [],
    setAllowedTools || (() => {}),
    setNewAllowedTool || (() => {})
  );
  const removeAllowedTool = createRemoveHandler(allowedTools || [], setAllowedTools || (() => {}));
  const addDisallowedTool = createAddHandler(
    disallowedTools || [],
    setDisallowedTools || (() => {}),
    setNewDisallowedTool || (() => {})
  );
  const removeDisallowedTool = createRemoveHandler(
    disallowedTools || [],
    setDisallowedTools || (() => {})
  );

  return (
    <div className="space-y-6">
      <SkipPermissionsSection
        skipPermissions={skipPermissions}
        setSkipPermissions={setSkipPermissions}
        agent="claude"
      />

      <PermissionSection
        type="allowed"
        items={allowedTools}
        onAdd={addAllowedTool}
        onRemove={removeAllowedTool}
        newItem={newAllowedTool}
        setNewItem={setNewAllowedTool}
        quickAddItems={commonClaudeTools}
        itemType="tools"
      />

      <PermissionSection
        type="blocked"
        items={disallowedTools}
        onAdd={addDisallowedTool}
        onRemove={removeDisallowedTool}
        newItem={newDisallowedTool}
        setNewItem={setNewDisallowedTool}
        itemType="tools"
      />

      <HelpSection agent="claude" />
    </div>
  );
}

// Cursor Permissions
interface CursorPermissionsProps {
  skipPermissions?: boolean;
  setSkipPermissions?: (skip: boolean) => void;
  allowedCommands?: string[];
  setAllowedCommands?: (commands: string[]) => void;
  disallowedCommands?: string[];
  setDisallowedCommands?: (commands: string[]) => void;
  newAllowedCommand?: string;
  setNewAllowedCommand?: (command: string) => void;
  newDisallowedCommand?: string;
  setNewDisallowedCommand?: (command: string) => void;
}

function CursorPermissions({
  skipPermissions,
  setSkipPermissions,
  allowedCommands,
  setAllowedCommands,
  disallowedCommands,
  setDisallowedCommands,
  newAllowedCommand,
  setNewAllowedCommand,
  newDisallowedCommand,
  setNewDisallowedCommand,
}: CursorPermissionsProps) {
  const { createAddHandler, createRemoveHandler } = usePermissionManagement();

  const addAllowedCommand = createAddHandler(
    allowedCommands || [],
    setAllowedCommands || (() => {}),
    setNewAllowedCommand || (() => {})
  );
  const removeAllowedCommand = createRemoveHandler(
    allowedCommands || [],
    setAllowedCommands || (() => {})
  );
  const addDisallowedCommand = createAddHandler(
    disallowedCommands || [],
    setDisallowedCommands || (() => {}),
    setNewDisallowedCommand || (() => {})
  );
  const removeDisallowedCommand = createRemoveHandler(
    disallowedCommands || [],
    setDisallowedCommands || (() => {})
  );

  return (
    <div className="space-y-6">
      <SkipPermissionsSection
        skipPermissions={skipPermissions}
        setSkipPermissions={setSkipPermissions}
        agent="cursor"
      />

      <PermissionSection
        type="allowed"
        items={allowedCommands}
        onAdd={addAllowedCommand}
        onRemove={removeAllowedCommand}
        newItem={newAllowedCommand}
        setNewItem={setNewAllowedCommand}
        quickAddItems={commonCursorCommands}
        itemType="commands"
      />

      <PermissionSection
        type="blocked"
        items={disallowedCommands}
        onAdd={addDisallowedCommand}
        onRemove={removeDisallowedCommand}
        newItem={newDisallowedCommand}
        setNewItem={setNewDisallowedCommand}
        itemType="commands"
      />

      <HelpSection agent="cursor" />
    </div>
  );
}

// Codex Permissions
interface CodexPermissionsProps {
  permissionMode?: string;
  setPermissionMode?: (mode: string) => void;
}

function CodexPermissions({ permissionMode, setPermissionMode }: CodexPermissionsProps) {
  const { t } = useTranslation('settings');

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-green-500" />
          <h3 className="text-lg font-medium text-foreground">
            {t('permissions.codex.permissionMode')}
          </h3>
        </div>
        <p className="text-sm text-muted-foreground">{t('permissions.codex.description')}</p>

        <PermissionModeCard
          mode="default"
          selectedMode={permissionMode}
          onSelect={setPermissionMode}
          color="gray"
        />

        <PermissionModeCard
          mode="acceptEdits"
          selectedMode={permissionMode}
          onSelect={setPermissionMode}
          color="green"
        />

        <PermissionModeCard
          mode="bypassPermissions"
          selectedMode={permissionMode}
          onSelect={setPermissionMode}
          color="orange"
        />

        {/* Technical Details */}
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            {t('permissions.codex.technicalDetails')}
          </summary>
          <div className="mt-2 p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg text-xs text-muted-foreground space-y-2">
            <p>
              <strong>{t('permissions.codex.modes.default.title')}:</strong>{' '}
              {t('permissions.codex.technicalInfo.default')}
            </p>
            <p>
              <strong>{t('permissions.codex.modes.acceptEdits.title')}:</strong>{' '}
              {t('permissions.codex.technicalInfo.acceptEdits')}
            </p>
            <p>
              <strong>{t('permissions.codex.modes.bypassPermissions.title')}:</strong>{' '}
              {t('permissions.codex.technicalInfo.bypassPermissions')}
            </p>
            <p className="text-xs opacity-75">
              {t('permissions.codex.technicalInfo.overrideNote')}
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}

// Main component
const PermissionsContent: React.FC<PermissionsContentProps> = ({ agent, ...props }) => {
  if (agent === 'claude') {
    return <ClaudePermissions {...props} />;
  }
  if (agent === 'cursor') {
    return <CursorPermissions {...props} />;
  }
  if (agent === 'codex') {
    return <CodexPermissions {...props} />;
  }
  return null;
};

export default PermissionsContent;
