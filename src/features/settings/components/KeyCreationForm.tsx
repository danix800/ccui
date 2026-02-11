import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Eye, EyeOff } from 'lucide-react';
import React from 'react';

interface KeyCreationFormProps {
  config?: any;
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
  const [formData, setFormData] = useState({
    name: '',
    value: '',
  });
  const [showValue, setShowValue] = useState<boolean>(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || (config.requiresValue && !formData.value.trim())) {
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
          placeholder={config.namePlaceholder}
          value={formData.name}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            setFormData((prev) => ({ ...prev, name: e.target.value }))
          }
          className="mb-2"
          disabled={loading}
        />

        {config.requiresValue && (
          <div className="relative">
            <Input
              type={showValue ? 'text' : 'password'}
              placeholder={config.valuePlaceholder}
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
            {loading ? config.loadingText : config.submitText}
          </Button>
          <Button type="button" variant="outline" onClick={handleCancel} disabled={loading}>
            {config.cancelText}
          </Button>
        </div>
      </form>
    </div>
  );
};
