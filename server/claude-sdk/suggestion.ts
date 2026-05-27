/**
 * Prompt Suggestion Generator
 * Generates "next step" suggestions after a conversation turn completes.
 * Uses a lightweight Anthropic Messages API call (not the Agent SDK)
 * to avoid spawning a heavy CLI subprocess.
 */

// ---------------------------------------------------------------------------
// Suggestion Prompt (adapted from Claude Code TUI)
// ---------------------------------------------------------------------------

import { getInjectionConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const SUGGESTION_PROMPT = `[SUGGESTION MODE: Suggest what the user might naturally type next into Claude Code.]

FIRST: Look at the user's recent messages and original request.

Your job is to predict what THEY would type - not what you think they should do.

THE TEST: Would they think "I was just about to type that"?

EXAMPLES:
User asked "fix the bug and run tests", bug is fixed → "run the tests"
After code written → "try it out"
Claude offers options → suggest the one the user would likely pick, based on conversation
Claude asks to continue → "yes" or "go ahead"
Task complete, obvious follow-up → "commit this" or "push it"
After error or misunderstanding → silence (let them assess/correct)

Be specific: "run the tests" beats "continue".

NEVER SUGGEST:
- Evaluative ("looks good", "thanks")
- Questions ("what about...?")
- Claude-voice ("Let me...", "I'll...", "Here's...")
- New ideas they didn't ask about
- Multiple sentences

Stay silent if the next step isn't obvious from what the user said.

Format: 2-12 words, match the user's style. Or nothing.

Reply with ONLY the suggestion, no quotes or explanation.`;

// ---------------------------------------------------------------------------
// Filter Logic
// ---------------------------------------------------------------------------

/** Single-word inputs that are valid as suggestions */
const ALLOWED_SINGLE_WORDS = new Set([
  'yes',
  'yeah',
  'yep',
  'yea',
  'yup',
  'sure',
  'ok',
  'okay',
  'push',
  'commit',
  'deploy',
  'stop',
  'continue',
  'check',
  'exit',
  'quit',
  'no',
]);

/**
 * Returns true if the suggestion should be filtered out (not shown to user).
 */
export function shouldFilterSuggestion(suggestion: string | null): boolean {
  if (!suggestion) return true;

  const lower = suggestion.toLowerCase();
  const wordCount = suggestion.trim().split(/\s+/).length;

  // Meta-text
  if (
    lower === 'done' ||
    lower === 'nothing found' ||
    lower === 'nothing found.' ||
    lower.startsWith('nothing to suggest') ||
    lower.startsWith('no suggestion') ||
    /\bsilence is\b|\bstay(s|ing)? silent\b/.test(lower) ||
    /^\W*silence\W*$/.test(lower)
  )
    return true;

  // Wrapped meta-reasoning: (silence — ...), [no suggestion]
  if (/^\(.*\)$|^\[.*\]$/.test(suggestion)) return true;

  // Error messages
  if (
    lower.startsWith('api error:') ||
    lower.startsWith('prompt is too long') ||
    lower.startsWith('request timed out') ||
    lower.startsWith('invalid api key')
  )
    return true;

  // Prefixed label pattern: "Label: something"
  if (/^\w+:\s/.test(suggestion)) return true;

  // Too few words (unless whitelisted)
  if (wordCount < 2 && !suggestion.startsWith('/') && !ALLOWED_SINGLE_WORDS.has(lower)) return true;

  // Too many words or too long
  if (wordCount > 12) return true;
  if (suggestion.length >= 100) return true;

  // Multiple sentences
  if (/[.!?]\s+[A-Z]/.test(suggestion)) return true;

  // Has formatting (newlines, markdown)
  if (/[\n*]|\*\*/.test(suggestion)) return true;

  // Evaluative language
  if (
    /thanks|thank you|looks good|sounds good|that works|that worked|that's all|nice|great|perfect|makes sense|awesome|excellent/.test(
      lower
    )
  )
    return true;

  // Claude-voice
  if (
    /^(let me|i'll|i've|i'm|i can|i would|i think|i notice|here's|here is|here are|that's|this is|this will|you can|you should|you could|sure,|of course|certainly)/i.test(
      suggestion
    )
  )
    return true;

  return false;
}

