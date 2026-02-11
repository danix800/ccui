import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Permission } from '../../../../types/domain';

type ColorKey = 'gray' | 'green' | 'orange';

interface PermissionModeCardProps {
  color?: ColorKey;
  mode?: string;
  onSelect?: (mode: string) => void;
  selectedMode?: string;
}

export const PermissionModeCard: React.FC<PermissionModeCardProps> = ({
  mode,
  selectedMode,
  onSelect,
  color = 'gray',
}) => {
  const { t } = useTranslation('settings');

  const colorClasses = {
    gray: {
      bg: 'bg-gray-100 dark:bg-gray-800',
      border: 'border-gray-400 dark:border-gray-500',
    },
    green: {
      bg: 'bg-green-50 dark:bg-green-900/20',
      border: 'border-green-400 dark:border-green-600',
    },
    orange: {
      bg: 'bg-orange-50 dark:bg-orange-900/20',
      border: 'border-orange-400 dark:border-orange-600',
    },
  };

  const textColorClasses = {
    gray: 'text-foreground',
    green: 'text-green-900 dark:text-green-100',
    orange: 'text-orange-900 dark:text-orange-100',
  };

  const radioColorClasses = {
    gray: 'text-green-600',
    green: 'text-green-600',
    orange: 'text-orange-600',
  };

  const isSelected = selectedMode === mode;
  const classes = isSelected
    ? colorClasses[color]
    : {
        bg: 'bg-gray-50 dark:bg-gray-900/50',
        border:
          'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600',
      };

  return (
    <div
      className={`border rounded-lg p-4 cursor-pointer transition-all ${classes.bg} ${classes.border}`}
      onClick={() => mode && onSelect?.(mode)}
    >
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="radio"
          name="codexPermissionMode"
          checked={isSelected}
          onChange={() => mode && onSelect?.(mode)}
          className={`mt-1 w-4 h-4 ${radioColorClasses[color]}`}
        />
        <div>
          <div
            className={`font-medium flex items-center gap-2 ${
              isSelected ? textColorClasses[color] : 'text-foreground'
            }`}
          >
            {t(`permissions.codex.modes.${mode}.title`)}
            {mode === 'bypassPermissions' && <AlertTriangle className="w-4 h-4" />}
          </div>
          <div
            className={`text-sm ${
              isSelected
                ? color === 'green'
                  ? 'text-green-700 dark:text-green-300'
                  : color === 'orange'
                    ? 'text-orange-700 dark:text-orange-300'
                    : 'text-muted-foreground'
                : 'text-muted-foreground'
            }`}
          >
            {t(`permissions.codex.modes.${mode}.description`)}
          </div>
        </div>
      </label>
    </div>
  );
};
