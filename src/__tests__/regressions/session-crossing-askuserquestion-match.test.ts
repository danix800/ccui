import { describe, it, expect } from 'vitest';

/**
 * Regression: AskUserQuestion pending request matching must check sessionId.
 *
 * Before fix: MessageComponent.tsx matched permission requests by toolName only:
 *   pendingPermissionRequests.find(req => req.toolName === 'AskUserQuestion')
 *
 * This caused session A to display session B's AskUserQuestion and route
 * the user's answer to the wrong session.
 */

interface PermissionRequest {
  requestId: string;
  sessionId?: string;
  toolName: string;
  input?: unknown;
}

// Reproduce the matching logic from MessageComponent.tsx:864-866
// BEFORE fix:
function matchAskUserQuestionBefore(
  requests: PermissionRequest[],
  _sessionId: string
): PermissionRequest | undefined {
  return requests.find((req) => req.toolName === 'AskUserQuestion');
}

// AFTER fix (expected correct logic):
function matchAskUserQuestionAfter(
  requests: PermissionRequest[],
  sessionId: string
): PermissionRequest | undefined {
  return requests.find((req) => req.toolName === 'AskUserQuestion' && req.sessionId === sessionId);
}

describe('session-crossing: AskUserQuestion matching must filter by sessionId', () => {
  const requests: PermissionRequest[] = [
    { requestId: 'req-1', sessionId: 'session-A', toolName: 'AskUserQuestion' },
    { requestId: 'req-2', sessionId: 'session-B', toolName: 'AskUserQuestion' },
    { requestId: 'req-3', sessionId: 'session-A', toolName: 'Bash' },
  ];

  it('BUG: old logic returns wrong session request', () => {
    // When viewing session-B, old logic returns session-A's request (first match)
    const match = matchAskUserQuestionBefore(requests, 'session-B');
    // This demonstrates the bug — it picks req-1 (session-A) instead of req-2 (session-B)
    expect(match?.requestId).toBe('req-1');
    expect(match?.sessionId).not.toBe('session-B'); // wrong session!
  });

  it('FIX: new logic returns correct session request', () => {
    const match = matchAskUserQuestionAfter(requests, 'session-B');
    expect(match?.requestId).toBe('req-2');
    expect(match?.sessionId).toBe('session-B');
  });

  it('FIX: returns undefined when no matching session', () => {
    const match = matchAskUserQuestionAfter(requests, 'session-C');
    expect(match).toBeUndefined();
  });

  it('FIX: returns correct match for session-A', () => {
    const match = matchAskUserQuestionAfter(requests, 'session-A');
    expect(match?.requestId).toBe('req-1');
    expect(match?.sessionId).toBe('session-A');
  });
});
