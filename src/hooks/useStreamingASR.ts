/**
 * Streaming ASR hook — real-time speech recognition via WebSocket.
 *
 * Matches the API surface of useSpeechRecognition so callers can
 * switch between the two based on engine config.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

type StreamingState = 'idle' | 'connecting' | 'streaming' | 'stopping';

type SpeechError = 'none' | 'not-allowed' | 'no-speech' | 'network' | 'aborted' | 'unknown';

interface UseStreamingASROptions {
  onResult?: (transcript: string) => void;
  /** Called on each intermediate update while streaming */
  onPartial?: (confirmed: string, pending: string) => void;
}

interface UseStreamingASRReturn {
  isListening: boolean;
  isTranscribing: boolean;
  isSupported: boolean;
  startListening: () => void;
  stopListening: () => void;
  transcript: string;
  error: SpeechError;
}

export function useStreamingASR(options: UseStreamingASROptions = {}): UseStreamingASRReturn {
  const [state, setState] = useState<StreamingState>('idle');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<SpeechError>('none');
  const [isSupported, setIsSupported] = useState(true);

  const onResultRef = useRef(options.onResult);
  const onPartialRef = useRef(options.onPartial);
  onResultRef.current = options.onResult;
  onPartialRef.current = options.onPartial;

  const wsRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const confirmedRef = useRef('');
  const pendingRef = useRef('');

  // Check browser support
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setIsSupported(false);
    }
  }, []);

  const cleanup = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    confirmedRef.current = '';
    pendingRef.current = '';
  }, []);

  const startListening = useCallback(() => {
    if (state !== 'idle') return;
    setState('connecting');
    setError('none');
    setTranscript('');
    confirmedRef.current = '';
    pendingRef.current = '';

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = localStorage.getItem('auth-token');
    const wsUrl = `${protocol}//${window.location.host}/asr${token ? `?token=${token}` : ''}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === 'ready') {
        // Pipeline ready — start recording
        navigator.mediaDevices
          .getUserMedia({ audio: true })
          .then((stream) => {
            streamRef.current = stream;

            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : 'audio/webm';
            const recorder = new MediaRecorder(stream, { mimeType });
            recorderRef.current = recorder;

            recorder.ondataavailable = (e) => {
              if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) {
                ws.send(e.data);
              }
            };

            recorder.start(250); // 250ms timeslice
            setState('streaming');
          })
          .catch(() => {
            setError('not-allowed');
            setState('idle');
            cleanup();
          });
      } else if (msg.type === 'partial') {
        pendingRef.current = msg.text || '';
        const full = confirmedRef.current + pendingRef.current;
        setTranscript(full);
        onPartialRef.current?.(confirmedRef.current, pendingRef.current);
      } else if (msg.type === 'final') {
        confirmedRef.current += msg.text || '';
        pendingRef.current = '';
        const full = confirmedRef.current;
        setTranscript(full);
        onPartialRef.current?.(confirmedRef.current, '');
      } else if (msg.type === 'done') {
        const finalText = confirmedRef.current;
        setTranscript(finalText);
        if (finalText) {
          onResultRef.current?.(finalText);
        }
        cleanup();
        setState('idle');
      } else if (msg.type === 'error') {
        setError('network');
        cleanup();
        setState('idle');
      }
    };

    ws.onerror = () => {
      setError('network');
      cleanup();
      setState('idle');
    };

    ws.onclose = () => {
      if (state !== 'idle') {
        // Unexpected close — finalize what we have
        const finalText = confirmedRef.current;
        if (finalText) {
          setTranscript(finalText);
          onResultRef.current?.(finalText);
        }
        cleanup();
        setState('idle');
      }
    };
  }, [state, cleanup]);

  const stopListening = useCallback(() => {
    if (state !== 'streaming') return;
    setState('stopping');

    // Stop MediaRecorder first so it flushes final chunk
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    // Tell server we're done
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stop' }));
    }
  }, [state]);

  // Cleanup on unmount
  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  return {
    isListening: state === 'streaming' || state === 'connecting',
    isTranscribing: state === 'stopping',
    isSupported,
    startListening,
    stopListening,
    transcript,
    error,
  };
}
