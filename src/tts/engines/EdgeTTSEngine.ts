// src/tts/engines/EdgeTTSEngine.ts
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

const log = createLogger('EdgeTTSEngine');

const SPEAK_URL = '/api/tts/speak';
const VOICES_URL = '/api/tts/voices';

// Maximum characters per request to avoid timeouts
const MAX_SEGMENT_CHARS = 500;

/**
 * Get auth token from localStorage for API requests
 */
function getAuthHeaders(): Record<string, string> {
  const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';
  const token = localStorage.getItem('auth-token');

  if (!isPlatform && token) {
    return { Authorization: `Bearer ${token}` };
  }
  return {};
}

export class EdgeTTSEngine implements ITTSEngine {
  readonly name = 'edge-tts';
  readonly supportsStreaming = false;

  private state: EngineState = 'idle';
  private audio: HTMLAudioElement | null = null;
  private segments: TextSegment[] = [];
  private currentIndex = 0;
  private options: SpeakOptions = {};
  private stopped = false;
  private paused = false;
  /** Incremented on each speak() call; async operations check this to detect stale chains. */
  private generation = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private listeners = new Map<TTSEngineEvent, Set<TTSEventCallback<any>>>();
  private voicesCache: TTSVoice[] | null = null;

  speak(segments: TextSegment[], options: SpeakOptions): void {
    // Reset internal state without emitting 'end' event —
    // 'end' means "playback finished", not "new playback starting".
    // Emitting 'end' here would cause PlaybackController.onEnd() to
    // reset its state back to 'idle', undoing the 'playing' state
    // that controller.play() just set (React batches both setState
    // calls and the last one — 'idle' — wins).
    this.stopped = true;
    this.state = 'idle';
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
      this.audio = null;
    }

    this.segments = segments;
    this.currentIndex = 0;
    this.options = options;
    this.stopped = false;
    this.paused = false;

    // Increment generation so any in-flight async operations from
    // a previous speak() call detect they are stale and bail out.
    // The boolean `stopped` flag alone is insufficient because it
    // is set true then immediately false in the same synchronous
    // block — by the time an awaited promise resumes, `stopped`
    // is already false and the old chain continues.
    const gen = ++this.generation;

    if (segments.length === 0) {
      this.emit('end', undefined);
      return;
    }

    this.state = 'speaking';
    void this.speakSegment(0, gen);
  }

  pause(): void {
    if (this.state === 'speaking') {
      this.paused = true;
      this.state = 'paused';
      if (this.audio) {
        this.audio.pause();
      }
    }
  }

  resume(): void {
    if (this.state === 'paused') {
      this.paused = false;
      this.state = 'speaking';
      if (this.audio) {
        void this.audio.play();
      }
    }
  }

  stop(): void {
    this.stopped = true;
    this.state = 'idle';
    this.segments = [];
    this.currentIndex = 0;
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
      this.audio = null;
    }
    // Emit end event to notify controller of immediate stop
    this.emit('end', undefined);
  }

  getState(): EngineState {
    return this.state;
  }

  async getVoices(): Promise<TTSVoice[]> {
    if (this.voicesCache) return this.voicesCache;

    try {
      const resp = await fetch(VOICES_URL, {
        headers: getAuthHeaders(),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { voices: TTSVoice[] };
      this.voicesCache = data.voices;
      log.info('Edge TTS voices loaded', { count: data.voices.length });
      return data.voices;
    } catch (err) {
      log.error('failed to load Edge TTS voices', { err });
      return [];
    }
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

  private async speakSegment(index: number, gen: number): Promise<void> {
    if (gen !== this.generation || this.stopped || index >= this.segments.length) {
      if (!this.stopped && gen === this.generation) {
        this.state = 'idle';
        this.emit('end', undefined);
      }
      return;
    }

    this.currentIndex = index;
    const segment = this.segments[index];
    const text = segment.text.trim();

    if (!text) {
      this.emit('segment-start', { index });
      this.emit('segment-end', { index });
      if (!this.stopped && gen === this.generation) {
        void this.speakSegment(index + 1, gen);
      }
      return;
    }

    this.emit('segment-start', { index });

    try {
      const audioBlob = await this.fetchAudio(text, gen);
      if (gen !== this.generation || this.stopped) return;

      await this.playAudioBlob(audioBlob);
      if (gen !== this.generation || this.stopped) return;

      this.emit('segment-end', { index });

      if (this.state === 'speaking') {
        void this.speakSegment(index + 1, gen);
      }
    } catch (err) {
      if (gen !== this.generation) return; // stale chain, ignore error
      const error = err instanceof Error ? err : new Error(String(err));
      log.error('Edge TTS speak error', { index, err: error.message });
      this.emit('error', { error });
      this.state = 'idle';
    }
  }

  private async fetchAudio(text: string, gen: number): Promise<Blob> {
    // Split long text into chunks if needed
    const chunks = this.splitText(text, MAX_SEGMENT_CHARS);
    const blobs: Blob[] = [];

    for (const chunk of chunks) {
      if (gen !== this.generation || this.stopped) break;
      const blob = await this.fetchChunk(chunk);
      blobs.push(blob);
    }

    return new Blob(blobs, { type: 'audio/mpeg' });
  }

  private async fetchChunk(text: string): Promise<Blob> {
    const body = {
      text,
      voice: this.options.voice?.id,
      rate: this.options.rate,
      volume: this.options.volume,
    };

    const resp = await fetch(SPEAK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`TTS API error ${resp.status}: ${errText}`);
    }

    return resp.blob();
  }

  private playAudioBlob(blob: Blob): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      this.audio = audio;

      audio.onended = () => {
        URL.revokeObjectURL(url);
        this.audio = null;
        resolve();
      };

      audio.onerror = () => {
        URL.revokeObjectURL(url);
        this.audio = null;
        reject(new Error('Audio playback failed'));
      };

      audio.play().catch((err) => {
        URL.revokeObjectURL(url);
        this.audio = null;
        reject(err);
      });
    });
  }

  private splitText(text: string, maxChars: number): string[] {
    if (text.length <= maxChars) return [text];

    const chunks: string[] = [];
    // Split on sentence boundaries first
    const sentences = text.split(/(?<=[.!?。！？\n])\s*/);
    let current = '';

    for (const sentence of sentences) {
      if (current.length + sentence.length <= maxChars) {
        current += sentence;
      } else {
        if (current) chunks.push(current);
        // If single sentence is too long, split by char limit
        if (sentence.length > maxChars) {
          for (let i = 0; i < sentence.length; i += maxChars) {
            chunks.push(sentence.slice(i, i + maxChars));
          }
          current = '';
        } else {
          current = sentence;
        }
      }
    }
    if (current) chunks.push(current);

    return chunks;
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
