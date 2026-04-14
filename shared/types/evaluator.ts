// shared/types/evaluator.ts

export interface CompletionJson {
  generator_session_id: string;
  worktree_path: string;
  task_description: string;
  acceptance_criteria: string[];
  status: 'completed' | 'failed';
  self_evaluation: {
    eslint: 'pass' | 'fail';
    typecheck: 'pass' | 'fail';
    test: 'pass' | 'fail';
    coverage?: string;
  };
  handoff_artifacts: string[];
  known_issues: string[];
  timestamp: string; // ISO 8601
}

export interface EvaluationReport {
  evaluator_session_id: string;
  generator_session_id: string;
  worktree_path: string;
  timestamp: string;

  overall: 'pass' | 'fail';

  phase1: {
    status: 'pass' | 'fail';
    details: {
      eslint: { status: 'pass' | 'fail'; errors: string[] };
      typecheck: { status: 'pass' | 'fail'; errors: string[] };
      test: { status: 'pass' | 'fail'; total: number; passed: number; failed: number };
      coverage: { status: 'pass' | 'fail'; current: string; baseline: string };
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

  recommendation: 'approve' | 'require_fix' | 'human_review';
  summary: string;
}

export interface EvaluatorIssue {
  severity: 'high' | 'medium' | 'low';
  category: 'architecture' | 'code_quality' | 'error_handling' | 'security' | 'performance';
  file: string;
  line: number;
  description: string;
  suggestion: string;
  code_snippet?: string;
}
