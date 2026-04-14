// server/evaluator/generator-completion.ts
import { promises as fs } from 'fs';
import path from 'path';

import { createLogger } from '@server/utils/logger';

import type { CompletionJson } from '@shared/types/evaluator';

const log = createLogger(import.meta.url);

export interface GeneratorCompletionOptions {
  worktreePath: string;
  taskDescription: string;
  acceptanceCriteria: string[];
  selfEvaluation: CompletionJson['self_evaluation'];
  handoffArtifacts?: string[];
  knownIssues?: string[];
}

export async function writeGeneratorCompletion(
  sessionId: string,
  options: GeneratorCompletionOptions
): Promise<void> {
  const completion: CompletionJson = {
    generator_session_id: sessionId,
    worktree_path: options.worktreePath,
    task_description: options.taskDescription,
    acceptance_criteria: options.acceptanceCriteria,
    status: 'completed',
    self_evaluation: options.selfEvaluation,
    handoff_artifacts: options.handoffArtifacts || [],
    known_issues: options.knownIssues || [],
    timestamp: new Date().toISOString(),
  };

  const completionPath = path.join(options.worktreePath, 'completion.json');

  await fs.writeFile(completionPath, JSON.stringify(completion, null, 2), 'utf8');

  log.info('generator completion written', {
    sessionId,
    worktreePath: options.worktreePath,
    status: completion.status,
  });
}
