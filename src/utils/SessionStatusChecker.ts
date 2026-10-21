import type { WsCommand } from '@shared/models';

/**
 * WebSocket interface for session status checking
 */
export interface StatusWebSocket {
  sendMessage?: (message: WsCommand) => void;
}

/**
 * Session status message interface
 */
export type SessionStatusMessage = Extract<WsCommand, { type: 'check-session-status' }>;

/**
 * Provider type
 */
export type Provider = 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';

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
    sendMessage: ((message: WsCommand) => void) | undefined,
    sessionId: string | null | undefined,
    provider?: Provider
  ): void {
    if (ws && sendMessage && sessionId) {
      const message: SessionStatusMessage = {
        type: 'check-session-status',
        sessionId,
        provider: provider ?? 'claude',
      };
      sendMessage(message);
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
