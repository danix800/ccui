import { Moon, Sun, Volume2 } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import LanguageSelector from '@/components/LanguageSelector';
import { useTheme } from '@/contexts/useTheme';
import DarkModeToggle from '@/features/settings/components/DarkModeToggle';
import { useTTS } from '@/tts/useTTS';

const TTSSettings: React.FC = () => {
  const { t } = useTranslation('settings');
  const tts = useTTS();

  if (!tts.isSupported) return null;

  return (
    <div className="space-y-2 mt-4">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('tts.title', 'Text to Speech')}
      </h4>

      {/* Engine selector */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <label className="flex items-center gap-2 text-sm text-gray-900 dark:text-white mb-2">
          <Volume2 className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('tts.engine', 'TTS Engine')}
        </label>
        <select
          value={tts.selectedEngine}
          onChange={(e) => {
            tts.setEngine(e.target.value as 'web-speech' | 'edge-tts');
          }}
          className="w-full px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
        >
          <option value="web-speech">{t('tts.engineWebSpeech', 'Browser Native')}</option>
          <option value="edge-tts">{t('tts.engineEdgeTTS', 'Edge TTS (High Quality)')}</option>
        </select>
        {tts.selectedEngine === 'edge-tts' && (
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {t('tts.edgeTTSDescription', 'High quality neural voice via Microsoft Edge')}
          </p>
        )}
      </div>

      {/* Voice selector */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <label className="flex items-center gap-2 text-sm text-gray-900 dark:text-white mb-2">
          <Volume2 className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('tts.voice', 'Voice')}
        </label>
        <select
          value={tts.selectedVoice?.id || ''}
          onChange={(e) => {
            const voice = tts.voices.find((v) => v.id === e.target.value);
            if (voice) tts.setVoice(voice);
          }}
          className="w-full px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
        >
          <option value="">{t('tts.systemDefault', 'System Default')}</option>
          {tts.voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      </div>

      {/* Rate slider */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <div className="flex items-center justify-between text-sm text-gray-900 dark:text-white mb-1">
          <span>{t('tts.rate', 'Speed')}</span>
          <span className="text-xs text-gray-500">{tts.rate.toFixed(1)}x</span>
        </div>
        <input
          type="range"
          min="0.5"
          max="2.0"
          step="0.1"
          value={tts.rate}
          onChange={(e) => tts.setRate(parseFloat(e.target.value))}
          className="w-full accent-blue-500"
        />
      </div>

      {/* Volume slider */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <div className="flex items-center justify-between text-sm text-gray-900 dark:text-white mb-1">
          <span>{t('tts.volume', 'Volume')}</span>
          <span className="text-xs text-gray-500">{Math.round(tts.volume * 100)}%</span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={tts.volume}
          onChange={(e) => tts.setVolume(parseFloat(e.target.value))}
          className="w-full accent-blue-500"
        />
      </div>

      {/* Auto-read toggle */}
      <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="text-sm text-gray-900 dark:text-white">
          {t('tts.autoRead', 'Continuous Reading')}
        </span>
        <button
          onClick={tts.toggleAutoRead}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
            tts.autoReadEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              tts.autoReadEnabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {/* Test button */}
      <button
        onClick={() =>
          tts.speak('tts-test', t('tts.testText', 'This is a TTS test. 这是语音朗读测试。'))
        }
        className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        ▶ {t('tts.testButton', 'Test Voice')}
      </button>
    </div>
  );
};

const AppearanceSettings = () => {
  const { t } = useTranslation('settings');
  const { isDarkMode } = useTheme();

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('quickSettings.sections.appearance')}
      </h4>

      <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
          {isDarkMode ? (
            <Moon className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          ) : (
            <Sun className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          )}
          {t('quickSettings.darkMode')}
        </span>
        <DarkModeToggle />
      </div>

      {/* Language Selector */}
      <div>
        <LanguageSelector compact={true} />
      </div>

      {/* TTS Settings */}
      <TTSSettings />
    </div>
  );
};

export default AppearanceSettings;