// ---------------------------------------------------------------------------
// Conversation Context Tracking
// ---------------------------------------------------------------------------

/** Stores the last assistant message text per session for suggestion context */
const lastAssistantMessages = new Map<string, string>();

/**
 * Track the last assistant message for a session (called from message-loop).
 */
export function trackAssistantMessage(sessionId: string, text: string): void {
  // Keep only the last ~500 chars for context efficiency
  lastAssistantMessages.set(sessionId, text.slice(-500));
}

/**
 * Get the last tracked assistant message for a session.
 */
export function getLastAssistantMessage(sessionId: string): string | undefined {
  return lastAssistantMessages.get(sessionId);
}

/**
 * Clear tracked messages for a session.
 */
export function clearTrackedMessages(sessionId: string): void {
  lastAssistantMessages.delete(sessionId);
}

// ---------------------------------------------------------------------------
// Generation (lightweight Anthropic Messages API call)
// ---------------------------------------------------------------------------

// Track in-flight suggestion per session to avoid duplicates
const inflightSuggestions = new Map<string, AbortController>();

/**
 * Generate a prompt suggestion for the given session.
 * Uses the Anthropic Messages API directly (via fetch) to avoid
 * spawning a heavy CLI subprocess through the Agent SDK.
 *
 * @param sessionId - The provider session ID
 * @param ws - WebSocket writer to send the suggestion event
 */
export async function generateSuggestion(
  sessionId: string,
  ws: { send?: (data: unknown) => void }
): Promise<void> {
  // Abort any in-flight suggestion for this session
  const existing = inflightSuggestions.get(sessionId);
  if (existing) {
    existing.abort();
  }

  const abortController = new AbortController();
  inflightSuggestions.set(sessionId, abortController);

  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      log.warn('No ANTHROPIC_API_KEY found, skipping suggestion generation');
      inflightSuggestions.delete(sessionId);
      return;
    }

    // Build messages with conversation context
    const lastAssistant = lastAssistantMessages.get(sessionId);
    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    if (lastAssistant) {
      // Provide the last assistant message as context
      messages.push({ role: 'assistant', content: lastAssistant });
    }
    messages.push({ role: 'user', content: SUGGESTION_PROMPT });

    const baseUrl = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
    log.debug(`Generating suggestion for session ${sessionId}...`);

    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: getInjectionConfig().llmModel,
        max_tokens: 50,
        messages,
      }),
      signal: abortController.signal,
    });

    inflightSuggestions.delete(sessionId);

    if (!response.ok) {
      log.warn(`API returned ${response.status} for session ${sessionId}`);
      return;
    }

    const data = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };

    const textBlock = data.content?.find((b) => b.type === 'text');
    const suggestionText = textBlock?.text?.trim() ?? null;

    // Filter and send
    if (!shouldFilterSuggestion(suggestionText) && suggestionText) {
      ws.send?.({
        type: 'suggestion.result',
        sessionId,
        suggestion: suggestionText,
        timestamp: Date.now(),
      });
      log.debug(`Generated for session ${sessionId}: "${suggestionText}"`);
    } else {
      log.debug(`Filtered for session ${sessionId}: "${suggestionText}"`);
    }
  } catch (error: unknown) {
    inflightSuggestions.delete(sessionId);
    // Don't propagate — suggestion failure should never affect the main flow
    if (!(error instanceof Error && error.name === 'AbortError')) {
      log.warn(`Generation failed for session ${sessionId}:`, {
        err: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }
}

/**
 * Abort any in-flight suggestion for a session.
 */
export function abortSuggestion(sessionId: string): void {
  const controller = inflightSuggestions.get(sessionId);
  if (controller) {
    controller.abort();
    inflightSuggestions.delete(sessionId);
  }
}
