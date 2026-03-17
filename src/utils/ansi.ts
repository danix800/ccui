/**
 * Strip ANSI escape sequences from a string.
 * Handles SGR (colors/styles), cursor movement, erase, and OSC sequences.
 */
// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1B(?:\[[0-9;]*[A-Za-z]|\].*?(?:\x07|\x1B\\)|\([A-Za-z])/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}
