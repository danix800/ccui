// server/evaluator/orchestrator.ts
import { promises as fs } from 'fs';
import path from 'path';

import { buildEvaluatorPrompt } from '@server/evaluator/prompts/evaluator-system';
import { createLogger } from '@server/utils/logger';

import type { CompletionJson, EvaluationReport } from '@shared/types/evaluator';

const log = createLogger(import.meta.url);

export interface EvaluatorResult {
  status: 'ready_to_merge' | 'require_fix' | 'human_review_needed';
  report: EvaluationReport;
  nextAction?: string;
}

/**
 * Parse evaluation report and make a decision
 * This is the core function that AI Master calls after the Evaluator session completes
 */
export async function parseEvaluatorReport(worktreePath: string): Promise<EvaluatorResult> {
  const reportPath = path.join(worktreePath, 'evaluation-report.json');
  const reportJson = await fs.readFile(reportPath, 'utf8');
  const report: EvaluationReport = JSON.parse(reportJson);

  log.info('evaluation completed', {
    overall: report.overall,
    recommendation: report.recommendation,
  });

  // 决策
  if (report.overall === 'pass') {
    return {
      status: 'ready_to_merge',
      report,
    };
  } else if (report.recommendation === 'require_fix') {
    return {
      status: 'require_fix',
      report,
      nextAction: 'send_to_generator',
    };
  } else {
    return {
      status: 'human_review_needed',
      report,
    };
  }
}

/**
 * Helper for AI Master to build the evaluator session creation parameters
 * AI Master should call create_session MCP tool with these parameters
 */
export function buildCreateEvaluatorSessionParams(
  worktreePath: string,
  completion: CompletionJson
): {
  project_path: string;
  initial_message: string;
  model: string;
  permission_mode: string;
} {
  return {
    project_path: worktreePath,
    initial_message: buildEvaluatorPrompt(completion),
    model: 'claude-opus-4-6', // 复杂评审任务 → Opus
    permission_mode: 'auto_safe', // 只读 + 测试
  };
}

/**
 * Full orchestration function - for reference only
 * AI Master should implement this logic using MCP tools directly:
 * 1. Read completion.json
 * 2. Call create_session with params from buildCreateEvaluatorSessionParams
 * 3. Poll get_session_by_request until completed
 * 4. Call parseEvaluatorReport
 * 5. Act on the result
 */
export async function evaluateGeneratorResult(
  _generatorSessionId: string,
  _completionPath: string
): Promise<EvaluatorResult> {
  throw new Error(
    'evaluateGeneratorResult should be implemented by AI Master using MCP tools. ' +
      'Use buildCreateEvaluatorSessionParams to get session params, then call create_session MCP tool, ' +
      'poll get_session_by_request, and finally call parseEvaluatorReport.'
  );
}
