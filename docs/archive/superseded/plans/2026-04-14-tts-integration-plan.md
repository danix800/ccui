---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-tts-integration-plan.md
---

# TTS Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add Text-to-Speech capability to CCUI with an extensible engine abstraction, starting with Web Speech API for assistant message playback and continuous reading mode.

**Architecture:** Three-layer design — consumer layer (TTSButton, auto-read), TTSContext/PlaybackController middleware, and ITTSEngine abstraction. TextProcessor handles Markdown→speakable text conversion with per-source strategies. All state flows through a React Context; engines are swappable without consumer changes.

**Tech Stack:** Web Speech API (SpeechSynthesis), React Context, lucide-react icons, i18next for translations.

**Design Doc:** `docs/plans/2026-04-14-tts-integration-design.md`

---

### Task 1: Type Definitions

**Files:**

- Create: `src/tts/types.ts`

**Step 1: Create the TTS types file**

```typescript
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
}
```

**Step 2: Verify file compiles**

Run: `npx tsc --noEmit src/tts/types.ts 2>&1 | head -20`
Expected: No errors (types only, no imports)

**Step 3: Commit**

```bash
git add src/tts/types.ts
git commit -m "feat(tts): add type definitions for TTS engine abstraction"
```

---

### Task 2: Message Text Processor

**Files:**

- Create: `src/tts/processors/message-processor.ts`
- Create: `src/tts/processors/index.ts`

**Step 1: Create the message processor**

````typescript
// src/tts/processors/message-processor.ts
import type { TextSegment, TextProcessorStrategy } from '@/tts/types';

/**
 * Markdown message → speakable text segments.
 *
 * Strategy: "朗读文本+简短描述"
 * - Normal text: keep as-is (strip inline formatting)
 * - Code blocks: → "代码块已跳过"
 * - Tables: → "表格已跳过"
 * - Images: → "图片已跳过"
 * - Links: keep link text, drop URL
 * - Headings: keep text, type='heading'
 * - List items: keep text, type='list-item'
 */

const MAX_SEGMENT_LENGTH = 200;

