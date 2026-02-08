import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { useTranslation } from 'react-i18next';
import type { ApiKey } from '../../../types/domain';

interface ApiKeyFormProps {
  newKeyName?: string;
  onCancel?: () => void;
  onSubmit?: (e: React.FormEvent) => void;
  setNewKeyName?: string;
}

const ApiKeyForm: React.FC<ApiKeyFormProps> = ({ 
  newKeyName,
  setNewKeyName,
  onSubmit,
  onCancel
 }) => {
  const { t } = useTranslation('settings');

  return (
    <div className="mb-4 p-4 border rounded-lg bg-card">
      <Input
        placeholder={t('apiKeys.form.placeholder')}
        value={newKeyName}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewKeyName(e.target.value)}
        className="mb-2"
      />
      <div className="flex gap-2">
        <Button onClick={onSubmit}>
          {t('apiKeys.form.createButton')}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          {t('apiKeys.form.cancelButton')}
        </Button>
      </div>
    </div>
  );
}

export default ApiKeyForm;