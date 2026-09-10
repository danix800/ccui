/**
 * Session Shares Service — state-machine wrapper over `sessionSharesDb` repo.
 *
 * Spec: docs/specs/session-share.md §4 (state machine) + §5 (API contracts)
 * Plan: docs/plans/session-share-plan.md P2-4
 *
 * ⚠️ Placeholder stub — real implementation lands in P2-4 (item 7).
 * Failing tests in server/__tests__/regressions/session-share-service.test.ts
 * exercise the interface; they will throw the sentinel error below until the
 * state machine is implemented.
 */

export interface ShareContext {
  token: string;
  appSessionId: string;
  sharedBy: string;
  expiresAt: string;
}

const NOT_IMPLEMENTED = 'session-shares service not implemented (P2-4 pending)';

class SessionSharesServiceStub {
  createOrRenew(_appSessionId: string, _userId: string): ShareContext {
    throw new Error(NOT_IMPLEMENTED);
  }

  rotate(_appSessionId: string, _userId: string): ShareContext {
    throw new Error(NOT_IMPLEMENTED);
  }

  revoke(_appSessionId: string): void {
    throw new Error(NOT_IMPLEMENTED);
  }

  getByAppSession(_appSessionId: string): ShareContext | null {
    throw new Error(NOT_IMPLEMENTED);
  }
}

export const sessionSharesService = new SessionSharesServiceStub();
export default sessionSharesService;