/** Split a long string into chunks ≤ maxLen, breaking at sentence boundaries. */
function splitLongText(text: string, maxLen: number): string[] {
  if (text.length <= maxLen) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > maxLen) {
    // Try to break at Chinese/English sentence boundaries
    let breakIdx = -1;
    for (const sep of ['。', '！', '？', '. ', '! ', '? ', '；', '; ', '\n']) {
      const idx = remaining.lastIndexOf(sep, maxLen);
      if (idx > 0) {
        breakIdx = idx + sep.length;
        break;
      }
    }
    if (breakIdx <= 0) {
      // Fallback: break at comma or space
      for (const sep of ['，', ', ', ' ']) {
        const idx = remaining.lastIndexOf(sep, maxLen);
        if (idx > 0) {
          breakIdx = idx + sep.length;
          break;
        }
      }
    }
    if (breakIdx <= 0) {
      breakIdx = maxLen; // Hard break
    }
    chunks.push(remaining.slice(0, breakIdx).trim());
    remaining = remaining.slice(breakIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

/** Strip inline Markdown formatting: bold, italic, strikethrough, inline code. */
function stripInlineFormatting(text: string): string {
  return (
    text
      // Bold + italic: ***text*** or ___text___
      .replace(/(\*{3}|_{3})(.+?)\1/g, '$2')
      // Bold: **text** or __text__
      .replace(/(\*{2}|_{2})(.+?)\1/g, '$2')
      // Italic: *text* or _text_
      .replace(/(\*|_)(.+?)\1/g, '$2')
      // Strikethrough: ~~text~~
      .replace(/~~(.+?)~~/g, '$1')
      // Inline code: `text`
      .replace(/`([^`]+)`/g, '$1')
      // Links: [text](url)
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      // Images: ![alt](url)
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
      // HTML tags
      .replace(/<[^>]+>/g, '')
      .trim()
  );
}

export const messageProcessor: TextProcessorStrategy = {
  sourceType: 'message',

  process(content: string): TextSegment[] {
    const segments: TextSegment[] = [];

    // Split by code blocks first (```...```)
    const parts = content.split(/(```[\s\S]*?```)/g);

    for (const part of parts) {
      // Code block
      if (part.startsWith('```')) {
        segments.push({ text: '代码块已跳过', type: 'placeholder' });
        continue;
      }

      // Process line-by-line within non-code parts
      const lines = part.split('\n');
      let currentParagraph = '';

      const flushParagraph = () => {
        const text = stripInlineFormatting(currentParagraph).trim();
        if (text) {
          for (const chunk of splitLongText(text, MAX_SEGMENT_LENGTH)) {
            segments.push({ text: chunk, type: 'paragraph' });
          }
        }
        currentParagraph = '';
      };

      for (const line of lines) {
        const trimmed = line.trim();

        // Skip empty lines (paragraph boundary)
        if (!trimmed) {
          flushParagraph();
          continue;
        }

        // Horizontal rule
        if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
          flushParagraph();
          continue;
        }

        // Table row
        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
          flushParagraph();
          // Only add placeholder once for consecutive table rows
          const last = segments[segments.length - 1];
          if (!last || last.text !== '表格已跳过') {
            segments.push({ text: '表格已跳过', type: 'placeholder' });
          }
          continue;
        }

        // Image (standalone)
        if (/^!\[.*\]\(.*\)$/.test(trimmed)) {
          flushParagraph();
          segments.push({ text: '图片已跳过', type: 'placeholder' });
          continue;
        }

        // Heading
        const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)/);
        if (headingMatch) {
          flushParagraph();
          const text = stripInlineFormatting(headingMatch[2]);
          if (text) {
            segments.push({ text, type: 'heading' });
          }
          continue;
        }

        // List item (- or * or 1.)
        const listMatch = trimmed.match(/^(?:[-*+]|\d+\.)\s+(.+)/);
        if (listMatch) {
          flushParagraph();
          const text = stripInlineFormatting(listMatch[1]);
          if (text) {
            for (const chunk of splitLongText(text, MAX_SEGMENT_LENGTH)) {
              segments.push({ text: chunk, type: 'list-item' });
            }
          }
          continue;
        }

        // Blockquote
        const quoteMatch = trimmed.match(/^>\s*(.*)/);
        if (quoteMatch) {
          currentParagraph += (currentParagraph ? ' ' : '') + (quoteMatch[1] || '');
          continue;
        }

        // Normal text — accumulate into paragraph
        currentParagraph += (currentParagraph ? ' ' : '') + trimmed;
      }

      flushParagraph();
    }

    return segments.filter((s) => s.text.trim().length > 0);
  },
};
````

```typescript
// src/tts/processors/index.ts
import type { TextSegment, TTSSourceType } from '@/tts/types';

import { messageProcessor } from '@/tts/processors/message-processor';

const processors = new Map([[messageProcessor.sourceType, messageProcessor]]);

/**
 * Convert raw content to speakable segments using the appropriate strategy.
 * Falls back to a single paragraph segment for unknown source types.
 */
export function processForTTS(content: string, source: TTSSourceType): TextSegment[] {
  const processor = processors.get(source);
  if (processor) {
    return processor.process(content);
  }
  // Fallback: treat entire content as one paragraph
  return [{ text: content, type: 'paragraph' }];
}
```

**Step 2: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep -c 'src/tts/' || echo "0 errors in tts"`

**Step 3: Commit**

```bash
git add src/tts/processors/
git commit -m "feat(tts): add message text processor for Markdown→speakable text"
```

---

### Task 3: Web Speech Engine

**Files:**

- Create: `src/tts/engines/WebSpeechEngine.ts`

**Step 1: Implement the Web Speech API engine**

```typescript
// src/tts/engines/WebSpeechEngine.ts
import { createLogger } from '@/utils/logger';

import type {
  EngineState,
  ITTSEngine,
  SpeakOptions,
  TextSegment,
  TTSEngineEvent,
  TTSEventCallback,
  TTSVoice,
} from '@/tts/types';

