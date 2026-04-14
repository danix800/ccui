// src/tts/PlaybackController.ts
import { processForTTS } from '@/tts/processors';
import { createLogger } from '@/utils/logger';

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
