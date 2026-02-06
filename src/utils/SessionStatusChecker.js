/**
 * Utility for checking session status via WebSocket
 * Extracted from useSessionLoader.js to separate concerns
 */
export class SessionStatusChecker {
  static checkSessionStatus(ws, sendMessage, sessionId, provider) {
    if (ws && sendMessage && sessionId) {
      sendMessage({
        type: 'check-session-status',
        sessionId,
        provider: provider || 'claude'
      });
    }
  }

  static getProvider() {
    return localStorage.getItem('selected-provider') || 'claude';
  }

  static setCursorSessionId(sessionId) {
    sessionStorage.setItem('cursorSessionId', sessionId);
  }

  static removeCursorSessionId() {
    sessionStorage.removeItem('cursorSessionId');
  }
}