const log = createLogger('WebSpeechEngine');

export class WebSpeechEngine implements ITTSEngine {
  readonly name = 'web-speech';
  readonly supportsStreaming = false;

  private synth: SpeechSynthesis;
  private state: EngineState = 'idle';
  private segments: TextSegment[] = [];
  private currentIndex = 0;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private options: SpeakOptions = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private listeners = new Map<TTSEngineEvent, Set<TTSEventCallback<any>>>();
  private voicesLoaded = false;
  private voiceLoadPromise: Promise<TTSVoice[]> | null = null;

  constructor() {
    this.synth = window.speechSynthesis;

    // Pre-load voices (Chrome loads them asynchronously)
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = () => {
        this.voicesLoaded = true;
      };
    }
  }

  speak(segments: TextSegment[], options: SpeakOptions): void {
    this.stop();
    this.segments = segments;
    this.currentIndex = 0;
    this.options = options;

    if (segments.length === 0) {
      this.emit('end', undefined);
      return;
    }

    this.state = 'speaking';
    this.speakSegment(0);
  }

  pause(): void {
    if (this.state === 'speaking') {
      this.synth.pause();
      this.state = 'paused';
    }
  }

  resume(): void {
    if (this.state === 'paused') {
      this.synth.resume();
      this.state = 'speaking';
    }
  }

  stop(): void {
    this.synth.cancel();
    this.state = 'idle';
    this.segments = [];
    this.currentIndex = 0;
    this.currentUtterance = null;
  }

  getState(): EngineState {
    return this.state;
  }

  async getVoices(): Promise<TTSVoice[]> {
    // Return cached if already loaded
    const raw = this.synth.getVoices();
    if (raw.length > 0) {
      return this.mapVoices(raw);
    }

    // Wait for async voice loading (Chrome)
    if (!this.voiceLoadPromise) {
      this.voiceLoadPromise = new Promise((resolve) => {
        const check = () => {
          const voices = this.synth.getVoices();
          if (voices.length > 0) {
            resolve(this.mapVoices(voices));
          } else if (!this.voicesLoaded) {
            setTimeout(check, 100);
          } else {
            resolve([]);
          }
        };
        check();
      });
    }

    return this.voiceLoadPromise;
  }

  on<E extends TTSEngineEvent>(event: E, callback: TTSEventCallback<E>): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }

  off<E extends TTSEngineEvent>(event: E, callback: TTSEventCallback<E>): void {
    this.listeners.get(event)?.delete(callback);
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  // --- Private ---

  private speakSegment(index: number): void {
    if (index >= this.segments.length) {
      this.state = 'idle';
      this.emit('end', undefined);
      return;
    }

    this.currentIndex = index;
    const segment = this.segments[index];
    const utterance = new SpeechSynthesisUtterance(segment.text);

    // Apply options
    if (this.options.rate !== undefined) utterance.rate = this.options.rate;
    if (this.options.volume !== undefined) utterance.volume = this.options.volume;
    if (this.options.lang) utterance.lang = this.options.lang;
    if (this.options.voice) {
      const nativeVoice = this.synth.getVoices().find((v) => v.name === this.options.voice?.id);
      if (nativeVoice) utterance.voice = nativeVoice;
    }

    // Auto-detect language if not specified
    if (!this.options.lang) {
      utterance.lang = this.detectLanguage(segment.text);
    }

    utterance.onstart = () => {
      this.emit('segment-start', { index });
    };

    utterance.onend = () => {
      this.emit('segment-end', { index });
      // Chain to next segment
      if (this.state === 'speaking') {
        this.speakSegment(index + 1);
      }
    };

    utterance.onerror = (event) => {
      // 'canceled' is not a real error — it fires on stop()/cancel()
      if (event.error === 'canceled') return;
      log.error('utterance error', { error: event.error, index });
      this.emit('error', { error: new Error(`SpeechSynthesis error: ${event.error}`) });
      this.state = 'idle';
    };

    this.currentUtterance = utterance;
    this.synth.speak(utterance);
  }

  /** Simple CJK detection for auto language. */
  private detectLanguage(text: string): string {
    const cjkCount = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
    return cjkCount > text.length * 0.1 ? 'zh-CN' : 'en-US';
  }

  private mapVoices(raw: SpeechSynthesisVoice[]): TTSVoice[] {
    return raw.map((v) => ({
      id: v.name,
      name: v.name,
      lang: v.lang,
      engineName: this.name,
    }));
  }

  private emit<E extends TTSEngineEvent>(event: E, payload: TTSEventPayloads[E]): void {
    this.listeners.get(event)?.forEach((cb) => {
      try {
        cb(payload);
      } catch (err) {
        log.error('event listener error', { event, err });
      }
    });
  }
}

