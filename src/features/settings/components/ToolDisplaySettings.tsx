import { BookOpen, Maximize2, Eye, Brain, Terminal } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

interface ToolDisplaySettingsProps {
  autoExpandTools?: boolean;
  onAutoExpandChange?: (expand: boolean) => void;
  expandKnowledge?: boolean;
  onExpandKnowledgeChange?: (expand: boolean) => void;
  onShowRawParametersChange?: (show: boolean) => void;
  onShowBashOutputChange?: (show: boolean) => void;
  onShowThinkingChange?: (show: boolean) => void;
  showRawParameters?: boolean;
  showBashOutput?: boolean;
  showThinking?: boolean;
}

const ToolDisplaySettings: React.FC<ToolDisplaySettingsProps> = ({
  autoExpandTools,
  onAutoExpandChange,
  expandKnowledge,
  onExpandKnowledgeChange,
  showRawParameters,
  onShowRawParametersChange,
  showBashOutput,
  onShowBashOutputChange,
  showThinking,
  onShowThinkingChange,
}: ToolDisplaySettingsProps) => {
  const { t } = useTranslation('settings');

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('quickSettings.sections.toolDisplay')}
      </h4>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <Maximize2 className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.autoExpandTools')}
        </span>
        <input
          type="checkbox"
          checked={autoExpandTools}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onAutoExpandChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <BookOpen className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.expandKnowledge')}
        </span>
        <input
          type="checkbox"
          checked={expandKnowledge}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onExpandKnowledgeChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <Eye className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.showRawParameters')}
        </span>
        <input
          type="checkbox"
          checked={showRawParameters}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onShowRawParametersChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <Terminal className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.showBashOutput')}
        </span>
        <input
          type="checkbox"
          checked={showBashOutput}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onShowBashOutputChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <Brain className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.showThinking')}
        </span>
        <input
          type="checkbox"
          checked={showThinking}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onShowThinkingChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>
    </div>
  );
};

export default ToolDisplaySettings;
