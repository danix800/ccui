// shared/types/harness.ts

// ── Feature List ──

export type FeatureStatus = 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';

export interface FeatureItem {
  id: string;
  featureListId: string;
  seq: number;
  name: string;
  description: string | null;
  status: FeatureStatus;
  acceptanceCriteria: string | null;
  notes: string | null;
  brief: string | null;
  scopeFiles: string[] | null;
  assignedSessionId: string | null;
  lockedBy: string | null;
  lockedAt: string | null;
  budgetClass: string | null;
  completedAt: string | null;
  createdAt: string | null;
}

export interface FeatureList {
  id: string;
  sessionId: string;
  projectPath: string | null;
  name: string;
  description: string | null;
  brief: string | null;
  budgetClass: string | null;
  scopeFiles: string[] | null;
  validationCriteria?: Criterion[];
  maxIterations?: number;
  createdAt: string;
  items: FeatureItem[];
}

export interface FeatureStats {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  blocked: number;
  skipped: number;
}

// ── Harness Reports ──

export type ReportType = 'completion' | 'evaluation' | 'validation';
export type Recommendation = 'approve' | 'require_fix' | 'human_review';

export interface HarnessReport {
  id: string;
  sessionId: string;
  type: ReportType;
  relatedSessionId: string | null;
  featureListId: string | null;
  payload: CompletionPayload | EvaluationPayload | ValidationPayload;
  recommendation: Recommendation | null;
  createdAt: string;
}

// ── Payload Types (stored as JSON in harness_reports.payload) ──

/**
 * A single output entry in a Generator's CompletionPayload.
 * Historically a plain string (e.g. a file path or human-readable line).
 * Newer Generators (e.g. muleteam-orval) emit structured file→commit(s)
 * mappings so the report can carry traceability info. Both forms must be
 * accepted by the normalizer and rendered safely by the UI.
 */
export type OutputItem = string | OutputFileRef;

export interface OutputFileRef {
  file: string;
  /** Single commit SHA the file landed in (full or short). */
  commit?: string;
  /** When the file was touched by multiple commits, list them all. */
  commits?: string[];
}

export interface CompletionPayload {
  taskDescription: string;
  acceptanceCriteria: string[];
  status: 'completed' | 'failed';
  selfEvaluation: {
    eslint: 'pass' | 'fail' | 'skip';
    typecheck: 'pass' | 'fail' | 'skip';
    test: 'pass' | 'fail' | 'skip';
  };
  outputs: OutputItem[];
  /**
   * Free-form known-issues notes. Always strings after normalization; the
   * normalizer coerces non-string entries via JSON.stringify so the UI can
   * render them without crashing (React #31 regression guard).
   */
  knownIssues: string[];
  handoff?: HandoffReport;
}

export interface EvaluationPayload {
  generatorSessionId: string;
  overall: 'pass' | 'fail';
  phase1: {
    status: 'pass' | 'fail';
    details: {
      eslint: { status: 'pass' | 'fail'; errors: string[] };
      typecheck: { status: 'pass' | 'fail'; errors: string[] };
      test: { status: 'pass' | 'fail'; total: number; passed: number; failed: number };
    };
  };
  phase2: {
    status: 'pass' | 'fail';
    issues: EvaluatorIssue[];
  };
  phase3: {
    status: 'not_triggered' | 'completed';
    findings: EvaluatorIssue[];
  };
  summary: string;
  criteriaResults?: CriterionResult[];
}

export interface EvaluatorIssue {
  severity: 'high' | 'medium' | 'low';
  category: string;
  file: string;
  line: number;
  description: string;
  suggestion: string;
}

// --- Validation Contract types ---

export interface Criterion {
  id: string;
  description: string;
  type?: 'automated' | 'behavioral'; // FL-level only; item-level omits type
  // PGE F-I7: optional executable hooks. When present, fl_validate dispatches
  // per-type:
  //   - cmd: run as a sandboxed shell command in the FL worktree (5-min cap)
  //   - diffFilter: expand to a built-in diff-based check (e.g. 'scope_files'
  //     enforces git diff merge-base..HEAD ⊆ FL.scopeFiles)
  cmd?: string;
  diffFilter?: string;
}

export interface CriterionRunResult {
  criterionId: string;
  type: 'automated' | 'behavioral' | 'unknown';
  status: 'pass' | 'fail' | 'skip';
  evidence: string;
  durationMs: number;
}

export interface CriterionResult {
  criterionId: string;
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string;
  featureId?: string; // for item-level criteria
}

// --- Structured Handoff types ---

export interface CommandRecord {
  command: string;
  exitCode: number;
  summary: string;
}

export interface HandoffReport {
  completedWork: string[];
  undoneWork: string[];
  commandsRun: CommandRecord[];
  discoveredIssues: string[];
}

// --- Validation (browser E2E) types ---

export interface ValidationTestResult {
  criterionId: string;
  description: string;
  verdict: 'pass' | 'fail';
  evidence: string;
  screenshots: string[];
  steps: string[];
}