// Re-import for the emit method type
import type { TTSEventPayloads } from '@/tts/types';
```

**Step 2: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'WebSpeechEngine' | head -5`
Expected: No errors

**Step 3: Commit**

```bash
git add src/tts/engines/
git commit -m "feat(tts): implement WebSpeechEngine with segmented playback"
```

---

### Task 4: Playback Controller

**Files:**

- Create: `src/tts/PlaybackController.ts`

**Step 1: Implement PlaybackController**

```typescript
// src/tts/PlaybackController.ts
import { createLogger } from '@/utils/logger';

import { processForTTS } from '@/tts/processors';

import type {
  ITTSEngine,
  PlaybackEvent,
  PlaybackState,
  PlayRequest,
  SpeakOptions,
} from '@/tts/types';

const log = createLogger('PlaybackController');

type PlaybackEventCallback = (data?: unknown) => void;

/**
 * Manages playback queue and state machine.
 * Connects TextProcessor → ITTSEngine, provides simple API to consumers.
 */
export class PlaybackController {
  private engine: ITTSEngine;
  private _state: PlaybackState = 'idle';
  private _currentRequest: PlayRequest | null = null;
  private _currentSegmentIndex = 0;
  private listeners = new Map<PlaybackEvent, Set<PlaybackEventCallback>>();

  constructor(engine: ITTSEngine) {
    this.engine = engine;
    this.setupEngineListeners();
  }

  get state(): PlaybackState {
    return this._state;
  }

  get currentRequestId(): string | null {
    return this._currentRequest?.id ?? null;
  }

  get currentSegmentIndex(): number {
    return this._currentSegmentIndex;
  }

  play(request: PlayRequest, options: SpeakOptions = {}): void {
    log.debug('play requested', { id: request.id, source: request.source });

    // Stop current playback if any
    if (this._state !== 'idle') {
      this.engine.stop();
    }

    this._currentRequest = request;
    const segments = processForTTS(request.content, request.source);

    if (segments.length === 0) {
      log.debug('no segments to play', { id: request.id });
      this._currentRequest = null;
      return;
    }

    this._state = 'playing';
    this._currentSegmentIndex = 0;
    this.emit('state-change');
    this.emit('request-start');

    this.engine.speak(segments, options);
  }

  pause(): void {
    if (this._state === 'playing') {
      this.engine.pause();
      this._state = 'paused';
      this.emit('state-change');
    }
  }

  resume(): void {
    if (this._state === 'paused') {
      this.engine.resume();
      this._state = 'playing';
      this.emit('state-change');
    }
  }

  stop(): void {
    if (this._state !== 'idle') {
      this.engine.stop();
      this._state = 'idle';
      this._currentRequest = null;
      this._currentSegmentIndex = 0;
      this.emit('state-change');
      this.emit('request-end');
    }
  }

  /** Replace the engine (for settings changes). Stops current playback. */
  setEngine(engine: ITTSEngine): void {
    this.stop();
    this.cleanupEngineListeners();
    this.engine.dispose();
    this.engine = engine;
    this.setupEngineListeners();
  }

  getEngine(): ITTSEngine {
    return this.engine;
  }

  on(event: PlaybackEvent, callback: PlaybackEventCallback): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }

  off(event: PlaybackEvent, callback: PlaybackEventCallback): void {
    this.listeners.get(event)?.delete(callback);
  }

  dispose(): void {
    this.stop();
    this.cleanupEngineListeners();
    this.engine.dispose();
    this.listeners.clear();
  }

  // --- Private ---

  private onSegmentStart = (payload: { index: number }) => {
    this._currentSegmentIndex = payload.index;
  };

  private onEnd = () => {
    log.debug('playback ended', { id: this._currentRequest?.id });
    this._state = 'idle';
    this._currentRequest = null;
    this._currentSegmentIndex = 0;
    this.emit('state-change');
    this.emit('request-end');
  };

  private onError = (payload: { error: Error }) => {
    log.error('engine error', { error: payload.error.message });
    this._state = 'idle';
    this._currentRequest = null;
    this.emit('error');
    this.emit('state-change');
  };

  private setupEngineListeners(): void {
    this.engine.on('segment-start', this.onSegmentStart);
    this.engine.on('end', this.onEnd);
    this.engine.on('error', this.onError);
  }

  private cleanupEngineListeners(): void {
    this.engine.off('segment-start', this.onSegmentStart);
    this.engine.off('end', this.onEnd);
    this.engine.off('error', this.onError);
  }

  private emit(event: PlaybackEvent): void {
    this.listeners.get(event)?.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        log.error('listener error', { event, err });
      }
    });
  }
}
```

