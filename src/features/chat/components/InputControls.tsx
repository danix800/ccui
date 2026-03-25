import { Loader2, Mic, MicOff } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSpeechRecognition } from '@/hooks/useSpeechRecognition';
import { useStreamingASR } from '@/hooks/useStreamingASR';
import { authenticatedFetch } from '@/utils/api';

interface InputControlsProps {
  hasInput?: boolean | string;
  isLoading?: boolean;
  onImageUpload?: () => void;
  onClear?: () => void;
  onSubmit?: (e: React.FormEvent | React.MouseEvent | React.TouchEvent) => void;
  onTranscript?: (text: string) => void;
  /** Replace input with streaming text (unlike onTranscript which appends) */
  onStreamingUpdate?: (text: string) => void;
  sendByCtrlEnter?: boolean;
}

/**
 * InputControls component for chat input buttons
 * Contains image upload button, mic button, and send button
 */
const InputControls: React.FC<InputControlsProps> = ({
  onImageUpload,
  onClear,
  onTranscript,
  onStreamingUpdate,
  onSubmit,
  isLoading,
  hasInput,
  sendByCtrlEnter,
}) => {
  const { t } = useTranslation('chat');

  const [asrEngine, setAsrEngine] = useState<'whisper' | 'dashscope'>('whisper');

  useEffect(() => {
    authenticatedFetch('/api/asr-config')
      .then((r) => r.json())
      .then((data) => {
        if (data.engine === 'dashscope') setAsrEngine('dashscope');
      })
      .catch(() => {}); // default to whisper
  }, []);

  const whisper = useSpeechRecognition({ onResult: onTranscript });
  const streaming = useStreamingASR({
    onResult: onStreamingUpdate,
    onPartial: (confirmed, pending) => {
      onStreamingUpdate?.(confirmed + pending);
    },
  });
  const asr = asrEngine === 'dashscope' ? streaming : whisper;

  const { isListening, isTranscribing, isSupported, startListening, stopListening, error } = asr;

  const toggleListening = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const isBusy = isListening || isTranscribing;
  const hasError = error !== 'none';

  const getMicButtonStyle = () => {
    if (isTranscribing) return 'bg-blue-500 text-white hover:bg-blue-600';
    if (isListening && hasError) return 'bg-amber-500 text-white animate-pulse hover:bg-amber-600';
    if (isListening) return 'bg-red-500 text-white animate-pulse hover:bg-red-600';
    return 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700';
  };

  const getMicIcon = () => {
    if (isTranscribing) return <Loader2 className="w-5 h-5 animate-spin" />;
    if (isListening) return <MicOff className="w-5 h-5" />;
    return <Mic className="w-5 h-5" />;
  };

  const getMicTitle = () => {
    if (isTranscribing) return t('input.transcribing', 'Transcribing...');
    if (isListening) return t('input.stopRecording', 'Stop recording');
    return t('input.startRecording', 'Start recording');
  };

  return (
    <>
      {/* Image upload button */}
      <button
        type="button"
        onClick={onImageUpload}
        className="absolute left-2 top-1/2 transform -translate-y-1/2 p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
        title={t('input.attachImages')}
      >
        <svg
          className="w-5 h-5 text-gray-500"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      </button>

      {/* Status indicator above input */}
      {isListening && !hasError && (
        <div className="absolute -top-8 left-12 right-16 text-xs text-red-500 dark:text-red-400 truncate pointer-events-none">
          {t('input.recording', 'Recording...')}
        </div>
      )}
      {isTranscribing && (
        <div className="absolute -top-8 left-12 right-16 text-xs text-blue-500 dark:text-blue-400 truncate pointer-events-none">
          {t('input.transcribing', 'Transcribing...')}
        </div>
      )}

      {/* Speech recognition error indicator */}
      {hasError && (
        <div className="absolute -top-8 left-12 right-16 text-xs text-amber-500 dark:text-amber-400 truncate pointer-events-none">
          {error === 'not-allowed' && t('input.speechNotAllowed', 'Mic access denied')}
          {error === 'no-mic' && t('input.speechNoMic', 'No microphone found')}
          {error === 'no-https' && t('input.speechNoHttps', 'HTTPS required for mic')}
          {error === 'transcription-failed' &&
            t('input.speechTranscriptionFailed', 'Transcription failed')}
        </div>
      )}

      {/* Mic button - MediaRecorder + Whisper */}
      {isSupported && (
        <button
          type="button"
          onClick={toggleListening}
          disabled={isTranscribing}
          className={`absolute right-16 top-1/2 transform -translate-y-1/2 p-2 rounded-full transition-all duration-200 ${getMicButtonStyle()} ${isTranscribing ? 'cursor-not-allowed' : ''}`}
          title={getMicTitle()}
        >
          {getMicIcon()}
        </button>
      )}

      {/* Clear input button - positioned left of mic button when mic is visible */}
      {hasInput && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onClear?.();
          }}
          className={`absolute top-1/2 transform -translate-y-1/2 p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors ${isSupported ? 'right-[6.5rem]' : 'right-16'}`}
          title={t('input.clear', 'Clear input')}
        >
          <svg
            className="w-4 h-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      )}

      {/* Send button */}
      <button
        data-testid="send-button"
        type="submit"
        disabled={!hasInput || isLoading || isBusy}
        onMouseDown={(e) => {
          e.preventDefault();
          onSubmit?.(e);
        }}
        onTouchStart={(e) => {
          e.preventDefault();
          onSubmit?.(e);
        }}
        className="absolute right-2 top-1/2 transform -translate-y-1/2 w-12 h-12 sm:w-12 sm:h-12 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed rounded-full flex items-center justify-center transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:ring-offset-gray-800"
      >
        <svg
          className="w-4 h-4 sm:w-5 sm:h-5 text-white transform rotate-90"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
          />
        </svg>
      </button>

      {/* Hint text inside input box at bottom - Desktop only */}
      <div
        className={`absolute bottom-1 left-12 right-14 sm:right-40 text-xs text-gray-400 dark:text-gray-500 pointer-events-none hidden sm:block transition-opacity duration-200 ${
          hasInput ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {sendByCtrlEnter ? t('input.hintText.ctrlEnter') : t('input.hintText.enter')}
      </div>
    </>
  );
};

export default React.memo(InputControls);
