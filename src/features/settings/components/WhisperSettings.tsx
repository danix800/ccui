import React, { useState } from 'react';
import { Mic, Sparkles, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const WhisperSettings = () => {
  const { t } = useTranslation('settings');
  const [whisperMode, setWhisperMode] = useState<string>(() => {
    return localStorage.getItem('whisperMode') || 'default';
  });

  const handleWhisperModeChange = (mode: string) => {
    setWhisperMode(mode);
    localStorage.setItem('whisperMode', mode);
    window.dispatchEvent(new Event('whisperModeChanged'));
  };

  return (
    <div className="space-y-2" style={{ display: 'none' }}>
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('quickSettings.sections.whisperDictation')}
      </h4>

      <div className="space-y-2">
        <label className="flex items-start p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
          <input
            type="radio"
            name="whisperMode"
            value="default"
            checked={whisperMode === 'default'}
            onChange={() => handleWhisperModeChange('default')}
            className="mt-0.5 h-4 w-4 border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 dark:focus:ring-blue-400 dark:bg-gray-800 dark:checked:bg-blue-600"
          />
          <div className="ml-3 flex-1">
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white">
              <Mic className="h-4 w-4 text-gray-600 dark:text-gray-400" />
              {t('quickSettings.whisper.modes.default')}
            </span>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {t('quickSettings.whisper.modes.defaultDescription')}
            </p>
          </div>
        </label>

        <label className="flex items-start p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
          <input
            type="radio"
            name="whisperMode"
            value="prompt"
            checked={whisperMode === 'prompt'}
            onChange={() => handleWhisperModeChange('prompt')}
            className="mt-0.5 h-4 w-4 border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 dark:focus:ring-blue-400 dark:bg-gray-800 dark:checked:bg-blue-600"
          />
          <div className="ml-3 flex-1">
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white">
              <Sparkles className="h-4 w-4 text-gray-600 dark:text-gray-400" />
              {t('quickSettings.whisper.modes.prompt')}
            </span>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {t('quickSettings.whisper.modes.promptDescription')}
            </p>
          </div>
        </label>

        <label className="flex items-start p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
          <input
            type="radio"
            name="whisperMode"
            value="vibe"
            checked={
              whisperMode === 'vibe' ||
              whisperMode === 'instructions' ||
              whisperMode === 'architect'
            }
            onChange={() => handleWhisperModeChange('vibe')}
            className="mt-0.5 h-4 w-4 border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 dark:focus:ring-blue-400 dark:bg-gray-800 dark:checked:bg-blue-600"
          />
          <div className="ml-3 flex-1">
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white">
              <FileText className="h-4 w-4 text-gray-600 dark:text-gray-400" />
              {t('quickSettings.whisper.modes.vibe')}
            </span>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {t('quickSettings.whisper.modes.vibeDescription')}
            </p>
          </div>
        </label>
      </div>
    </div>
  );
};

export default WhisperSettings;
