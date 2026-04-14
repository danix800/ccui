// src/tts/TTSContext.tsx
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { EdgeTTSEngine } from '@/tts/engines/EdgeTTSEngine';
import { WebSpeechEngine } from '@/tts/engines/WebSpeechEngine';
import { PlaybackController } from '@/tts/PlaybackController';
import { createLogger } from '@/utils/logger';

import type { PlaybackState, TTSContextValue, TTSSourceType, TTSVoice } from '@/tts/types';

const log = createLogger('TTSContext');

export type TTSEngineType = 'web-speech' | 'edge-tts';

const STORAGE_KEYS = {
  voice: 'ccui-tts-voice',
  rate: 'ccui-tts-rate',
  volume: 'ccui-tts-volume',
  autoRead: 'ccui-tts-auto-read',
  engine: 'ccui-tts-engine',
} as const;

function loadNumber(key: string, fallback: number): number {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  const n = parseFloat(raw);
  return isNaN(n) ? fallback : n;
}

function loadEngine(): TTSEngineType {
  const raw = localStorage.getItem(STORAGE_KEYS.engine);
  if (raw === 'web-speech' || raw === 'edge-tts') return raw;
  // Default to edge-tts
  return 'edge-tts';
}

function createEngine(type: TTSEngineType): WebSpeechEngine | EdgeTTSEngine {
  if (type === 'edge-tts') return new EdgeTTSEngine();
  return new WebSpeechEngine();
}

export const TTSContext = createContext<TTSContextValue | null>(null);

export const TTSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isSupported =
    typeof window !== 'undefined' &&
    ('speechSynthesis' in window || true); /* edge-tts always available via backend */

  const [selectedEngine, setSelectedEngineState] = useState<TTSEngineType>(loadEngine);

  // Controller ref (stable across renders, rebuilt when engine changes)
  const controllerRef = useRef<PlaybackController | null>(null);
  const engineRef = useRef<WebSpeechEngine | EdgeTTSEngine | null>(null);

  // Initialize controller
  if (!controllerRef.current) {
    const engine = createEngine(selectedEngine);
    engineRef.current = engine;
    controllerRef.current = new PlaybackController(engine);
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

  // Load voices whenever engine changes
  const loadVoices = useCallback((engineType: TTSEngineType) => {
    const controller = controllerRef.current;
    if (!controller) return;

    const engine = controller.getEngine();
    engine.getVoices().then((v) => {
      setVoices(v);
      // Restore saved voice only if it belongs to current engine
      const savedName = localStorage.getItem(STORAGE_KEYS.voice);
      if (savedName) {
        const match = v.find((voice) => voice.id === savedName && voice.engineName === engineType);
        if (match) {
          setSelectedVoice(match);
        } else {
          // Saved voice not found in this engine — fall back to first available
          setSelectedVoice(v.length > 0 ? v[0] : null);
        }
      } else {
        // No saved preference — auto-select first voice so Test button works
        setSelectedVoice(v.length > 0 ? v[0] : null);
      }
      log.info('voices loaded', { count: v.length, engine: engineType });
    });
  }, []);

  // Load initial voices
  useEffect(() => {
    loadVoices(selectedEngine);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Engine switch handler
  const setEngine = useCallback(
    (engineType: TTSEngineType) => {
      if (engineType === selectedEngine) return;

      // Stop current playback
      controllerRef.current?.stop();

      // Dispose old engine
      engineRef.current?.dispose();

      // Create new engine and controller
      const newEngine = createEngine(engineType);
      engineRef.current = newEngine;
      controllerRef.current = new PlaybackController(newEngine);

      // Re-attach state listener
      const onStateChange = () => {
        setState(controllerRef.current!.state);
        setCurrentId(controllerRef.current!.currentRequestId);
      };
      controllerRef.current.on('state-change', onStateChange);

      setSelectedEngineState(engineType);
      localStorage.setItem(STORAGE_KEYS.engine, engineType);
      log.info('engine switched', { to: engineType });

      // Load voices for new engine
      loadVoices(engineType);
    },
    [selectedEngine, loadVoices]
  );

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
      engineName: selectedEngine,
      selectedEngine,
      setEngine,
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
      selectedEngine,
      setEngine,
    ]
  );

  return <TTSContext.Provider value={value}>{children}</TTSContext.Provider>;
};
