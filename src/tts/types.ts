// src/tts/types.ts

// --------------- Engine Abstraction ---------------

/** Engine state */
export type EngineState = 'idle' | 'speaking' | 'paused';

/** Engine events */
export type TTSEngineEvent = 'segment-start' | 'segment-end' | 'end' | 'error';

/** Event callback payload map */
export interface TTSEventPayloads {
  'segment-start': { index: number };
  'segment-end': { index: number };
  end: undefined;
  error: { error: Error };
}

export type TTSEventCallback<E extends TTSEngineEvent = TTSEngineEvent> = (
  payload: TTSEventPayloads[E]
) => void;

/** Voice descriptor */
export interface TTSVoice {
  id: string;
  name: string;
  lang: string;
  engineName: string;
}

/** Speak options */
export interface SpeakOptions {
  voice?: TTSVoice;
  rate?: number; // 0.5–2.0, default 1.0
  volume?: number; // 0–1, default 1.0
  lang?: string; // BCP 47, e.g. 'zh-CN'
}

/** A single text segment for TTS */
export interface TextSegment {
  text: string;
  type: 'paragraph' | 'heading' | 'list-item' | 'placeholder';
  sourceOffset?: { start: number; end: number };
}

/** Engine interface — all engines implement this */
export interface ITTSEngine {
  readonly name: string;
  readonly supportsStreaming: boolean;
  speak(segments: TextSegment[], options: SpeakOptions): void;
  pause(): void;
  resume(): void;
  stop(): void;
  getState(): EngineState;
  getVoices(): Promise<TTSVoice[]>;
  on<E extends TTSEngineEvent>(event: E, callback: TTSEventCallback<E>): void;
  off<E extends TTSEngineEvent>(event: E, callback: TTSEventCallback<E>): void;
  dispose(): void;
}

// --------------- Text Processor ---------------

export type TTSSourceType = 'message' | 'notebook' | 'tool-output';

export interface TextProcessorStrategy {
  readonly sourceType: TTSSourceType;
  process(content: string): TextSegment[];
}

// --------------- Playback Controller ---------------

export type PlaybackState = 'idle' | 'playing' | 'paused';

export type PlaybackEvent = 'state-change' | 'request-start' | 'request-end' | 'error';

export interface PlayRequest {
  id: string;
  content: string;
  source: TTSSourceType;
}

// --------------- Context ---------------

export interface TTSContextValue {
  // Playback
  speak(id: string, content: string, source?: TTSSourceType): void;
  pause(): void;
  resume(): void;
  stop(): void;

  // State
  state: PlaybackState;
  currentId: string | null;

  // Auto-read
  autoReadEnabled: boolean;
  toggleAutoRead(): void;

  // Settings
  voices: TTSVoice[];
  selectedVoice: TTSVoice | null;
  setVoice(voice: TTSVoice): void;
  rate: number;
  setRate(rate: number): void;
  volume: number;
  setVolume(volume: number): void;

  // Capability
  isSupported: boolean;
  engineName: string;

  // Engine selection
  selectedEngine: 'web-speech' | 'edge-tts';
  setEngine(engine: 'web-speech' | 'edge-tts'): void;
}
