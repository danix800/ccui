import { api } from './api';

import type { UnknownRecord } from '../types/unknown-record';

/**
 * Status change callback type
 */
export type StatusChangeCallback = (status: 'transcribing' | 'error' | 'success') => void;

/**
 * Transcribe audio using Whisper API
 * @param audioBlob - The audio blob to transcribe
 * @param onStatusChange - Optional callback for status updates
 * @returns Transcribed text
 */
export async function transcribeWithWhisper(
  audioBlob: Blob,
  onStatusChange?: StatusChangeCallback
): Promise<string> {
  const formData = new FormData();
  const fileName = `recording_${Date.now()}.webm`;
  const file = new File([audioBlob], fileName, { type: audioBlob.type });

  formData.append('audio', file);

  const whisperMode = window.localStorage.getItem('whisperMode') || 'default';
  formData.append('mode', whisperMode);

  try {
    // Start with transcribing state
    if (onStatusChange) {
      onStatusChange('transcribing');
    }

    const response = await api.transcribe(formData);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.error || `Transcription error: ${response.status} ${response.statusText}`
      );
    }

    const data = await response.json();
    return data.text || '';
  } catch (error) {
    const isRecord = (value: unknown): value is UnknownRecord =>
      typeof value === 'object' && value !== null;

    const name = isRecord(error) && typeof error.name === 'string' ? error.name : null;
    const message =
      error instanceof Error
        ? error.message
        : isRecord(error) && typeof error.message === 'string'
          ? error.message
          : '';

    if (name === 'TypeError' && message.includes('fetch')) {
      throw new Error('Cannot connect to server. Please ensure the backend is running.');
    }

    throw error instanceof Error ? error : new Error(String(error));
  }
}
