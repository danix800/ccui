import { useTranslation } from 'react-i18next';

import { Button } from '../../../components/ui/button';

interface SettingsFooterProps {
  isSaving?: boolean;
  onClose?: () => void;
  saveSettings?: () => void;
  saveStatus?: 'success' | 'error' | null;
}

const SettingsFooter: React.FC<SettingsFooterProps> = ({
  saveStatus,
  isSaving,
  onClose,
  saveSettings,
}) => {
  const { t } = useTranslation('settings');

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-4 md:p-6 border-t border-border flex-shrink-0 gap-3 pb-safe-area-inset-bottom">
      <div className="flex items-center justify-center sm:justify-start gap-2 order-2 sm:order-1">
        {saveStatus === 'success' && (
          <div className="text-green-600 dark:text-green-400 text-sm flex items-center gap-1">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
            {t('saveStatus.success')}
          </div>
        )}
        {saveStatus === 'error' && (
          <div className="text-red-600 dark:text-red-400 text-sm flex items-center gap-1">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                clipRule="evenodd"
              />
            </svg>
            {t('saveStatus.error')}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 order-1 sm:order-2">
        <Button
          variant="outline"
          onClick={onClose}
          disabled={isSaving}
          className="flex-1 sm:flex-none h-10 touch-manipulation"
        >
          {t('footerActions.cancel')}
        </Button>
        <Button
          onClick={saveSettings}
          disabled={isSaving}
          className="flex-1 sm:flex-none h-10 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 touch-manipulation"
        >
          {isSaving ? (
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              {t('saveStatus.saving')}
            </div>
          ) : (
            t('footerActions.save')
          )}
        </Button>
      </div>
    </div>
  );
};

export default SettingsFooter;
