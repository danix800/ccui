import { Button } from '../../../../components/ui/button';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Message } from '../../../../types/domain';

type ColorKey = 'green' | 'red';

interface ToolListProps {
  color?: ColorKey;
  emptyMessage?: string;
  items?: string[];
  onRemove?: (item: string) => void;
  type?: string;
}

export const ToolList: React.FC<ToolListProps> = ({
  items,
  onRemove,
  color = 'green',
  emptyMessage,
  type = 'tools',
}) => {
  const { t } = useTranslation('settings');

  const colorClasses = {
    green: {
      bg: 'bg-green-50 dark:bg-green-900/20',
      border: 'border-green-200 dark:border-green-800',
      text: 'text-green-800 dark:text-green-200',
      button: 'text-green-600 hover:text-green-700',
    },
    red: {
      bg: 'bg-red-50 dark:bg-red-900/20',
      border: 'border-red-200 dark:border-red-800',
      text: 'text-red-800 dark:text-red-200',
      button: 'text-red-600 hover:text-red-700',
    },
  };

  const classes = colorClasses[color];

  return (
    <div className="space-y-2">
      {items?.map((item) => (
        <div
          key={item}
          className={`flex items-center justify-between ${classes.bg} border ${classes.border} rounded-lg p-3`}
        >
          <span className={`font-mono text-sm ${classes.text}`}>{item}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onRemove?.(item)}
            className={classes.button}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      ))}
      {(items?.length ?? 0) === 0 && (
        <div className="text-center py-6 text-gray-500 dark:text-gray-400">{emptyMessage}</div>
      )}
    </div>
  );
};
