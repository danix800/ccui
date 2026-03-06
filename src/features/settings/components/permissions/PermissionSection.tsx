import { Shield, AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { QuickAddButtons } from '@/features/settings/components/permissions/QuickAddButtons';
import { ToolInputSection } from '@/features/settings/components/permissions/ToolInputSection';
import { ToolList } from '@/features/settings/components/permissions/ToolList';

interface PermissionSectionProps {
  // 'allowed' or 'blocked'
  items?: string[];
  itemType?: string;
  newItem?: string;
  onAdd?: (item: string) => void;
  onRemove?: (item: string) => void;
  quickAddItems?: readonly string[];
  setNewItem?: (item: string) => void;
  type?: string;
}

export const PermissionSection: React.FC<PermissionSectionProps> = ({
  type = 'allowed', // 'allowed' or 'blocked'
  items,
  onAdd,
  onRemove,
  newItem,
  setNewItem,
  quickAddItems = [],
  itemType = 'tools', // 'tools' or 'commands'
}) => {
  const { t } = useTranslation('settings');

  const isAllowed = type === 'allowed';
  const iconColor = isAllowed ? 'text-green-500' : 'text-red-500';
  const Icon = isAllowed ? Shield : AlertTriangle;
  const listColor = isAllowed ? 'green' : 'red';

  const titleKey =
    itemType === 'commands'
      ? `permissions.${isAllowed ? 'allowedCommands' : 'blockedCommands'}.title`
      : `permissions.${isAllowed ? 'allowedTools' : 'blockedTools'}.title`;

  const descriptionKey =
    itemType === 'commands'
      ? `permissions.${isAllowed ? 'allowedCommands' : 'blockedCommands'}.description`
      : `permissions.${isAllowed ? 'allowedTools' : 'blockedTools'}.description`;

  const placeholderKey =
    itemType === 'commands'
      ? `permissions.${isAllowed ? 'allowedCommands' : 'blockedCommands'}.placeholder`
      : `permissions.${isAllowed ? 'allowedTools' : 'blockedTools'}.placeholder`;

  const emptyKey =
    itemType === 'commands'
      ? `permissions.${isAllowed ? 'allowedCommands' : 'blockedCommands'}.empty`
      : `permissions.${isAllowed ? 'allowedTools' : 'blockedTools'}.empty`;

  const handleAdd = async (): Promise<void> => {
    if (newItem) {
      onAdd?.(newItem);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Icon className={`w-5 h-5 ${iconColor}`} />
        <h3 className="text-lg font-medium text-foreground">{t(titleKey)}</h3>
      </div>
      <p className="text-sm text-muted-foreground">{t(descriptionKey)}</p>

      <ToolInputSection
        value={newItem}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewItem?.(e.target.value)}
        onAdd={handleAdd}
        placeholder={t(placeholderKey)}
        disabled={!newItem}
        type={itemType}
      />

      {isAllowed && quickAddItems && quickAddItems.length > 0 && (
        <QuickAddButtons
          items={[...quickAddItems]}
          onAdd={onAdd}
          disabledItems={items}
          type={itemType}
        />
      )}

      <ToolList
        items={items}
        onRemove={onRemove}
        color={listColor as 'green' | 'red'}
        emptyMessage={t(emptyKey)}
        type={itemType}
      />
    </div>
  );
};
