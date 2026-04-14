// src/tts/TTSContext.tsx
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { WebSpeechEngine } from '@/tts/engines/WebSpeechEngine';
import { PlaybackController } from '@/tts/PlaybackController';
import { createLogger } from '@/utils/logger';

import type { PlaybackState, TTSContextValue, TTSSourceType, TTSVoice } from '@/tts/types';

const log = createLogger('TTSContext');

const STORAGE_KEYS = {
  voice: 'ccui-tts-voice',
  rate: 'ccui-tts-rate',
  volume: 'ccui-tts-volume',
  autoRead: 'ccui-tts-auto-read',
} as const;

function loadNumber(key: string, fallback: number): number {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  const n = parseFloat(raw);
  return isNaN(n) ? fallback : n;
}

export const TTSContext = createContext<TTSContextValue | null>(null);

export const TTSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // Controller ref (stable across renders)
  const controllerRef = useRef<PlaybackController | null>(null);
  if (!controllerRef.current && isSupported) {
    controllerRef.current = new PlaybackController(new WebSpeechEngine());
  }

  // State
  const [state, setState] = useState<PlaybackState>('idle');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [voices, setVoices] = useState<TTSVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState<TTSVoice | null>(null);
  const [rate, setRateState] = useState(() => loadNumber(STORAGE_KEYS.rate, 1.0));
  const [volume, setVolumeState] = useState(() => loadNumber(STORAGE_KEYS.volume, 1.0));
  const [autoReadEnabled, setAutoReadEnabled] = useState(
    () => localStorage.getItem(STORAGE_KEYS.autoRead) === 'true'
  );

  // Listen to controller state changes
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;

    const onStateChange = () => {
      setState(controller.state);
      setCurrentId(controller.currentRequestId);
    };

    controller.on('state-change', onStateChange);
    return () => controller.off('state-change', onStateChange);
  }, []);

  // Load voices
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;

    const engine = controller.getEngine();
    engine.getVoices().then((v) => {
      setVoices(v);
      // Restore saved voice
      const savedName = localStorage.getItem(STORAGE_KEYS.voice);
      if (savedName) {
        const match = v.find((voice) => voice.id === savedName);
        if (match) setSelectedVoice(match);
      }
      log.info('voices loaded', { count: v.length });
    });
  }, []);

  // Actions
  const speak = useCallback(
    (id: string, content: string, source: TTSSourceType = 'message') => {
      const controller = controllerRef.current;
      if (!controller) return;

      controller.play(
        { id, content, source },
        {
          voice: selectedVoice ?? undefined,
          rate,
          volume,
        }
      );
    },
    [selectedVoice, rate, volume]
  );

  const pause = useCallback(() => controllerRef.current?.pause(), []);
  const resume = useCallback(() => controllerRef.current?.resume(), []);
  const stop = useCallback(() => controllerRef.current?.stop(), []);

  const toggleAutoRead = useCallback(() => {
    setAutoReadEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEYS.autoRead, String(next));
      log.info('auto-read toggled', { enabled: next });
      return next;
    });
  }, []);

  const setVoice = useCallback((voice: TTSVoice) => {
    setSelectedVoice(voice);
    localStorage.setItem(STORAGE_KEYS.voice, voice.id);
  }, []);

  const setRate = useCallback((r: number) => {
    const clamped = Math.max(0.5, Math.min(2.0, r));
    setRateState(clamped);
    localStorage.setItem(STORAGE_KEYS.rate, String(clamped));
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1.0, v));
    setVolumeState(clamped);
    localStorage.setItem(STORAGE_KEYS.volume, String(clamped));
  }, []);

  const value = useMemo<TTSContextValue>(
    () => ({
      speak,
      pause,
      resume,
      stop,
      state,
      currentId,
      autoReadEnabled,
      toggleAutoRead,
      voices,
      selectedVoice,
      setVoice,
      rate,
      setRate,
      volume,
      setVolume,
      isSupported,
      engineName: 'web-speech',
    }),
    [
      speak,
      pause,
      resume,
      stop,
      state,
      currentId,
      autoReadEnabled,
      toggleAutoRead,
      voices,
      selectedVoice,
      setVoice,
      rate,
      setRate,
      volume,
      setVolume,
      isSupported,
    ]
  );

  return <TTSContext.Provider value={value}>{children}</TTSContext.Provider>;
};
