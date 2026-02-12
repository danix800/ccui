import { useTranslation } from 'react-i18next';

import { Button } from '../../../../components/ui/button';

interface QuickAddButtonsProps {
  disabledItems?: string[];
  items?: string[];
  onAdd?: (item: string) => void;
  type?: string;
}

export const QuickAddButtons: React.FC<QuickAddButtonsProps> = ({
  items,
  onAdd,
  disabledItems = [],
  type = 'tools',
}) => {
  const { t } = useTranslation('settings');

  const labelKey =
    type === 'commands'
      ? 'permissions.allowedCommands.quickAdd'
      : 'permissions.allowedTools.quickAdd';

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{t(labelKey)}</p>
      <div className="flex flex-wrap gap-2">
        {items?.map((item) => (
          <Button
            key={item}
            variant="outline"
            size="sm"
            onClick={() => onAdd?.(item)}
            disabled={disabledItems.includes(item)}
            className="text-xs h-8"
          >
            {item}
          </Button>
        ))}
      </div>
    </div>
  );
};