export interface ValidationPayload {
  evaluatorSessionId: string;
  testResults: ValidationTestResult[];
  summary: string;
  browserSession: string;
  appUrl: string;
}

// ── Harness Sessions ──

export type HarnessSessionStatus = 'active' | 'completed' | 'failed' | 'timed_out';

export interface HarnessSession {
  sessionId: string;
  role: HarnessRole;
  parentSessionId: string | null;
  featureListId: string | null;
  assignedItems: string[] | null;
  iteration: number;
  status: HarnessSessionStatus;
  deletedAt: string | null;
  createdAt: string;
}

// ── Harness Events ──

export type HarnessEventType =
  | 'feature_list_created'
  | 'planner_started'
  | 'generator_started'
  | 'completion_submitted'
  | 'partial_completion_submitted' // generator completed assigned subset
  | 'evaluator_started'
  | 'evaluation_submitted'
  | 'validator_started'
  | 'validation_submitted'
  | 'iteration_requested'
  | 'approved'
  | 'session_timeout'
  | 'dependency_added'
  | 'dependency_resolved'
  | 'auto_heal_triggered'
  | 'max_iterations_reached'
  | 'evaluator_handoff_stale' // completion_submitted but no evaluator_started within threshold
  | 'planner_orphaned' // planner session inactive when stale handoff detected
  | 'completion_after_delete'; // MI-009: completion report landed after owner FL was soft-deleted

export interface HarnessEvent {
  id: number;
  featureListId: string;
  eventType: HarnessEventType;
  sessionId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

// ── Role Injection ──

export type HarnessRole = 'planner' | 'generator' | 'evaluator' | 'validator';

// ── Cycle Summary ──

export interface CycleSummary {
  featureListId: string;
  cycleStartedAt: string | null;
  cycleEndedAt: string | null;
  cycleDurationMs: number | null;
  iterationCount: number;
  timeoutCount: number;
  rejectionCount: number;
  trueIterationCount: number;
  outcome: string | null;
  featureStats: FeatureStats;
  evaluatorIssues: { high: number; medium: number; low: number };
}

// ── Harness Metrics ──

export interface HarnessMetrics {
  id: string;
  sessionId: string;
  featureListId: string | null;
  role: HarnessRole;
  itemsAssigned: number;
  itemsCompleted: number;
  durationMs: number | null;
  timedOut: boolean;
  contextCompressed: boolean;
  messageCount: number;
  toolCallCount: number;
  createdAt: string;
}

// ── Cross-FL Analytics Aggregate ──
// see docs/superpowers/specs/2026-05-28-pge-v2-upgrade-design.md §3c
// Cycle-duration buckets: fast (<5min), normal (5–30min), slow (>30min).

export type HarnessAnalyticsGroupBy = 'session' | 'day' | 'week';

export interface HarnessMetricsAggregate {
  groupBy: HarnessAnalyticsGroupBy;
  scope: {
    flCount: number;
    itemCount: number;
    dateRange: [string | null, string | null];
  };
  completion: {
    rate: number;
  };
  iterations: {
    timeoutCount: number;
    rejectionCount: number;
    avgIterationsPerFL: number;
    firstPassApprovalRate: number;
  };
  duration: {
    avgCycleMs: number;
    p50CycleMs: number;
    generatorAvgMs: number;
    evaluatorAvgMs: number;
    byBucket: { fast: number; normal: number; slow: number };
  };
  issues: {
    bySeverity: { high: number; medium: number; low: number };
    byCategory: Record<string, number>;
    topReasons: Array<{ reason: string; count: number }>;
  };
}

// ── Feature List Summary (for list view) ──

export interface FeatureListSummary {
  id: string;
  sessionId: string;
  projectPath: string | null;
  name: string;
  description: string | null;
  brief: string | null;
  budgetClass: string | null;
  scopeFiles: string[] | null;
  createdAt: string;
  stats: FeatureStats;
  sessionCount: { generator: number; evaluator: number; validator: number };
  latestEvent: { eventType: HarnessEventType; createdAt: string } | null;
  hasApprovedEvaluation: boolean;
}

// ── Soft Delete ──

export interface SoftDeleteResult {
  deleted: number;
  errors: string[];
}

// ── Spec Drift ──

/**
 * F-U2 (Sprint 4): canonical SpecDriftItem shape used by:
 *  - Generator's `report_gen.payload.specDrift` (Python schema mirror)
 *  - F-I6+I7 spec-drift detector (`server/harness/spec-drift.ts`)
 *  - fl_validate report output
 *
 * Python side keeps its own dict shape; TS callers import from here.
 */
export interface SpecDriftItem {
  specRef: string;
  impl: string;
  suggestion?: string;
}

// ── Dependencies ──

export type DependencyEntityType = 'feature_list' | 'feature_item';
export type DependencyStatus = 'pending' | 'resolved';

export interface HarnessDependency {
  id: string;
  sourceType: DependencyEntityType;
  sourceId: string;
  dependsOnType: DependencyEntityType;
  dependsOnId: string;
  status: DependencyStatus;
  createdAt: string;
}
