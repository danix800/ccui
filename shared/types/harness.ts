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
  completedAt: string | null;
}

export interface FeatureList {
  id: string;
  sessionId: string;
  projectPath: string | null;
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

// ── Harness Artifacts ──

export type ArtifactType = 'completion' | 'evaluation';
export type Recommendation = 'approve' | 'require_fix' | 'human_review';

export interface HarnessArtifact {
  id: string;
  sessionId: string;
  type: ArtifactType;
  relatedSessionId: string | null;
  featureListId: string | null;
  payload: CompletionPayload | EvaluationPayload;
  recommendation: Recommendation | null;
  createdAt: string;
}

// ── Payload Types (stored as JSON in harness_artifacts.payload) ──

export interface CompletionPayload {
  taskDescription: string;
  acceptanceCriteria: string[];
  status: 'completed' | 'failed';
  selfEvaluation: {
    eslint: 'pass' | 'fail';
    typecheck: 'pass' | 'fail';
    test: 'pass' | 'fail';
  };
  artifacts: string[];
  knownIssues: string[];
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
}

export interface EvaluatorIssue {
  severity: 'high' | 'medium' | 'low';
  category: string;
  file: string;
  line: number;
  description: string;
  suggestion: string;
}

// ── Role Injection ──

export type HarnessRole = 'generator' | 'evaluator';
