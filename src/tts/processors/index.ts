// src/tts/processors/index.ts
import { messageProcessor } from '@/tts/processors/message-processor';

import type { TextSegment, TTSSourceType } from '@/tts/types';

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
