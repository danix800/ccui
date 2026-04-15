// server/evaluator/report-parser.ts
import { createLogger } from '@server/utils/logger';

import type { EvaluationReport, EvaluatorIssue } from '@shared/types/evaluator';

const _log = createLogger(import.meta.url);

export interface ParsedReport {
  pass: boolean;
  highPriorityIssues: EvaluatorIssue[];
  mediumPriorityIssues: EvaluatorIssue[];
  lowPriorityIssues: EvaluatorIssue[];
  requiresPhase3: boolean;
  summaryForGenerator: string;
}

export function parseEvaluationReport(report: EvaluationReport): ParsedReport {
  const highPriorityIssues = report.phase2.issues.filter((i) => i.severity === 'high');
  const mediumPriorityIssues = report.phase2.issues.filter((i) => i.severity === 'medium');
  const lowPriorityIssues = report.phase2.issues.filter((i) => i.severity === 'low');

  const requiresPhase3 = highPriorityIssues.length >= 3 || mediumPriorityIssues.length >= 5;

  const summaryForGenerator = buildGeneratorFeedback(report);

  return {
    pass: report.overall === 'pass',
    highPriorityIssues,
    mediumPriorityIssues,
    lowPriorityIssues,
    requiresPhase3,
    summaryForGenerator,
  };
}

function buildGeneratorFeedback(report: EvaluationReport): string {
  if (report.overall === 'pass') {
    return '✅ 评审通过，可以合并。';
  }

  const issuesByCategory = groupBy(report.phase2.issues, 'category');

  let feedback = '❌ 评审未通过，需要修复：\n\n';

  for (const [category, issues] of Object.entries(issuesByCategory)) {
    feedback += `### ${translateCategory(category)} (${issues.length} 个问题)\n`;
    for (const issue of issues.slice(0, 3)) {
      // 只显示前 3 个
      feedback += `- [${issue.severity.toUpperCase()}] \`${issue.file}:${issue.line}\`: ${issue.description}\n`;
    }
    if (issues.length > 3) {
      feedback += `- ... 还有 ${issues.length - 3} 个问题\n`;
    }
    feedback += '\n';
  }

  feedback += `\n**建议**: ${report.recommendation === 'require_fix' ? '修复后重新提交评审' : '需要人工审批'}`;

  return feedback;
}

function translateCategory(category: string): string {
  const translations: Record<string, string> = {
    architecture: '架构问题',
    code_quality: '代码质量',
    error_handling: '错误处理',
    security: '安全性',
    performance: '性能',
  };
  return translations[category] || category;
}

function groupBy<T>(array: T[], key: keyof T): Record<string, T[]> {
  return array.reduce(
    (acc, item) => {
      const k = String(item[key]);
      if (!acc[k]) acc[k] = [];
      acc[k].push(item);
      return acc;
    },
    {} as Record<string, T[]>
  );
}
