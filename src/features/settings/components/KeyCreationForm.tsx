import { Eye, EyeOff } from 'lucide-react';
import React, { useState } from 'react';

import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';

type KeyCreationFormConfig = {
  requiresValue: boolean;
  namePlaceholder: string;
  valuePlaceholder: string;
  loadingText: string;
  submitText: string;
  cancelText: string;
};

interface KeyCreationFormProps {
  config?: unknown;
  loading?: boolean;
  onCancel?: () => void;
  onSubmit?: (formData: { name: string; value: string }) => void;
}

/**
 * Reusable form component for creating keys/tokens
 */
export const KeyCreationForm: React.FC<KeyCreationFormProps> = ({
  onSubmit,
  onCancel,
  config,
  loading = false,
}) => {
  const configData = config as KeyCreationFormConfig;
  const [formData, setFormData] = useState({
    name: '',
    value: '',
  });
  const [showValue, setShowValue] = useState<boolean>(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || (configData.requiresValue && !formData.value.trim())) {
      return;
    }
    onSubmit?.(formData);
  };

  const handleCancel = async (): Promise<void> => {
    setFormData({ name: '', value: '' });
    setShowValue(false);
    onCancel?.();
  };

  return (
    <div className="mb-4 p-4 border rounded-lg bg-card">
      <form onSubmit={handleSubmit}>
        <Input
          placeholder={configData.namePlaceholder}
          value={formData.name}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            setFormData((prev) => ({ ...prev, name: e.target.value }))
          }
          className="mb-2"
          disabled={loading}
        />

        {configData.requiresValue && (
          <div className="relative">
            <Input
              type={showValue ? 'text' : 'password'}
              placeholder={configData.valuePlaceholder}
              value={formData.value}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setFormData((prev) => ({ ...prev, value: e.target.value }))
              }
              className="mb-2 pr-10"
              disabled={loading}
            />
            <button
              type="button"
              onClick={() => setShowValue(!showValue)}
              className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
              disabled={loading}
            >
              {showValue ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        )}

        <div className="flex gap-2">
          <Button type="submit" disabled={loading}>
            {loading ? configData.loadingText : configData.submitText}
          </Button>
          <Button type="button" variant="outline" onClick={handleCancel} disabled={loading}>
            {configData.cancelText}
          </Button>
        </div>
      </form>
    </div>
  );
};
