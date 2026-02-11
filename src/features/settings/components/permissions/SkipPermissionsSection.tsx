import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Permission } from '../../../../types/domain';

interface SkipPermissionsSectionProps {
  agent?: string;
  setSkipPermissions?: (skip: boolean) => void;
  skipPermissions?: boolean;
}

export const SkipPermissionsSection: React.FC<SkipPermissionsSectionProps> = ({
  skipPermissions,
  setSkipPermissions,
  agent = 'claude',
}) => {
  const { t } = useTranslation('settings');

  const checkboxColor = agent === 'cursor' ? 'purple' : 'blue';
  const descriptionKey =
    agent === 'cursor'
      ? 'permissions.skipPermissions.cursorDescription'
      : 'permissions.skipPermissions.claudeDescription';

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <AlertTriangle className="w-5 h-5 text-orange-500" />
        <h3 className="text-lg font-medium text-foreground">{t('permissions.title')}</h3>
      </div>
      <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={skipPermissions}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setSkipPermissions?.(e.target.checked)
            }
            className={`w-4 h-4 text-${checkboxColor}-600 bg-gray-100 dark:bg-gray-700 border-gray-300 dark:border-gray-600 rounded focus:ring-${checkboxColor}-500 focus:ring-2`}
          />
          <div>
            <div className="font-medium text-orange-900 dark:text-orange-100">
              {t('permissions.skipPermissions.label')}
            </div>
            <div className="text-sm text-orange-700 dark:text-orange-300">{t(descriptionKey)}</div>
          </div>
        </label>
      </div>
    </div>
  );
};
