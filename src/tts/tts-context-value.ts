// src/tts/tts-context-value.ts
// Separated from TTSContext.tsx so that fast refresh works correctly
// (fast refresh requires files to export only components).
import { createContext } from 'react';

import type { TTSContextValue } from '@/tts/types';

export const TTSContext = createContext<TTSContextValue | null>(null);
