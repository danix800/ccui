import { Plus, Trash2 } from 'lucide-react';
import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { KeyCreationForm } from '@/features/settings/components/KeyCreationForm';
import { useKeyManagement } from '@/features/settings/hooks/useKeyManagement';
import { createLogger } from '@/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';
import type { LucideIcon } from 'lucide-react';

const log = createLogger('KeyManagementSection');

type KeyItem = {
  id: string | number;
  is_active: boolean;
  created_at: string;
  last_used?: string;
} & UnknownRecord;

type KeyFormData = {
  name?: string;
  value?: string;
} & UnknownRecord;

interface KeyConfig {
  keyType: 'api-keys' | 'credentials';
  credentialType?: string;
  addButtonText: string;
  deleteConfirmMessage: string;
  createdText: string;
  lastUsedText?: string;
  activeText: string;
  inactiveText: string;
  getDisplayName: (item: KeyItem) => string;
  getDisplayValue?: (item: KeyItem) => string | null;
  onKeyCreated?: (result: unknown) => void;
  form: unknown;
}

interface KeyManagementSectionProps {
  config?: KeyConfig;
  description?: string;
  emptyMessage?: string;
  icon?: LucideIcon;
  items?: KeyItem[];
  onRefresh?: () => void;
  t?: (key: string) => string;
  title?: string;
}

/**
 * Reusable section component for managing keys/tokens
 */
export const KeyManagementSection: React.FC<KeyManagementSectionProps> = ({
  title,
  description,
  icon: Icon,
  items = [],
  emptyMessage,
  config,
  onRefresh,
  t: _t,
}) => {
  const [showForm, setShowForm] = useState<boolean>(false);

  const { createKey, deleteKey, toggleKey, creating } = useKeyManagement({
    keyType: config?.keyType ?? 'api-keys',
    credentialType: config?.credentialType,
    onRefresh,
    confirmDelete: (message: string) => confirm(message),
  });

  const handleCreate = async (formData: KeyFormData) => {
    try {
      const result = await createKey({ name: formData.name ?? '', value: formData.value });
      setShowForm(false);

      // Handle newly created key display if needed
      if (config?.onKeyCreated) {
        config.onKeyCreated(result);
      }
    } catch (_error) {
      // Error handling could be improved with proper error notifications
      log.error('failed to create key', { err: _error });
    }
  };

  const handleDelete = async (item: KeyItem) => {
    try {
      await deleteKey(String(item.id), config?.deleteConfirmMessage ?? '');
    } catch (_error) {
      log.error('failed to delete key', { err: _error });
    }
  };

  const handleToggle = async (item: KeyItem) => {
    try {
      await toggleKey(String(item.id), item.is_active);
    } catch (_error) {
      log.error('failed to toggle key', { err: _error });
    }
  };

  const renderItem = (item: KeyItem) => {
    const displayName = config?.getDisplayName(item) ?? '';
    const displayValue = config?.getDisplayValue ? config.getDisplayValue(item) : null;
    const createdAt = new Date(item.created_at).toLocaleDateString();
    const lastUsed = item.last_used ? new Date(item.last_used).toLocaleDateString() : null;

    return (
      <div key={item.id} className="flex items-center justify-between p-3 border rounded-lg">
        <div className="flex-1">
          <div className="font-medium">{displayName}</div>
          {displayValue && <code className="text-xs text-muted-foreground">{displayValue}</code>}
          <div className="text-xs text-muted-foreground mt-1">
            {config?.createdText} {createdAt}
            {lastUsed && ` • ${config?.lastUsedText} ${lastUsed}`}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={item.is_active ? 'outline' : 'secondary'}
            onClick={() => handleToggle(item)}
          >
            {item.is_active ? config?.activeText : config?.inactiveText}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => handleDelete(item)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="h-5 w-5" />}
          <h3 className="text-lg font-semibold">{title}</h3>
        </div>
        <Button size="sm" onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4 mr-1" />
          {config?.addButtonText}
        </Button>
      </div>

      <p className="text-sm text-muted-foreground mb-4">{description}</p>

      {showForm && (
        <KeyCreationForm
          onSubmit={handleCreate}
          onCancel={() => setShowForm(false)}
          config={config?.form}
          loading={creating}
        />
      )}

      <div className="space-y-2">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">{emptyMessage}</p>
        ) : (
          items.map(renderItem)
        )}
      </div>
    </div>
  );
};
