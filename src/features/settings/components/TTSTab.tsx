import { Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useTTS } from '@/tts/useTTS';

const TTSTab: React.FC = () => {
  const tts = useTTS();
  const { t } = useTranslation('settings');

  // Convert internal values to percentage for UI sliders
  const ratePercent = Math.round((tts.rate - 1) * 100); // 1.0 -> 0%, 1.5 -> 50%, 0.5 -> -50%
  const volumePercent = Math.round(tts.volume * 100); // 1.0 -> 100%

  // Convert percentage to internal value
  const setRatePercent = (percent: number) => {
    const rateValue = 1 + percent / 100; // -50% -> 0.5, 0% -> 1.0, 100% -> 2.0
    tts.setRate(rateValue);
  };

  const setVolumePercent = (percent: number) => {
    const volumeValue = percent / 100; // 0% -> 0, 100% -> 1.0
    tts.setVolume(volumeValue);
  };

  // Format rate as multiplier (e.g., 0.6x, 1.0x, 1.5x)
  const formatRate = (rate: number): string => {
    return `${rate.toFixed(1)}x`;
  };

  if (!tts.isSupported) {
    return <div className="text-center text-muted-foreground py-8">{t('tts.notSupported')}</div>;
  }

  return (
    <div className="space-y-6 md:space-y-8">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Volume2 className="w-6 h-6 text-blue-500" />
        <h2 className="text-xl font-semibold text-foreground">{t('tts.title')}</h2>
      </div>

      {/* Engine Selector */}
      <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
        <div className="space-y-2">
          <div className="font-medium text-foreground">{t('tts.engine.label')}</div>
          <div className="text-sm text-muted-foreground">
            {tts.selectedEngine === 'edge-tts'
              ? t('tts.edgeTTSDescription')
              : t('tts.webSpeechDescription')}
          </div>
          <select
            value={tts.selectedEngine}
            onChange={(e) => tts.setEngine(e.target.value as 'web-speech' | 'edge-tts')}
            className="text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2.5 w-full"
          >
            <option value="web-speech">{t('tts.engineWebSpeech')}</option>
            <option value="edge-tts">{t('tts.engineEdgeTTS')}</option>
          </select>
        </div>
      </div>

      {/* Voice Selector */}
      {tts.selectedEngine === 'edge-tts' && tts.voices.length > 0 && (
        <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
          <div className="space-y-2">
            <div className="font-medium text-foreground">{t('tts.voice.label')}</div>
            <div className="text-sm text-muted-foreground">{t('tts.voice.description')}</div>
            <select
              value={tts.selectedVoice?.id || ''}
              onChange={(e) => {
                const voice = tts.voices.find((v) => v.id === e.target.value);
                if (voice) tts.setVoice(voice);
              }}
              className="text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2 w-full"
            >
              {tts.voices.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Rate Control */}
      <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">{t('tts.rate.label')}</div>
              <div className="text-sm text-muted-foreground">{t('tts.rate.description')}</div>
            </div>
            <span className="text-sm font-medium text-foreground">{formatRate(tts.rate)}</span>
          </div>
          <input
            type="range"
            min="-50"
            max="100"
            step="10"
            value={ratePercent}
            onChange={(e) => setRatePercent(Number(e.target.value))}
            className="w-full h-2 bg-gray-300 dark:bg-gray-600 rounded-lg appearance-none cursor-pointer
              [&::-webkit-slider-thumb]:appearance-none
              [&::-webkit-slider-thumb]:h-4
              [&::-webkit-slider-thumb]:w-4
              [&::-webkit-slider-thumb]:rounded-full
              [&::-webkit-slider-thumb]:bg-blue-500
              [&::-webkit-slider-thumb]:cursor-pointer
              [&::-webkit-slider-thumb]:transition-colors
              [&::-webkit-slider-thumb]:hover:bg-blue-600
              [&::-moz-range-thumb]:h-4
              [&::-moz-range-thumb]:w-4
              [&::-moz-range-thumb]:rounded-full
              [&::-moz-range-thumb]:bg-blue-500
              [&::-moz-range-thumb]:cursor-pointer
              [&::-moz-range-thumb]:border-0
              [&::-moz-range-thumb]:hover:bg-blue-600
              [&::-moz-range-track]:bg-gray-300
              [&::-moz-range-track]:dark:bg-gray-600
              [&::-moz-range-track]:rounded-lg
              [&::-moz-range-track]:h-2"
          />
        </div>
      </div>

      {/* Volume Control */}
      <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium text-foreground">{t('tts.volume.label')}</div>
              <div className="text-sm text-muted-foreground">{t('tts.volume.description')}</div>
            </div>
            <span className="text-sm font-medium text-foreground">{volumePercent}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            step="10"
            value={volumePercent}
            onChange={(e) => setVolumePercent(Number(e.target.value))}
            className="w-full h-2 bg-gray-300 dark:bg-gray-600 rounded-lg appearance-none cursor-pointer
              [&::-webkit-slider-thumb]:appearance-none
              [&::-webkit-slider-thumb]:h-4
              [&::-webkit-slider-thumb]:w-4
              [&::-webkit-slider-thumb]:rounded-full
              [&::-webkit-slider-thumb]:bg-blue-500
              [&::-webkit-slider-thumb]:cursor-pointer
              [&::-webkit-slider-thumb]:transition-colors
              [&::-webkit-slider-thumb]:hover:bg-blue-600
              [&::-moz-range-thumb]:h-4
              [&::-moz-range-thumb]:w-4
              [&::-moz-range-thumb]:rounded-full
              [&::-moz-range-thumb]:bg-blue-500
              [&::-moz-range-thumb]:cursor-pointer
              [&::-moz-range-thumb]:border-0
              [&::-moz-range-thumb]:hover:bg-blue-600
              [&::-moz-range-track]:bg-gray-300
              [&::-moz-range-track]:dark:bg-gray-600
              [&::-moz-range-track]:rounded-lg
              [&::-moz-range-track]:h-2"
          />
        </div>
      </div>

      {/* Auto-read Toggle */}
      <div className="bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-medium text-foreground">{t('tts.autoRead.label')}</div>
            <div className="text-sm text-muted-foreground">{t('tts.autoRead.description')}</div>
          </div>
          <button
            onClick={tts.toggleAutoRead}
            className={`relative inline-flex h-8 w-14 items-center rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900 ${
              tts.autoReadEnabled ? 'bg-blue-500' : 'bg-gray-200 dark:bg-gray-700'
            }`}
            role="switch"
            aria-checked={tts.autoReadEnabled}
            aria-label="Toggle auto-read"
          >
            <span className="sr-only">Toggle auto-read</span>
            <span
              className={`${
                tts.autoReadEnabled ? 'translate-x-7' : 'translate-x-1'
              } inline-block h-6 w-6 transform rounded-full bg-white shadow-lg transition-transform duration-200`}
            />
          </button>
        </div>
      </div>

      {/* Test Button */}
      <div className="flex gap-2">
        <button
          onClick={tts.stop}
          disabled={tts.state !== 'playing'}
          className="flex-1 px-4 py-2 text-sm font-medium text-foreground bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {t('tts.stop')}
        </button>
        <button
          onClick={() => tts.speak('test', t('tts.testText'), 'notebook')}
          disabled={!tts.selectedVoice || tts.state === 'playing'}
          className="flex-1 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 rounded-lg transition-colors"
        >
          {t('tts.test')}
        </button>
      </div>
    </div>
  );
};

export default TTSTab;
