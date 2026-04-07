import { Mic, Loader2, Brain } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';

import { useStreamingASR } from '@/hooks/useStreamingASR';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { transcribeWithWhisper } from '@/utils/whisper';

const log = createLogger('MicButton');

type RecordingState = 'idle' | 'recording' | 'transcribing' | 'processing';

interface MicButtonProps {
  onTranscript: (transcript: string) => void;
  className?: string;
}

export const MicButton: React.FC<MicButtonProps> = ({ onTranscript, className = '' }) => {
  const [state, setState] = useState<RecordingState>('idle'); // idle, recording, transcribing, processing
  const [error, setError] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState<boolean>(true);
  const [asrEngine, setAsrEngine] = useState<'whisper' | 'dashscope'>('whisper');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const lastTapRef = useRef<number>(0);

  // Detect ASR engine on mount
  useEffect(() => {
    authenticatedFetch('/api/asr-config')
      .then((r) => r.json())
      .then((data) => {
        if (data.engine === 'dashscope') setAsrEngine('dashscope');
      })
      .catch(() => {}); // default to whisper
  }, []);

  // Streaming ASR hook (always called, React rules of hooks)
  const streaming = useStreamingASR({
    onResult: () => {
      // Text is already in the input via onPartial — just reset state
      setState('idle');
    },
    onPartial: (confirmed, pending) => {
      if (onTranscript) {
        onTranscript(confirmed + pending);
      }
    },
  });

  // Check microphone support on mount
  useEffect(() => {
    const checkSupport = () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setIsSupported(false);
        setError('Microphone not supported. Please use HTTPS or a modern browser.');
        return;
      }

      setIsSupported(true);
      setError(null);
    };

    checkSupport();
  }, []);

  // Start recording
  const startRecording = async () => {
    try {
      log.debug('starting recording');
      setError(null);
      chunksRef.current = [];

      // Check if getUserMedia is available
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Microphone access not available. Please use HTTPS or a supported browser.'
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        log.debug('recording stopped, creating blob');
        const blob = new Blob(chunksRef.current, { type: mimeType });

        // Clean up stream
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }

        // Start transcribing
        setState('transcribing');

        // Check if we're in an enhancement mode
        const whisperMode = window.localStorage.getItem('whisperMode') || 'default';
        const isEnhancementMode =
          whisperMode === 'prompt' ||
          whisperMode === 'vibe' ||
          whisperMode === 'instructions' ||
          whisperMode === 'architect';

        // Set up a timer to switch to processing state for enhancement modes
        let processingTimer;
        if (isEnhancementMode) {
          processingTimer = setTimeout(() => {
            setState('processing');
          }, 2000); // Switch to processing after 2 seconds
        }

        try {
          const text = await transcribeWithWhisper(blob);
          if (text && onTranscript) {
            onTranscript(text);
          }
        } catch (err: unknown) {
          log.error('transcription error', { err });
          setError(err instanceof Error ? err.message : 'Transcription failed');
        } finally {
          if (processingTimer) {
            clearTimeout(processingTimer);
          }
          setState('idle');
        }
      };

      recorder.start();
      setState('recording');
      log.debug('recording started successfully');
    } catch (err: unknown) {
      log.error('failed to start recording', { err });

      // Provide specific error messages based on error type
      let errorMessage = 'Microphone access failed';

      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError') {
          errorMessage = 'Microphone access denied. Please allow microphone permissions.';
        } else if (err.name === 'NotFoundError') {
          errorMessage = 'No microphone found. Please check your audio devices.';
        } else if (err.name === 'NotSupportedError') {
          errorMessage = 'Microphone not supported by this browser.';
        } else if (err.name === 'NotReadableError') {
          errorMessage = 'Microphone is being used by another application.';
        }
      } else if (err instanceof Error && err.message.includes('HTTPS')) {
        errorMessage = err.message;
      }

      setError(errorMessage);
      setState('idle');
    }
  };

  // Stop recording
  const stopRecording = () => {
    log.debug('stopping recording');
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      // Don't set state here - let the onstop handler do it
    } else {
      // If recorder isn't in recording state, force cleanup
      log.debug('recorder not in recording state, forcing cleanup');
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      setState('idle');
    }
  };

  // Handle button click
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    // Prevent double firing on mobile
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    // Don't proceed if microphone is not supported
    if (!isSupported) {
      return;
    }

    // Debounce for mobile double-tap issue
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      log.debug('ignoring rapid tap');
      return;
    }
    lastTapRef.current = now;

    log.debug('button clicked', { state });

    // Use streaming ASR for dashscope engine
    if (asrEngine === 'dashscope') {
      if (streaming.isListening) {
        streaming.stopListening();
        setState('transcribing');
      } else if (state === 'idle') {
        streaming.startListening();
        setState('recording');
      }
      return;
    }

    if (state === 'idle') {
      startRecording();
    } else if (state === 'recording') {
      stopRecording();
    }
    // Do nothing if transcribing or processing
  };

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Button appearance based on state
  const getButtonAppearance = () => {
    if (!isSupported) {
      return {
        icon: <Mic className="w-5 h-5" />,
        className: 'bg-gray-400 cursor-not-allowed',
        disabled: true,
      };
    }

    switch (state) {
      case 'recording':
        return {
          icon: <Mic className="w-5 h-5 text-white" />,
          className: 'bg-red-500 hover:bg-red-600 animate-pulse',
          disabled: false,
        };
      case 'transcribing':
        return {
          icon: <Loader2 className="w-5 h-5 animate-spin" />,
          className: 'bg-blue-500 hover:bg-blue-600',
          disabled: true,
        };
      case 'processing':
        return {
          icon: <Brain className="w-5 h-5 animate-pulse" />,
          className: 'bg-purple-500 hover:bg-purple-600',
          disabled: true,
        };
      default: // idle
        return {
          icon: <Mic className="w-5 h-5" />,
          className: 'bg-gray-700 hover:bg-gray-600',
          disabled: false,
        };
    }
  };

  const { icon, disabled } = getButtonAppearance();

  return (
    <div className="relative">
      <button
        type="button"
        style={{
          backgroundColor:
            state === 'recording'
              ? '#ef4444'
              : state === 'transcribing'
                ? '#3b82f6'
                : state === 'processing'
                  ? '#a855f7'
                  : '#374151',
        }}
        className={`
          flex items-center justify-center
          w-12 h-12 rounded-full
          text-white transition-all duration-200
          focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500
          dark:ring-offset-gray-800
          touch-action-manipulation
          ${disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}
          ${state === 'recording' ? 'animate-pulse' : ''}
          hover:opacity-90
          ${className}
        `}
        onClick={handleClick}
        disabled={disabled}
      >
        {icon}
      </button>

      {error && (
        <div
          className="absolute top-full mt-2 left-1/2 transform -translate-x-1/2 
                        bg-red-500 text-white text-xs px-2 py-1 rounded whitespace-nowrap z-10
                        animate-fade-in"
        >
          {error}
        </div>
      )}

      {state === 'recording' && (
        <div className="absolute -inset-1 rounded-full border-2 border-red-500 animate-ping pointer-events-none" />
      )}

      {state === 'processing' && (
        <div className="absolute -inset-1 rounded-full border-2 border-purple-500 animate-ping pointer-events-none" />
      )}
    </div>
  );
};
