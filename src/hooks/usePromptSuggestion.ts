import { useState, useCallback, useEffect, useRef } from 'react';

import type { InboundWsEventWithMeta } from '@/utils/websocket';

interface PromptSuggestionState {
  text: string | null;
  sessionId: string | null;
}

interface UsePromptSuggestionReturn {
  /** The current suggestion text, or null if none */
  suggestion: string | null;
  /** Clear the current suggestion */
  clearSuggestion: () => void;
  /** Accept the suggestion — returns the text and clears state */
  acceptSuggestion: () => string | null;
}

/**
 * Hook to manage prompt suggestion state.
 * Listens to WebSocket messages for `suggestion.result` events
 * and provides the current suggestion text for the input placeholder.
 */
export function usePromptSuggestion(
  messages: InboundWsEventWithMeta[],
  currentSessionId: string | null,
  isLoading: boolean
): UsePromptSuggestionReturn {
  const [state, setState] = useState<PromptSuggestionState>({
    text: null,
    sessionId: null,
  });
  const lastProcessedIndexRef = useRef(0);

  // Process new WebSocket messages for suggestion events
  useEffect(() => {
    if (messages.length <= lastProcessedIndexRef.current) return;

    for (let i = lastProcessedIndexRef.current; i < messages.length; i++) {
      const msg = messages[i];
      const data = msg as unknown as {
        type?: string;
        suggestion?: string;
        sessionId?: string;
      };

      if (
        data.type === 'suggestion.result' &&
        data.suggestion &&
        data.sessionId === currentSessionId
      ) {
        setState({
          text: data.suggestion,
          sessionId: data.sessionId,
        });
      }
    }
    lastProcessedIndexRef.current = messages.length;
  }, [messages, currentSessionId]);

  // Clear suggestion when loading starts (new turn begins)
  useEffect(() => {
    if (isLoading) {
      setState({ text: null, sessionId: null });
    }
  }, [isLoading]);

  // Clear suggestion when session changes
  useEffect(() => {
    setState({ text: null, sessionId: null });
    lastProcessedIndexRef.current = 0;
  }, [currentSessionId]);

  const clearSuggestion = useCallback(() => {
    setState({ text: null, sessionId: null });
  }, []);

  const acceptSuggestion = useCallback((): string | null => {
    const text = state.text;
    setState({ text: null, sessionId: null });
    return text;
  }, [state.text]);

  // Only return suggestion for the active session and when not loading
  const suggestion = !isLoading && state.sessionId === currentSessionId ? state.text : null;

  return { suggestion, clearSuggestion, acceptSuggestion };
}
