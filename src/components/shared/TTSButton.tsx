// src/components/shared/TTSButton.tsx
import { Pause, Volume2 } from 'lucide-react';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useTTS } from '@/tts/useTTS';

interface TTSButtonProps {
  /** Unique ID for this content (e.g. message ID) */
  contentId: string;
  /** Text content to speak */
  text: string;
  /** Additional CSS classes */
  className?: string;
}

const TTSButton: React.FC<TTSButtonProps> = ({ contentId, text, className = '' }) => {
  const { t } = useTranslation('chat');
  const { speak, pause, resume, stop, state, currentId, isSupported } = useTTS();

  const isThisPlaying = currentId === contentId && state === 'playing';
  const isThisPaused = currentId === contentId && state === 'paused';
  const isActive = isThisPlaying || isThisPaused;

  const handleClick = useCallback(() => {
    if (isThisPlaying) {
      pause();
    } else if (isThisPaused) {
      resume();
    } else {
      // Stop any current playback, start this one
      if (state !== 'idle') stop();
      speak(contentId, text);
    }
  }, [isThisPlaying, isThisPaused, state, pause, resume, stop, speak, contentId, text]);

  if (!isSupported) return null;

  const title = isThisPlaying
    ? t('tts.pause', 'Pause')
    : isThisPaused
      ? t('tts.resume', 'Resume')
      : t('tts.speak', 'Read aloud');

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`p-1.5 rounded-md transition-all ${
        isActive
          ? 'text-blue-500 dark:text-blue-400 !opacity-100'
          : 'text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
      } ${className}`}
      title={title}
      aria-label={title}
    >
      {isThisPlaying ? (
        // Animated sound wave icon
        <span className="flex items-center gap-[2px] w-3.5 h-3.5 justify-center">
          <span className="w-[2px] h-2 bg-current rounded-full animate-[tts-bar1_0.8s_ease-in-out_infinite]" />
          <span className="w-[2px] h-3 bg-current rounded-full animate-[tts-bar2_0.8s_ease-in-out_infinite_0.2s]" />
          <span className="w-[2px] h-1.5 bg-current rounded-full animate-[tts-bar3_0.8s_ease-in-out_infinite_0.4s]" />
        </span>
      ) : isThisPaused ? (
        <Pause className="w-3.5 h-3.5" />
      ) : (
        <Volume2 className="w-3.5 h-3.5" />
      )}
    </button>
  );
};

export default TTSButton;
