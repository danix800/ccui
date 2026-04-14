// src/tts/useTTS.ts
import { useContext } from 'react';

import { TTSContext } from '@/tts/TTSContext';

import type { TTSContextValue } from '@/tts/types';

export function useTTS(): TTSContextValue {
  const ctx = useContext(TTSContext);
  if (!ctx) {
    throw new Error('useTTS must be used within a TTSProvider');
  }
  return ctx;
}
