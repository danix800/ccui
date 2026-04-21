import { Languages, PanelBottomClose } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

interface InputSettingsProps {
  onSendByCtrlEnterChange?: (send: boolean) => void;
  sendByCtrlEnter?: boolean;
  inputAutoHide?: boolean;
  onInputAutoHideChange?: (v: boolean) => void;
}

const InputSettings: React.FC<InputSettingsProps> = ({
  sendByCtrlEnter,
  onSendByCtrlEnterChange,
  inputAutoHide,
  onInputAutoHideChange,
}: InputSettingsProps) => {
  const { t } = useTranslation('settings');

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('quickSettings.sections.inputSettings')}
      </h4>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <Languages className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.sendByCtrlEnter')}
        </span>
        <input
          type="checkbox"
          checked={sendByCtrlEnter}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onSendByCtrlEnterChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>
      <p className="text-xs text-gray-500 dark:text-gray-400 ml-3">
        {t('quickSettings.sendByCtrlEnterDescription')}
      </p>

      <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          <PanelBottomClose className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('quickSettings.inputAutoHide')}
        </span>
        <input
          type="checkbox"
          checked={inputAutoHide}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onInputAutoHideChange?.(e.target.checked)
          }
          className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 focus:ring-2 dark:focus:ring-blue-400 bg-gray-100 dark:bg-gray-800 checked:bg-blue-600 dark:checked:bg-blue-600"
        />
      </label>
      <p className="text-xs text-gray-500 dark:text-gray-400 ml-3">
        {t('quickSettings.inputAutoHideDescription')}
      </p>
    </div>
  );
};

export default InputSettings;