**Step 2: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'PlaybackController' | head -5`
Expected: No errors

**Step 3: Commit**

```bash
git add src/tts/PlaybackController.ts
git commit -m "feat(tts): add PlaybackController with queue and state machine"
```

---

### Task 5: TTS React Context

**Files:**

- Create: `src/tts/TTSContext.tsx`
- Create: `src/tts/useTTS.ts`

**Step 1: Create TTSContext provider**

```typescript
// src/tts/TTSContext.tsx
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { createLogger } from '@/utils/logger';

import { WebSpeechEngine } from '@/tts/engines/WebSpeechEngine';
import { PlaybackController } from '@/tts/PlaybackController';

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
```

```typescript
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
```

**Step 2: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'tts/' | head -10`
Expected: No errors in tts/ files

**Step 3: Commit**

```bash
git add src/tts/TTSContext.tsx src/tts/useTTS.ts
git commit -m "feat(tts): add TTSContext provider and useTTS hook"
```

---

### Task 6: TTSButton Component

**Files:**

- Create: `src/components/shared/TTSButton.tsx`

**Step 1: Create the TTS button component**

The button sits next to CopyButton. Three visual states: idle (speaker icon), playing (animated), paused.

```tsx
// src/components/shared/TTSButton.tsx
import { Pause, Volume2 } from 'lucide-react';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useTTS } from '@/tts/useTTS';

interface TTSButtonProps {
  /** Unique ID for this content (e.g. message ID) */
  contentId: string;
  /** Text content to speak */
  text: string;
  /** Additional CSS classes */
  className?: string;
}

const TTSButton: React.FC<TTSButtonProps> = ({ contentId, text, className = '' }) => {
  const { t } = useTranslation('chat');
  const { speak, pause, resume, stop, state, currentId, isSupported } = useTTS();

  const isThisPlaying = currentId === contentId && state === 'playing';
  const isThisPaused = currentId === contentId && state === 'paused';
  const isActive = isThisPlaying || isThisPaused;

  const handleClick = useCallback(() => {
    if (isThisPlaying) {
      pause();
    } else if (isThisPaused) {
      resume();
    } else {
      // Stop any current playback, start this one
      if (state !== 'idle') stop();
      speak(contentId, text);
    }
  }, [isThisPlaying, isThisPaused, state, pause, resume, stop, speak, contentId, text]);

  if (!isSupported) return null;

  const title = isThisPlaying
    ? t('tts.pause', 'Pause')
    : isThisPaused
      ? t('tts.resume', 'Resume')
      : t('tts.speak', 'Read aloud');

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`p-1.5 rounded-md transition-all ${
        isActive
          ? 'text-blue-500 dark:text-blue-400'
          : 'text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
      } ${className}`}
      title={title}
      aria-label={title}
    >
      {isThisPlaying ? (
        // Animated sound wave icon
        <span className="flex items-center gap-[2px] w-3.5 h-3.5 justify-center">
          <span className="w-[2px] h-2 bg-current rounded-full animate-[tts-bar1_0.8s_ease-in-out_infinite]" />
          <span className="w-[2px] h-3 bg-current rounded-full animate-[tts-bar2_0.8s_ease-in-out_infinite_0.2s]" />
          <span className="w-[2px] h-1.5 bg-current rounded-full animate-[tts-bar3_0.8s_ease-in-out_infinite_0.4s]" />
        </span>
      ) : isThisPaused ? (
        <Pause className="w-3.5 h-3.5" />
      ) : (
        <Volume2 className="w-3.5 h-3.5" />
      )}
    </button>
  );
};

export default TTSButton;
```

