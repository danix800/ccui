import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Plus, Trash2 } from 'lucide-react';
import { KeyCreationForm } from './KeyCreationForm';
import { useKeyManagement } from '../hooks/useKeyManagement';
import React from 'react';
import type { Message } from '../../../types/domain';

interface KeyManagementSectionProps {
  config?: any;
  description?: string;
  emptyMessage?: any;
  icon?: any;
  items?: any[];
  onRefresh?: () => void;
  t?: any;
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
  t
 }) => {
  const [showForm, setShowForm] = useState<boolean>(false);

  const { createKey, deleteKey, toggleKey, creating } = useKeyManagement({
    keyType: config.keyType,
    credentialType: config.credentialType,
    onRefresh,
    confirmDelete: (message) => confirm(message)
  });

  const handleCreate = async (formData) => {
    try {
      const result = await createKey(formData);
      setShowForm(false);

      // Handle newly created key display if needed
      if (config.onKeyCreated) {
        config.onKeyCreated(result);
      }
    } catch (error) {
      // Error handling could be improved with proper error notifications
      console.error('Failed to create key:', error);
    }
  };

  const handleDelete = async (item) => {
    try {
      await deleteKey(item.id, config.deleteConfirmMessage);
    } catch (error) {
      console.error('Failed to delete key:', error);
    }
  };

  const handleToggle = async (item) => {
    try {
      await toggleKey(item.id, item.is_active);
    } catch (error) {
      console.error('Failed to toggle key:', error);
    }
  };

  const renderItem = (item) => {
    const displayName = config.getDisplayName(item);
    const displayValue = config.getDisplayValue ? config.getDisplayValue(item) : null;
    const createdAt = new Date(item.created_at).toLocaleDateString();
    const lastUsed = item.last_used ? new Date(item.last_used).toLocaleDateString() : null;

    return (
      <div
        key={item.id}
        className="flex items-center justify-between p-3 border rounded-lg"
      >
        <div className="flex-1">
          <div className="font-medium">{displayName}</div>
          {displayValue && (
            <code className="text-xs text-muted-foreground">{displayValue}</code>
          )}
          <div className="text-xs text-muted-foreground mt-1">
            {config.createdText} {createdAt}
            {lastUsed && ` • ${config.lastUsedText} ${lastUsed}`}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={item.is_active ? 'outline' : 'secondary'}
            onClick={() => handleToggle(item)}
          >
            {item.is_active ? config.activeText : config.inactiveText}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => handleDelete(item)}
          >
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
          <Icon className="h-5 w-5" />
          <h3 className="text-lg font-semibold">{title}</h3>
        </div>
        <Button
          size="sm"
          onClick={() => setShowForm(!showForm)}
        >
          <Plus className="h-4 w-4 mr-1" />
          {config.addButtonText}
        </Button>
      </div>

      <p className="text-sm text-muted-foreground mb-4">
        {description}
      </p>

      {showForm && (
        <KeyCreationForm
          onSubmit={handleCreate}
          onCancel={() => setShowForm(false)}
          config={config.form}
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
}