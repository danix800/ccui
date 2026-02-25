/**
 * WebSocket interface for session status checking
 */
export interface StatusWebSocket {
  sendMessage?: (message: unknown) => void;
}

/**
 * Session status message interface
 */
export interface SessionStatusMessage {
  type: 'check-session-status';
  sessionId: string;
  provider: 'claude' | 'cursor' | 'codex';
}

/**
 * Provider type
 */
export type Provider = 'claude' | 'cursor' | 'codex';

/**
 * Utility for checking session status via WebSocket
 * Extracted from useSessionLoader.js to separate concerns
 */
export class SessionStatusChecker {
  /**
   * Check session status through WebSocket
   * @param ws - WebSocket instance
   * @param sendMessage - Function to send WebSocket messages
   * @param sessionId - Session ID to check
   * @param provider - Session provider
   */
  static checkSessionStatus(
    ws: StatusWebSocket | null,
    sendMessage: ((message: unknown) => void) | undefined,
    sessionId: string | null | undefined,
    provider?: Provider
  ): void {
    if (ws && sendMessage && sessionId) {
      sendMessage({
        type: 'check-session-status',
        sessionId,
        provider: provider || 'claude',
      } as SessionStatusMessage);
    }
  }

  /**
   * Get provider from localStorage
   * @returns The selected provider or default 'claude'
   */
  static getProvider(): Provider {
    const provider = localStorage.getItem('selected-provider');
    return (provider as Provider) || 'claude';
  }

  /**
   * Set Cursor session ID in sessionStorage
   * @param sessionId - The session ID to store
   */
  static setCursorSessionId(sessionId: string): void {
    sessionStorage.setItem('cursorSessionId', sessionId);
  }

  /**
   * Remove Cursor session ID from sessionStorage
   */
  static removeCursorSessionId(): void {
    sessionStorage.removeItem('cursorSessionId');
  }
}
