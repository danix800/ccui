import { Button } from '../../../components/ui/button';
import { Copy, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ApiKey, Message } from '../../../types/domain';

interface NewApiKeyAlertProps {
  copiedKey?: string;
  newlyCreatedKey?: string;
  onCopy?: () => void;
  onDismiss?: () => void;
}

const NewApiKeyAlert: React.FC<NewApiKeyAlertProps> = ({ 
  newlyCreatedKey,
  copiedKey,
  onCopy,
  onDismiss
 }) => {
  const { t } = useTranslation('settings');

  if (!newlyCreatedKey) return null;

  return (
    <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
      <h4 className="font-semibold text-yellow-500 mb-2">
        {t('apiKeys.newKey.alertTitle')}
      </h4>
      <p className="text-sm text-muted-foreground mb-3">
        {t('apiKeys.newKey.alertMessage')}
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 px-3 py-2 bg-background/50 rounded font-mono text-sm break-all">
          {newlyCreatedKey.apiKey}
        </code>
        <Button
          size="sm"
          variant="outline"
          onClick={() => onCopy(newlyCreatedKey.apiKey, 'new')}
        >
          {copiedKey === 'new' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="mt-3"
        onClick={onDismiss}
      >
        {t('apiKeys.newKey.iveSavedIt')}
      </Button>
    </div>
  );
}

export default NewApiKeyAlert;