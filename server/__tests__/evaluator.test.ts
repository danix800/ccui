// server/__tests__/evaluator.test.ts
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { writeGeneratorCompletion } from '@server/evaluator/generator-completion';
import { buildEvaluatorPrompt } from '@server/evaluator/prompts/evaluator-system';
import { parseEvaluationReport } from '@server/evaluator/report-parser';

import type { CompletionJson } from '@shared/types/evaluator';

describe('Evaluator', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'evaluator-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('writeGeneratorCompletion', () => {
    it('should write completion.json with correct structure', async () => {
      await writeGeneratorCompletion('test-session-id', {
        worktreePath: tempDir,
        taskDescription: 'Test task',
        acceptanceCriteria: ['Criterion 1', 'Criterion 2'],
        selfEvaluation: {
          eslint: 'pass' as const,
          typecheck: 'pass' as const,
          test: 'pass' as const,
        },
        knownIssues: ['Known issue 1'],
      });

      const completionPath = path.join(tempDir, 'completion.json');
      const content = await fs.readFile(completionPath, 'utf8');
      const completion = JSON.parse(content);

      expect(completion.generator_session_id).toBe('test-session-id');
      expect(completion.task_description).toBe('Test task');
      expect(completion.acceptance_criteria).toEqual(['Criterion 1', 'Criterion 2']);
      expect(completion.status).toBe('completed');
      expect(completion.known_issues).toEqual(['Known issue 1']);
      expect(completion.timestamp).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    });
  });

  describe('buildEvaluatorPrompt', () => {
    it('should generate prompt with task context', () => {
      const completion: CompletionJson = {
        generator_session_id: 'gen-1',
        worktree_path: '/test/path',
        task_description: 'Add authentication',
        acceptance_criteria: ['Implement login', 'Implement logout'],
        status: 'completed',
        self_evaluation: {
          eslint: 'pass',
          typecheck: 'pass',
          test: 'pass',
        },
        handoff_artifacts: [],
        known_issues: [],
        timestamp: new Date().toISOString(),
      };

      const prompt = buildEvaluatorPrompt(completion);

      expect(prompt).toContain('Add authentication');
      expect(prompt).toContain('Implement login');
      expect(prompt).toContain('/test/path');
      expect(prompt).toContain('Phase 1: 自动检查');
      expect(prompt).toContain('Phase 2: 代码审查');
      expect(prompt).toContain('Phase 3: 深度评审');
      expect(prompt).toContain('evaluation-report.json');
    });
  });

  describe('parseEvaluationReport', () => {
    it('should parse pass report correctly', () => {
      const report = {
        overall: 'pass' as const,
        phase1: { status: 'pass' as const, details: {} as never },
        phase2: { status: 'pass' as const, issues: [] },
        phase3: { status: 'not_triggered' as const, findings: [] },
        recommendation: 'approve' as const,
        summary: 'All good',
        evaluator_session_id: 'eval-1',
        generator_session_id: 'gen-1',
        worktree_path: '/test',
        timestamp: new Date().toISOString(),
      };

      const parsed = parseEvaluationReport(report as never);

      expect(parsed.pass).toBe(true);
      expect(parsed.highPriorityIssues).toHaveLength(0);
      expect(parsed.mediumPriorityIssues).toHaveLength(0);
      expect(parsed.lowPriorityIssues).toHaveLength(0);
      expect(parsed.requiresPhase3).toBe(false);
      expect(parsed.summaryForGenerator).toContain('✅');
    });

    it('should detect phase3 trigger condition with high severity issues', () => {
      const report = {
        overall: 'fail' as const,
        phase1: { status: 'pass' as const, details: {} as never },
        phase2: {
          status: 'fail' as const,
          issues: [
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/a.ts',
              line: 1,
              description: 'd1',
              suggestion: 's1',
            },
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/a.ts',
              line: 2,
              description: 'd2',
              suggestion: 's2',
            },
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/a.ts',
              line: 3,
              description: 'd3',
              suggestion: 's3',
            },
          ],
        },
        phase3: { status: 'not_triggered' as const, findings: [] },
        recommendation: 'require_fix' as const,
        summary: 'Issues found',
        evaluator_session_id: 'eval-1',
        generator_session_id: 'gen-1',
        worktree_path: '/test',
        timestamp: new Date().toISOString(),
      };

      const parsed = parseEvaluationReport(report as never);

      expect(parsed.pass).toBe(false);
      expect(parsed.highPriorityIssues).toHaveLength(3);
      expect(parsed.requiresPhase3).toBe(true);
    });

    it('should detect phase3 trigger condition with medium severity issues', () => {
      const report = {
        overall: 'fail' as const,
        phase1: { status: 'pass' as const, details: {} as never },
        phase2: {
          status: 'fail' as const,
          issues: Array.from({ length: 5 }, (_, i) => ({
            severity: 'medium' as const,
            category: 'code_quality' as const,
            file: `src/file${i}.ts`,
            line: i + 1,
            description: `Issue ${i + 1}`,
            suggestion: `Fix ${i + 1}`,
          })),
        },
        phase3: { status: 'not_triggered' as const, findings: [] },
        recommendation: 'require_fix' as const,
        summary: 'Issues found',
        evaluator_session_id: 'eval-1',
        generator_session_id: 'gen-1',
        worktree_path: '/test',
        timestamp: new Date().toISOString(),
      };

      const parsed = parseEvaluationReport(report as never);

      expect(parsed.pass).toBe(false);
      expect(parsed.mediumPriorityIssues).toHaveLength(5);
      expect(parsed.requiresPhase3).toBe(true);
    });

    it('should group issues by category in feedback', () => {
      const report = {
        overall: 'fail' as const,
        phase1: { status: 'pass' as const, details: {} as never },
        phase2: {
          status: 'fail' as const,
          issues: [
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/auth.ts',
              line: 10,
              description: 'SQL injection risk',
              suggestion: 'Use parameterized queries',
            },
            {
              severity: 'medium' as const,
              category: 'code_quality' as const,
              file: 'src/utils.ts',
              line: 5,
              description: 'Duplicate code',
              suggestion: 'Extract to shared function',
            },
          ],
        },
        phase3: { status: 'not_triggered' as const, findings: [] },
        recommendation: 'require_fix' as const,
        summary: 'Issues found',
        evaluator_session_id: 'eval-1',
        generator_session_id: 'gen-1',
        worktree_path: '/test',
        timestamp: new Date().toISOString(),
      };

      const parsed = parseEvaluationReport(report as never);

      expect(parsed.summaryForGenerator).toContain('安全性');
      expect(parsed.summaryForGenerator).toContain('代码质量');
      expect(parsed.summaryForGenerator).toContain('SQL injection risk');
    });
  });
});
