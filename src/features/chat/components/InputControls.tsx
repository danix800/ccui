import { Loader2, Mic, MicOff, Paperclip, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSpeechRecognition } from '@/hooks/useSpeechRecognition';
import { useStreamingASR } from '@/hooks/useStreamingASR';
import { authenticatedFetch } from '@/utils/api';

interface InputControlsProps {
  hasInput?: boolean | string;
  isLoading?: boolean;
  onAttachFiles?: () => void;
  onClear?: () => void;
  onSubmit?: (e: React.FormEvent | React.MouseEvent | React.TouchEvent) => void;
  onTranscript?: (text: string) => void;
  /** Replace input with streaming text (unlike onTranscript which appends) */
  onStreamingUpdate?: (text: string) => void;
  sendByCtrlEnter?: boolean;
}

/**
 * InputControls component for chat input buttons
 * Baidu-style layout: all buttons in a horizontal row at the bottom-right
 */
const InputControls: React.FC<InputControlsProps> = ({
  onAttachFiles,
  onClear,
  onTranscript,
  onStreamingUpdate,
  onSubmit,
  isLoading: _isLoading,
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

  // Double-tap Ctrl to toggle voice input (active whenever this component is mounted = chat page)
  const lastCtrlUp = useRef(0);
  const ctrlAlone = useRef(true);
  const toggleRef = useRef(toggleListening);
  toggleRef.current = toggleListening;

  useEffect(() => {
    if (!isSupported) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        ctrlAlone.current = true;
      } else if (e.ctrlKey || e.metaKey) {
        // Another key pressed while Ctrl held → it's a combo, not a solo tap
        ctrlAlone.current = false;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Control') return;
      if (!ctrlAlone.current) return;

      const now = Date.now();
      if (now - lastCtrlUp.current < 300) {
        toggleRef.current();
        lastCtrlUp.current = 0; // reset to avoid triple-tap re-trigger
      } else {
        lastCtrlUp.current = now;
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [isSupported]);

  const isBusy = isListening || isTranscribing;
  const hasError = error !== 'none';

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

  const getMicColor = () => {
    if (isTranscribing) return 'text-blue-500';
    if (isListening && hasError) return 'text-amber-500 animate-pulse';
    if (isListening) return 'text-red-500 animate-pulse';
    return 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300';
  };

  return (
    <>
      {/* Status indicator above input */}
      {isListening && !hasError && (
        <div className="absolute -top-8 left-4 right-4 text-xs text-red-500 dark:text-red-400 truncate pointer-events-none">
          {t('input.recording', 'Recording...')}
        </div>
      )}
      {isTranscribing && (
        <div className="absolute -top-8 left-4 right-4 text-xs text-blue-500 dark:text-blue-400 truncate pointer-events-none">
          {t('input.transcribing', 'Transcribing...')}
        </div>
      )}

      {/* Speech recognition error indicator */}
      {hasError && (
        <div className="absolute -top-8 left-4 right-4 text-xs text-amber-500 dark:text-amber-400 truncate pointer-events-none">
          {error === 'not-allowed' && t('input.speechNotAllowed', 'Mic access denied')}
          {error === 'no-mic' && t('input.speechNoMic', 'No microphone found')}
          {error === 'no-https' && t('input.speechNoHttps', 'HTTPS required for mic')}
          {error === 'transcription-failed' &&
            t('input.speechTranscriptionFailed', 'Transcription failed')}
        </div>
      )}

      {/* Right-side button bar */}
      <div className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {/* Clear input */}
        {hasInput && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onClear?.();
            }}
            className="p-2 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            title={t('input.clear', 'Clear input')}
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Mic button */}
        {isSupported && (
          <button
            type="button"
            onClick={toggleListening}
            disabled={isTranscribing}
            className={`p-2 rounded-full transition-all duration-200 ${getMicColor()} hover:bg-gray-100 dark:hover:bg-gray-700 ${isTranscribing ? 'cursor-not-allowed' : ''}`}
            title={getMicTitle()}
          >
            {getMicIcon()}
          </button>
        )}

        {/* Attach files (images/videos) */}
        <button
          type="button"
          onClick={onAttachFiles}
          className="p-2 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          title={t('input.attachFiles', 'Attach files')}
        >
          <Paperclip className="w-5 h-5" />
        </button>

        {/* Send button */}
        <button
          data-testid="send-button"
          type="submit"
          disabled={!hasInput || isBusy}
          onMouseDown={(e) => {
            e.preventDefault();
            onSubmit?.(e);
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            onSubmit?.(e);
          }}
          className="ml-0.5 w-10 h-10 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 dark:disabled:bg-gray-600 disabled:cursor-not-allowed rounded-full flex items-center justify-center transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:ring-offset-gray-800"
        >
          <svg
            className="w-4 h-4 text-white transform rotate-90"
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
      </div>

      {/* Hint text inside input box at bottom - Desktop only */}
      <div
        className={`absolute bottom-1 left-4 right-4 text-xs text-gray-400 dark:text-gray-500 pointer-events-none hidden sm:block transition-opacity duration-200 ${
          hasInput ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {sendByCtrlEnter ? t('input.hintText.ctrlEnter') : t('input.hintText.enter')}
      </div>
    </>
  );
};

export default React.memo(InputControls);