**Step 2: Add CSS keyframes for the sound wave animation**

Find the global CSS file (likely `src/index.css` or `src/App.css`) and add:

```css
@keyframes tts-bar1 {
  0%,
  100% {
    height: 4px;
  }
  50% {
    height: 12px;
  }
}
@keyframes tts-bar2 {
  0%,
  100% {
    height: 12px;
  }
  50% {
    height: 4px;
  }
}
@keyframes tts-bar3 {
  0%,
  100% {
    height: 6px;
  }
  50% {
    height: 10px;
  }
}
```

**Step 3: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'TTSButton' | head -5`
Expected: No errors

**Step 4: Commit**

```bash
git add src/components/shared/TTSButton.tsx src/index.css
git commit -m "feat(tts): add TTSButton component with animated sound wave"
```

---

### Task 7: Integrate TTSButton into MessageTimestamp

**Files:**

- Modify: `src/features/chat/components/MessageTimestamp.tsx:11-15,98,160-167`

**Step 1: Add TTSButton import and prop type**

At the top of `MessageTimestamp.tsx`, add the import:

```typescript
import TTSButton from '@/components/shared/TTSButton';
```

**Step 2: Insert TTSButton before CopyButton**

In the JSX, inside the `<div className="flex items-center gap-1">` block (line 98), insert the TTSButton **before** the existing CopyButton block (line 160-167).

Find the block:

```tsx
          {/* Copy button for assistant messages with content */}
          {message.type === 'assistant' && message.content && !message.isToolUse && CopyButton && (
            <CopyButton
```

Insert **before** that block:

```tsx
{
  /* TTS button for assistant messages with content */
}
{
  message.type === 'assistant' && message.content && !message.isToolUse && (
    <TTSButton
      contentId={message.id || `msg-${message.timestamp}`}
      text={String(message.content)}
      className="opacity-0 group-hover:opacity-100 transition-opacity"
    />
  );
}
```

Note: The TTSButton manages its own visibility override when active (always visible during playback), so the `opacity-0 group-hover:opacity-100` is only the idle state.

But we need TTSButton to override opacity when active. Update TTSButton's className logic:

In `TTSButton.tsx`, change the className prop usage:

```tsx
      className={`p-1.5 rounded-md transition-all ${
        isActive
          ? 'text-blue-500 dark:text-blue-400 !opacity-100'
          : 'text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
      } ${className}`}
```

The `!opacity-100` will override the parent's `opacity-0` when the button is active.

**Step 3: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'MessageTimestamp' | head -5`
Expected: No errors

**Step 4: Commit**

```bash
git add src/features/chat/components/MessageTimestamp.tsx src/components/shared/TTSButton.tsx
git commit -m "feat(tts): integrate TTSButton into message timestamp row"
```

---

### Task 8: Add TTSProvider to App

**Files:**

- Modify: `src/App.tsx:28,49-50`

**Step 1: Import TTSProvider**

Add import:

```typescript
import { TTSProvider } from '@/tts/TTSContext';
```

**Step 2: Wrap with TTSProvider**

Insert `<TTSProvider>` inside the provider tree. Place it after `<ThemeProvider>` and before `<AuthProvider>` (TTS doesn't need auth, but needs to be available everywhere):

```tsx
<ThemeProvider>
  <TTSProvider>
    <AuthProvider>...</AuthProvider>
  </TTSProvider>
</ThemeProvider>
```

**Step 3: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'App.tsx' | head -5`
Expected: No errors

**Step 4: Commit**

```bash
git add src/App.tsx
git commit -m "feat(tts): add TTSProvider to app component tree"
```

---

### Task 9: Continuous Read Mode

**Files:**

- Modify: `src/features/chat/components/ChatInterface.tsx`

**Step 1: Import useTTS**

Add to imports:

```typescript
import { useTTS } from '@/tts/useTTS';
```

**Step 2: Add auto-read effect**

Inside the `ChatInterface` component, after existing hooks, add:

```typescript
// TTS auto-read: speak new assistant messages when continuous mode is on
const tts = useTTS();
const lastAutoReadIdRef = useRef<string | null>(null);

useEffect(() => {
  if (!tts.autoReadEnabled || !messages || messages.length === 0) return;

  const lastMsg = messages[messages.length - 1];
  // Only auto-read assistant text messages that are done streaming
  if (
    lastMsg &&
    lastMsg.type === 'assistant' &&
    lastMsg.content &&
    !lastMsg.isToolUse &&
    !lastMsg.isThinking &&
    !lastMsg.isStreaming &&
    lastMsg.id !== lastAutoReadIdRef.current
  ) {
    const msgId = lastMsg.id || `msg-${lastMsg.timestamp}`;
    lastAutoReadIdRef.current = lastMsg.id ?? null;
    tts.speak(msgId, String(lastMsg.content), 'message');
  }
}, [messages, tts]);
```

This effect:

- Watches for new messages
- Only triggers for assistant messages that aren't streaming/thinking/tool-use
- Tracks `lastAutoReadIdRef` to avoid re-reading the same message
- Uses the same `speak` API as TTSButton

**Step 3: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'ChatInterface' | head -5`
Expected: No errors

**Step 4: Commit**

```bash
git add src/features/chat/components/ChatInterface.tsx
git commit -m "feat(tts): add continuous read mode to ChatInterface"
```

---

### Task 10: TTS Settings UI

**Files:**

- Modify: `src/features/settings/components/AppearanceSettings.tsx`

**Step 1: Add TTS settings section**

Import useTTS and add a TTS settings section below the language selector:

```tsx
import { Volume2 } from 'lucide-react';

import { useTTS } from '@/tts/useTTS';
```

Inside the component, after the LanguageSelector div, add:

```tsx
{
  /* TTS Settings */
}
<TTSSettings />;
```

Create a sub-component `TTSSettings` in the same file (or a separate file `src/features/settings/components/TTSSettings.tsx`):

```tsx
const TTSSettings: React.FC = () => {
  const { t } = useTranslation('settings');
  const tts = useTTS();

  if (!tts.isSupported) return null;

  return (
    <div className="space-y-2 mt-4">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
        {t('tts.title', 'Text to Speech')}
      </h4>

      {/* Voice selector */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <label className="flex items-center gap-2 text-sm text-gray-900 dark:text-white mb-2">
          <Volume2 className="h-4 w-4 text-gray-600 dark:text-gray-400" />
          {t('tts.voice', 'Voice')}
        </label>
        <select
          value={tts.selectedVoice?.id || ''}
          onChange={(e) => {
            const voice = tts.voices.find((v) => v.id === e.target.value);
            if (voice) tts.setVoice(voice);
          }}
          className="w-full px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
        >
          <option value="">{t('tts.systemDefault', 'System Default')}</option>
          {tts.voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      </div>

      {/* Rate slider */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <div className="flex items-center justify-between text-sm text-gray-900 dark:text-white mb-1">
          <span>{t('tts.rate', 'Speed')}</span>
          <span className="text-xs text-gray-500">{tts.rate.toFixed(1)}x</span>
        </div>
        <input
          type="range"
          min="0.5"
          max="2.0"
          step="0.1"
          value={tts.rate}
          onChange={(e) => tts.setRate(parseFloat(e.target.value))}
          className="w-full accent-blue-500"
        />
      </div>

      {/* Volume slider */}
      <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-transparent">
        <div className="flex items-center justify-between text-sm text-gray-900 dark:text-white mb-1">
          <span>{t('tts.volume', 'Volume')}</span>
          <span className="text-xs text-gray-500">{Math.round(tts.volume * 100)}%</span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={tts.volume}
          onChange={(e) => tts.setVolume(parseFloat(e.target.value))}
          className="w-full accent-blue-500"
        />
      </div>

      {/* Auto-read toggle */}
      <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border border-transparent hover:border-gray-300 dark:hover:border-gray-600">
        <span className="text-sm text-gray-900 dark:text-white">
          {t('tts.autoRead', 'Continuous Reading')}
        </span>
        <button
          onClick={tts.toggleAutoRead}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
            tts.autoReadEnabled ? 'bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              tts.autoReadEnabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {/* Test button */}
      <button
        onClick={() =>
          tts.speak('tts-test', t('tts.testText', 'This is a TTS test. 这是语音朗读测试。'))
        }
        className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        ▶ {t('tts.testButton', 'Test Voice')}
      </button>
    </div>
  );
};
```

**Step 2: Verify compilation**

Run: `npx tsc --noEmit 2>&1 | grep 'AppearanceSettings' | head -5`
Expected: No errors

**Step 3: Commit**

```bash
git add src/features/settings/components/AppearanceSettings.tsx
git commit -m "feat(tts): add TTS settings to appearance settings page"
```

---

### Task 11: i18n Keys

**Files:**

- Modify: `src/i18n/locales/en/chat.json`
- Modify: `src/i18n/locales/en/settings.json`
- Modify corresponding `zh/chat.json` and `zh/settings.json` if they exist

**Step 1: Add TTS i18n keys**

In `chat.json`, add under the top-level object:

```json
{
  "tts": {
    "speak": "Read aloud",
    "pause": "Pause",
    "resume": "Resume",
    "stop": "Stop"
  }
}
```

In `settings.json`, add:

```json
{
  "tts": {
    "title": "Text to Speech",
    "voice": "Voice",
    "systemDefault": "System Default",
    "rate": "Speed",
    "volume": "Volume",
    "autoRead": "Continuous Reading",
    "testButton": "Test Voice",
    "testText": "This is a TTS test. 这是语音朗读测试。"
  }
}
```

Add corresponding Chinese translations in `zh/chat.json` and `zh/settings.json`:

chat.json:

```json
{
  "tts": {
    "speak": "朗读",
    "pause": "暂停",
    "resume": "继续",
    "stop": "停止"
  }
}
```

settings.json:

```json
{
  "tts": {
    "title": "语音朗读",
    "voice": "语音",
    "systemDefault": "系统默认",
    "rate": "语速",
    "volume": "音量",
    "autoRead": "连续朗读",
    "testButton": "试听",
    "testText": "这是语音朗读测试。This is a TTS test."
  }
}
```

**Step 2: Commit**

```bash
git add src/i18n/
git commit -m "feat(tts): add i18n keys for TTS (en + zh)"
```

---

### Task 12: Final Verification & Quality Check

**Step 1: Run full quality check**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format)

**Step 2: Fix any issues**

If `npm run check` reports errors:

- Fix TypeScript errors first
- Run `npm run lint:fix` for auto-fixable lint issues
- Run `npm run format` for formatting

**Step 3: Manual smoke test**

1. Start dev server: `npm run dev`
2. Open browser, navigate to a session with assistant messages
3. Verify 🔊 icon appears on hover of assistant messages (left of copy button)
4. Click the icon — should start reading the message
5. Click again — should pause
6. Go to Settings → Appearance — verify TTS settings section appears
7. Change voice, adjust speed, toggle continuous reading
8. Click "Test Voice" — should play test text

**Step 4: Final commit**

```bash
git add -A
git commit -m "feat(tts): complete MVP — Web Speech API with continuous reading"
```
