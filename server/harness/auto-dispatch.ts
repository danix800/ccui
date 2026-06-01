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

import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

/**
 * F-D3 (Sprint 4): module-level dedupe of items dispatched in a single
 * evaluation cycle. Both the FL-level trigger (when an entire FL
 * approves) and the per-item trigger (when one item approves) can
 * compute the same source item as a candidate; without this set, the
 * Generator would spawn twice and step on its own commits.
 *
 * The set must be cleared at the start of every cycle via
 * `clearAutoDispatchCycle()` so a future evaluation can reconsider items
 * that were claimed previously.
 */
const dispatchedThisCycle = new Set<string>();

/**
 * F-D3 (Sprint 4): clear the dedupe set. Call once at the start of each
 * independent dispatch cycle (e.g. on entry to a submit_evaluation
 * handler) so previously-claimed items become eligible again.
 */
export function clearAutoDispatchCycle(): void {
  dispatchedThisCycle.clear();
}

/**
 * F-D3 (Sprint 4): claim an item for this cycle. Returns true if the
 * caller wins the claim (and therefore MUST dispatch); false if some
 * earlier trigger inside this same cycle already claimed it.
 */
export function claimAutoDispatch(itemId: string): boolean {
  if (dispatchedThisCycle.has(itemId)) return false;
  dispatchedThisCycle.add(itemId);
  return true;
}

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

    if (dep.source_type === 'feature_item') {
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
      continue;
    }

    if (dep.source_type === 'feature_list') {
      // Source is an FL: target its first pending item with a brief.
      // `getFeatureList(...).items` does not expose dispatch_brief (see
      // toFeatureItem at harness-db.ts:357), so query the items table directly.
      const itemRows = db
        .prepare(
          `SELECT id, dispatch_brief
             FROM feature_items
             WHERE feature_list_id = ? AND status = 'pending' AND deleted_at IS NULL
             ORDER BY seq
             LIMIT 1`
        )
        .all(dep.source_id) as Array<{ id: string; dispatch_brief: string | null }>;
      const target = itemRows[0];
      if (!target || !target.dispatch_brief) {
        log.warn(
          `auto-dispatch skip: FL ${dep.source_id} has on_resolve=auto_dispatch but no pending item with dispatch_brief`
        );
        continue;
      }
      out.push({
        featureId: target.id,
        dispatchBrief: target.dispatch_brief,
        parentSessionId: '',
        projectPath: '',
      });
      continue;
    }

    log.warn(`auto-dispatch skip: unknown source_type=${dep.source_type} src=${dep.source_id}`);
  }
  return out;
}
