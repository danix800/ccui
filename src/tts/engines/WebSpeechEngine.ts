// src/tts/engines/WebSpeechEngine.ts
import { createLogger } from '@/utils/logger';

import type {
  EngineState,
  ITTSEngine,
  SpeakOptions,
  TextSegment,
  TTSEngineEvent,
  TTSEventCallback,
  TTSEventPayloads,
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
    // Reset internal state without emitting 'end' event —
    // 'end' means "playback finished", not "new playback starting".
    // Emitting 'end' here would cause PlaybackController.onEnd() to
    // reset its state back to 'idle', undoing the 'playing' state
    // that controller.play() just set.
    this.synth.cancel();
    this.state = 'idle';
    this.segments = [];
    this.currentIndex = 0;
    this.currentUtterance = null;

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
    // Emit end event to notify controller of immediate stop
    this.emit('end', undefined);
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
