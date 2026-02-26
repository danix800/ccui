import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';

interface GitHubCredentialFormProps {
  description?: string;
  name: string;
  onCancel?: () => void;
  onSubmit?: (e: React.FormEvent) => void;
  setDescription: (value: string) => void;
  setName: (value: string) => void;
  setShowToken: (value: boolean) => void;
  setToken: (value: string) => void;
  showToken?: boolean;
  token?: string;
}

const GitHubCredentialForm: React.FC<GitHubCredentialFormProps> = ({
  name,
  setName,
  token,
  setToken,
  description,
  setDescription,
  showToken,
  setShowToken,
  onSubmit,
  onCancel,
}) => {
  const { t } = useTranslation('settings');

  return (
    <div className="mb-4 p-4 border rounded-lg bg-card space-y-3">
      <Input
        placeholder={t('apiKeys.github.form.namePlaceholder')}
        value={name}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
      />

      <div className="relative">
        <Input
          type={showToken ? 'text' : 'password'}
          placeholder={t('apiKeys.github.form.tokenPlaceholder')}
          value={token}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setToken(e.target.value)}
          className="pr-10"
        />
        <button
          type="button"
          onClick={() => setShowToken(!showToken)}
          className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
        >
          {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      <Input
        placeholder={t('apiKeys.github.form.descriptionPlaceholder')}
        value={description}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDescription(e.target.value)}
      />

      <div className="flex gap-2">
        <Button onClick={onSubmit}>{t('apiKeys.github.form.addButton')}</Button>
        <Button variant="outline" onClick={onCancel}>
          {t('apiKeys.github.form.cancelButton')}
        </Button>
      </div>

      <a
        href="https://github.com/settings/tokens"
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-primary hover:underline block"
      >
        {t('apiKeys.github.form.howToCreate')}
      </a>
    </div>
  );
};

export default GitHubCredentialForm;
