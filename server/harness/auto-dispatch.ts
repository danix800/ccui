/**
 * F-I8-2: compute auto-dispatch candidates after a dependency target resolves.
 *
 * Sprint 2 F-I8 added the "notify Planner of unblocked items" path. This
 * module is the "auto-dispatch the unblocked Generator" extension: when a
 * dependency was registered with `on_resolve='auto_dispatch'` and ALL of its
 * source's dependencies have been resolved, the source feature item is
 * eligible for direct dispatch (skipping the human-in-the-loop notify).
 *
 * Candidate eligibility:
 *  - the dep targeting `resolvedFeatureId` has `on_resolve='auto_dispatch'`
 *  - every dep of that source is resolved (no other gate left open)
 *  - the source feature_item is still `status='pending'`
 *  - the source feature_item has a non-empty `dispatch_brief`
 *
 * Callers MUST treat the returned candidates as best-effort: any dispatch
 * failure is expected to fall back to the Sprint 2 F-I8 notify path so the
 * Planner can still drive the work manually.
 */

import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface ComputeInput {
  resolvedFeatureId: string;
  /**
   * Legacy back-pressure flag: if `true`, short-circuit and let the Sprint 2
   * F-I8 notify path own the unblock. Used by callers that want to disable
   * auto-dispatch wholesale without touching DB rows.
   */
  allResolvedNotify?: boolean;
}

export interface AutoDispatchCandidate {
  featureId: string;
  dispatchBrief: string;
  /**
   * Filled in by the route layer before invoking `dispatchAutoGenerator`.
   * Computing them here would require the route's `featureListId` context;
   * leave empty here and let the wire-up code fill from the FL.
   */
  parentSessionId: string;
  projectPath: string;
}

export function computeAutoDispatchCandidates(input: ComputeInput): AutoDispatchCandidate[] {
  if (input.allResolvedNotify) return [];
  const out: AutoDispatchCandidate[] = [];
  const deps = harnessDb.getDependenciesByTarget?.(input.resolvedFeatureId) ?? [];
  for (const dep of deps) {
    if (dep.on_resolve !== 'auto_dispatch') continue;
    const sourceDeps = harnessDb.getDependenciesBySource?.(dep.source_id) ?? [];
    const allResolved = sourceDeps.every((d) => d.resolved_at !== null);
    if (!allResolved) continue;
    const item = harnessDb.getFeatureItem?.(dep.source_id);
    if (!item || item.status !== 'pending') continue;
    if (!item.dispatch_brief) {
      log.warn(
        `auto-dispatch skip: ${dep.source_id} has on_resolve=auto_dispatch but no dispatch_brief`
      );
      continue;
    }
    out.push({
      featureId: dep.source_id,
      dispatchBrief: item.dispatch_brief,
      parentSessionId: '',
      projectPath: '',
    });
  }
  return out;
}
