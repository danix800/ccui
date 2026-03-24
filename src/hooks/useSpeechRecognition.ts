import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionEvent {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onaudiostart: (() => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

interface UseSpeechRecognitionOptions {
  onResult?: (transcript: string) => void;
  lang?: string;
}

type SpeechError = 'none' | 'no-result' | 'not-allowed' | 'network' | 'unknown';

interface UseSpeechRecognitionReturn {
  isListening: boolean;
  isSupported: boolean;
  startListening: () => void;
  stopListening: () => void;
  transcript: string;
  interimTranscript: string;
  error: SpeechError;
}

const NO_RESULT_TIMEOUT_MS = 5000;

export function useSpeechRecognition(
  options: UseSpeechRecognitionOptions = {}
): UseSpeechRecognitionReturn {
  const { onResult, lang } = options;

  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState<SpeechError>('none');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onResultRef = useRef(onResult);
  const noResultTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gotResultRef = useRef(false);

  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const isSupported =
    typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

  const clearNoResultTimer = useCallback(() => {
    if (noResultTimerRef.current) {
      clearTimeout(noResultTimerRef.current);
      noResultTimerRef.current = null;
    }
  }, []);

  const startListening = useCallback(() => {
    if (!isSupported) return;

    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) return;

    if (recognitionRef.current) {
      recognitionRef.current.abort();
    }

    clearNoResultTimer();
    setError('none');
    gotResultRef.current = false;

    const recognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = lang || navigator.language || 'en-US';

    recognition.onaudiostart = () => {
      // Audio capture started - set timeout to detect if results never come
      noResultTimerRef.current = setTimeout(() => {
        if (!gotResultRef.current) {
          console.warn(
            '[SpeechRecognition] No results received after %dms. ' +
              'This may indicate the speech recognition service is unreachable. ' +
              'Check network connectivity to Google servers.',
            NO_RESULT_TIMEOUT_MS
          );
          setError('no-result');
        }
      }, NO_RESULT_TIMEOUT_MS);
    };

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      gotResultRef.current = true;
      clearNoResultTimer();
      setError('none');

      let finalText = '';
      let interimText = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          finalText += result[0].transcript;
        } else {
          interimText += result[0].transcript;
        }
      }

      setInterimTranscript(interimText);

      if (finalText) {
        setTranscript(finalText);
        setInterimTranscript('');
        onResultRef.current?.(finalText);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      console.error('[SpeechRecognition] Error:', event.error, event.message);
      clearNoResultTimer();

      if (event.error === 'not-allowed') {
        setError('not-allowed');
        setIsListening(false);
      } else if (event.error === 'network') {
        setError('network');
        setIsListening(false);
      } else if (event.error !== 'aborted') {
        setError('unknown');
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript('');
      clearNoResultTimer();
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
      setIsListening(true);
      setTranscript('');
      setInterimTranscript('');
    } catch (e) {
      console.error('[SpeechRecognition] Failed to start:', e);
      setError('unknown');
    }
  }, [isSupported, lang, clearNoResultTimer]);

  const stopListening = useCallback(() => {
    clearNoResultTimer();
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
  }, [clearNoResultTimer]);

  useEffect(() => {
    return () => {
      clearNoResultTimer();
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
    };
  }, [clearNoResultTimer]);

  return {
    isListening,
    isSupported,
    startListening,
    stopListening,
    transcript,
    interimTranscript,
    error,
  };
}
