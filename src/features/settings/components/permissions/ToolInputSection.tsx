import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';

interface ToolInputSectionProps {
  disabled?: boolean;
  onAdd?: () => void;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  type?: string;
  value?: string;
}

export const ToolInputSection: React.FC<ToolInputSectionProps> = ({
  value,
  onChange,
  onAdd,
  placeholder,
  disabled,
  type: _type = 'tools', // 'tools' or 'commands'
}) => {
  const { t } = useTranslation('settings');

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onAdd?.();
    }
  };

  return (
    <div className="flex flex-col sm:flex-row gap-2">
      <Input
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        onKeyPress={handleKeyPress}
        className="flex-1 h-10"
      />
      <Button onClick={onAdd} disabled={disabled} size="sm" className="h-10 px-4">
        <Plus className="w-4 h-4 mr-2 sm:mr-0" />
        <span className="sm:hidden">{t('permissions.actions.add')}</span>
      </Button>
    </div>
  );
};
