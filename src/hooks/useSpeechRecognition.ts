import { useCallback, useEffect, useRef, useState } from 'react';

import { transcribeWithWhisper } from '@/utils/whisper';

type RecordingState = 'idle' | 'recording' | 'transcribing';
type SpeechError = 'none' | 'not-allowed' | 'no-mic' | 'no-https' | 'transcription-failed';

interface UseSpeechRecognitionOptions {
  onResult?: (transcript: string) => void;
}

interface UseSpeechRecognitionReturn {
  isListening: boolean;
  isTranscribing: boolean;
  isSupported: boolean;
  startListening: () => void;
  stopListening: () => void;
  transcript: string;
  error: SpeechError;
}

export function useSpeechRecognition(
  options: UseSpeechRecognitionOptions = {}
): UseSpeechRecognitionReturn {
  const { onResult } = options;

  const [state, setState] = useState<RecordingState>('idle');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<SpeechError>('none');
  const [isSupported, setIsSupported] = useState(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const onResultRef = useRef(onResult);

  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  // Check mic support on mount
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setIsSupported(false);
      return;
    }
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
      setIsSupported(false);
    }
  }, []);

  const startListening = useCallback(async () => {
    if (!isSupported || state !== 'idle') return;

    try {
      setError('none');
      chunksRef.current = [];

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
        const mType = recorder.mimeType || mimeType;
        const blob = new Blob(chunksRef.current, { type: mType });

        // Clean up stream
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }

        // Transcribe via Whisper API
        setState('transcribing');

        try {
          const text = await transcribeWithWhisper(blob);
          if (text) {
            setTranscript(text);
            onResultRef.current?.(text);
          }
        } catch (err) {
          console.error('[SpeechRecognition] Transcription failed:', err);
          setError('transcription-failed');
        } finally {
          setState('idle');
        }
      };

      recorder.start();
      setState('recording');
    } catch (err) {
      console.error('[SpeechRecognition] Failed to start recording:', err);

      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError') {
          setError('not-allowed');
        } else if (err.name === 'NotFoundError') {
          setError('no-mic');
        } else {
          setError('not-allowed');
        }
      }

      setState('idle');
    }
  }, [isSupported, state]);

  const stopListening = useCallback(() => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      // State transitions handled by recorder.onstop
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  return {
    isListening: state === 'recording',
    isTranscribing: state === 'transcribing',
    isSupported,
    startListening,
    stopListening,
    transcript,
    error,
  };
}
