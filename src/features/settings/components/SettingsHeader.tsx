import { Button } from '../../../components/ui/button';
import { X, Settings as SettingsIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface SettingsHeaderProps {
  onClose?: () => void;
}

const SettingsHeader: React.FC<SettingsHeaderProps> = ({  onClose  }) => {
  const { t } = useTranslation('settings');

  return (
    <div className="flex items-center justify-between p-4 md:p-6 border-b border-border flex-shrink-0">
      <div className="flex items-center gap-3">
        <SettingsIcon className="w-5 h-5 md:w-6 md:h-6 text-blue-600" />
        <h2 className="text-lg md:text-xl font-semibold text-foreground">
          {t('title')}
        </h2>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onClose}
        className="text-muted-foreground hover:text-foreground touch-manipulation"
      >
        <X className="w-5 h-5" />
      </Button>
    </div>
  );
}

export default SettingsHeader;