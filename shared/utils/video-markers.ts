/**
 * Shared utilities for stripping video metadata markers from message content.
 *
 * Video messages in JSONL contain two markers:
 * - Prefix: [Video transcription: "..."]
 * - Suffix: [Video provided at the following path:] followed by the path
 *
 * These markers are for LLM context only and must be stripped before display.
 */

/** Strip the video path marker from the end of content */
export function stripVideoPathMarker(content: string): string {
  return content.replace(/\n\n\[Video provided at the following path:\]\n\S+$/, '');
}

/** Strip the video transcription marker from the beginning of content */
export function stripVideoTranscriptionMarker(content: string): string {
  // Use [\s\S]*? to handle transcriptions containing double quotes
  return content.replace(/^\[Video transcription: "[\s\S]*?"\]\n\n/, '');
}

/** Strip all video metadata markers from content for display */
export function stripVideoMarkers(content: string): string {
  return stripVideoTranscriptionMarker(stripVideoPathMarker(content));
}
