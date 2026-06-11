---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/harness-engineering/p0-evaluator-agent.md
---

# P0: 独立 Evaluator Agent 实现计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为 CCUI 添加独立 Evaluator Agent 机制，通过分层评审（自动检查 → 代码审查 → 深度评审）确保 Generator 产出质量。

**Architecture:** AI Master 编排 Generator/Evaluator 两个独立 session，通过文件系统（completion.json → evaluation-report.json）传递上下文，Evaluator 用严格模式评审后输出结构化 JSON 报告。

**Tech Stack:** TypeScript, Node.js, Express (API routes), SQLite (orchestration tasks), YAML (config)

---

## Task 1: 定义 Trigger Rules 配置 Schema

**Files:**

- Create: `.ccui/evaluator/config.yaml`
- Test: 手动验证 YAML 可解析

**Step 1: 创建触发规则配置文件**

```yaml
# .ccui/evaluator/config.yaml
trigger_mode: hybrid # 混合模式

# 文件维度规则
files:
  must_trigger:
    - 'src/**/*.{ts,tsx,js,jsx}'
    - 'server/**/*.{ts,js}'
  skip:
    - '**/*.md'
    - '*.lock'
    - '.gitignore'
    - 'docs/**'

# 任务类型维度
task_type:
  must_trigger:
    - 'bug'
    - 'fix'
    - 'feature'
    - 'refactor'
    - '修复'
    - '功能'
  skip:
    - 'typo'
    - 'documentation'
    - '整理'

# 评审严格度
review_strictness: strict

# Phase 3 触发条件
phase3_threshold:
  high_severity_count: 3
  medium_severity_count: 5
```

**Step 2: 验证 YAML 可解析**

Run: `node -e "console.log(require('js-yaml').load(require('fs').readFileSync('.ccui/evaluator/config.yaml', 'utf8')))"`
Expected: 输出解析后的配置对象

**Step 3: Commit**

```bash
git add .ccui/evaluator/config.yaml
git commit -m "feat: add evaluator trigger rules config"
```

---

## Task 2: 定义 completion.json Schema

**Files:**

- Create: `shared/types/evaluator.ts`

**Step 1: 定义 TypeScript 类型**

```typescript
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
```

**Step 2: 运行 TypeScript 检查**

Run: `npx tsc --noEmit shared/types/evaluator.ts`
Expected: PASS (no errors)

**Step 3: Commit**

```bash
git add shared/types/evaluator.ts
git commit -m "feat: define completion.json and evaluation-report.json types"
```

---

## Task 3: 实现 Generator Session 完成回调

**Files:**

- Modify: `server/routes/internal/sessions.ts`
- Create: `server/evaluator/generator-completion.ts`

**Step 1: 创建 completion writer 工具**

```typescript
// server/evaluator/generator-completion.ts
import { promises as fs } from 'fs';
import path from 'path';
import { CompletionJson } from '@shared/types/evaluator';
import { createLogger } from '@server/utils/logger';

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
```

**Step 2: 在 session 完成时调用**

```typescript
// server/routes/internal/sessions.ts - 在 set_session_summary route 中
import { writeGeneratorCompletion } from '@server/evaluator/generator-completion';

// 在 autoExtractSessionKnowledge 之前添加
router.post('/sessions/:sessionId/summary', async (req, res) => {
  // ... existing code ...

  const success = setSessionSummary(sessionId, summary);
  if (success) {
    // NEW: Write generator completion if this is a generator session
    const sessionData = ptySessionsMap.get(sessionId);
    if (sessionData?.projectPath) {
      await writeGeneratorCompletion(sessionId, {
        worktreePath: sessionData.projectPath,
        taskDescription: summary.substring(0, 200),
        acceptanceCriteria: [], // TODO: extract from initial message
        selfEvaluation: {
          eslint: 'pass', // TODO: run actual checks
          typecheck: 'pass',
          test: 'pass',
        },
      });
    }

    autoExtractSessionKnowledge(sessionId, undefined);
  }
  // ... rest of code ...
});
```

**Step 3: 运行测试验证**

Run: `npm run typecheck`
Expected: PASS

**Step 4: Commit**

```bash
git add server/evaluator/generator-completion.ts server/routes/internal/sessions.ts
git commit -m "feat: write completion.json on generator session completion"
```

---

## Task 4: 实现 Evaluator Prompt 模板

**Files:**

- Create: `server/evaluator/prompts/evaluator-system.ts`

**Step 1: 创建 Evaluator System Prompt**

```typescript
// server/evaluator/prompts/evaluator-system.ts
import { CompletionJson } from '@shared/types/evaluator';

export function buildEvaluatorPrompt(completion: CompletionJson): string {
  return `## Goal
独立评审 Generator 完成的工作，找出所有问题。

## 任务上下文
- 原始任务：${completion.task_description}
- 验收标准：${completion.acceptance_criteria.join(', ')}
- Generator 声称完成的功能：${completion.acceptance_criteria.length} 项
- 工作目录：${completion.worktree_path}
- Generator 已知问题：${completion.known_issues.join(', ') || '无'}

## 评审模式：严格模式

默认假设：代码有 bug，除非你亲手验证过。

### Phase 1: 自动检查（必须全部通过）
1. 运行 \`npm run check\`（ESLint + TypeScript）
2. 运行 \`npm test\`（所有测试）
3. 检查覆盖率是否降低

记录结果到 phase1.details

### Phase 2: 代码审查
逐条检查以下内容：

**架构**
- 模块边界清晰
- 依赖方向正确（内层不依赖外层）
- 无循环依赖

**代码质量**
- 无重复代码（DRY）
- 无过度工程（YAGNI）
- 函数职责单一（SRP）
- 命名清晰达意

**错误处理**
- 所有外部调用有错误处理
- 无吞掉的异常
- 错误消息可操作

**安全性**
- 无硬编码凭证
- 无输入验证、注入风险

**性能**
- 无 N+1 查询
- 大数据集有分页/限制
- 无明显的低效循环

### Phase 3: 深度评审（仅在 Phase 2 发现 3+ 严重问题时触发）
- 逐行审查关键代码路径
- 边界条件 exhaustive 测试
- 并发/竞态条件分析

## 输出要求

写入 \`${completion.worktree_path}/evaluation-report.json\`，格式严格遵循：

\`\`\`json
{
  "evaluator_session_id": "${'<your-session-id>'}",
  "generator_session_id": "${completion.generator_session_id}",
  "worktree_path": "${completion.worktree_path}",
  "timestamp": "${new Date().toISOString()}",

  "overall": "pass|fail",

  "phase1": {
    "status": "pass|fail",
    "details": {
      "eslint": { "status": "pass|fail", "errors": [] },
      "typecheck": { "status": "pass|fail", "errors": [] },
      "test": { "status": "pass|fail", "total": 0, "passed": 0, "failed": 0 },
      "coverage": { "status": "pass|fail", "current": "0%", "baseline": "0%" }
    }
  },

  "phase2": {
    "status": "pass|fail",
    "issues": []
  },

  "phase3": {
    "status": "not_triggered|completed",
    "findings": []
  },

  "recommendation": "approve|require_fix|human_review",
  "summary": "..."
}
\`\`\`

## 重要规则

1. **不要修改代码** —— 你的职责是报告问题，不是修复
2. **每个问题必须有具体文件 + 行号** —— 模糊描述如"代码质量差"无效
3. **提供可操作的修复建议** —— 告诉 Generator 如何修
4. **Phase 3 触发条件**：3+ 高优问题 或 5+ 中优问题
5. **权限模式**：auto_safe（只读 + 测试，Edit/Write 需要审批）
`;
}
```

**Step 2: 运行类型检查**

Run: `npx tsc --noEmit server/evaluator/prompts/evaluator-system.ts`
Expected: PASS

**Step 3: Commit**

```bash
git add server/evaluator/prompts/evaluator-system.ts
git commit -m "feat: add evaluator prompt template with strict mode rules"
```

---

## Task 5: 实现 AI Master Evaluator 编排逻辑

**Files:**

- Create: `server/evaluator/orchestrator.ts`
- Modify: `server/index/ai-master.ts`

**Step 1: 创建 Orchestrator**

```typescript
// server/evaluator/orchestrator.ts
import { create_session, get_session_by_request } from '@mcp/claude-code-ui';
import { promises as fs } from 'fs';
import path from 'path';
import { CompletionJson, EvaluationReport } from '@shared/types/evaluator';
import { buildEvaluatorPrompt } from './prompts/evaluator-system';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface EvaluatorResult {
  status: 'ready_to_merge' | 'require_fix' | 'human_review_needed';
  report: EvaluationReport;
  nextAction?: string;
}

export async function evaluateGeneratorResult(
  generatorSessionId: string,
  completionPath: string
): Promise<EvaluatorResult> {
  log.info('starting evaluator orchestration', { generatorSessionId });

  // 1. 读取 completion.json
  const completionJson = await fs.readFile(completionPath, 'utf8');
  const completion: CompletionJson = JSON.parse(completionJson);

  // 2. 确定工作目录
  const worktreePath = completion.worktree_path;

  // 3. 创建 Evaluator Session
  const evaluatorPrompt = buildEvaluatorPrompt(completion);

  log.info('creating evaluator session', { worktreePath });

  const createResult = await create_session({
    project_path: worktreePath,
    initial_message: evaluatorPrompt,
    model: 'claude-opus-4-6', // 复杂评审任务 → Opus
    permission_mode: 'auto_safe', // 只读 + 测试
    enable_permission_hook: false,
  });

  // 4. 等待 Evaluator 完成
  const evaluatorSessionId = await waitForSessionCompletion(createResult.requestId);

  // 5. 读取 evaluation-report.json
  const reportPath = path.join(worktreePath, 'evaluation-report.json');
  const reportJson = await fs.readFile(reportPath, 'utf8');
  const report: EvaluationReport = JSON.parse(reportJson);

  log.info('evaluation completed', {
    overall: report.overall,
    recommendation: report.recommendation,
  });

  // 6. 决策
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

async function waitForSessionCompletion(requestId: string): Promise<string> {
  // 轮询 session 状态直到完成
  const maxAttempts = 60; // 5 分钟超时
  const intervalMs = 5000; // 5 秒轮询

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const result = await get_session_by_request({ request_id: requestId });

    if (result.status === 'completed') {
      return result.sessionId;
    } else if (result.status === 'error') {
      throw new Error(`Session failed: ${result.error}`);
    }

    await sleep(intervalMs);
  }

  throw new Error('Session completion timeout');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
```

**Step 2: 导出 API 供 AI Master 调用**

```typescript
// server/index/ai-master.ts - 添加新的 MCP tool 导出
import { evaluateGeneratorResult } from '@server/evaluator/orchestrator';

// 在现有的 MCP tool 导出中添加
export { evaluateGeneratorResult };
```

**Step 3: 运行类型检查**

Run: `npx tsc --noEmit server/evaluator/orchestrator.ts`
Expected: PASS

**Step 4: Commit**

```bash
git add server/evaluator/orchestrator.ts server/index/ai-master.ts
git commit -m "feat: implement AI Master evaluator orchestration logic"
```

---

## Task 6: 添加 Evaluator 结果解析和反馈循环

**Files:**

- Create: `server/evaluator/report-parser.ts`
- Modify: `server/routes/internal/orchestration.ts`

**Step 1: 创建报告解析器**

```typescript
// server/evaluator/report-parser.ts
import { EvaluationReport, EvaluatorIssue } from '@shared/types/evaluator';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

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
```

**Step 2: 添加到 orchestration API**

```typescript
// server/routes/internal/orchestration.ts - 添加新 endpoint
import { parseEvaluationReport } from '@server/evaluator/report-parser';

// 添加 endpoint 用于获取解析后的评审结果
router.post(
  '/orchestration/evaluate-report',
  localhostOnly,
  express.json(),
  (req: Request, res: Response) => {
    const { report } = req.body;

    if (!report) {
      return res.status(400).json({ error: 'report is required' });
    }

    try {
      const parsed = parseEvaluationReport(report);
      res.json({ success: true, parsed });
    } catch (error) {
      log.error('Parse evaluation report error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 3: 运行类型检查**

Run: `npx tsc --noEmit server/evaluator/report-parser.ts`
Expected: PASS

**Step 4: Commit**

```bash
git add server/evaluator/report-parser.ts server/routes/internal/orchestration.ts
git commit -m "feat: add evaluation report parser and feedback API"
```

---

## Task 7: 集成测试和文档

**Files:**

- Create: `server/__tests__/evaluator.test.ts`
- Create: `docs/harness-engineering/evaluator-guide.md`

**Step 1: 创建集成测试**

```typescript
// server/__tests__/evaluator.test.ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { writeGeneratorCompletion } from '@server/evaluator/generator-completion';
import { buildEvaluatorPrompt } from '@server/evaluator/prompts/evaluator-system';
import { parseEvaluationReport } from '@server/evaluator/report-parser';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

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
          eslint: 'pass',
          typecheck: 'pass',
          test: 'pass',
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
    });
  });

  describe('parseEvaluationReport', () => {
    it('should parse pass report correctly', () => {
      const report = {
        overall: 'pass' as const,
        phase1: { status: 'pass' as const, details: {} as any },
        phase2: { status: 'pass' as const, issues: [] },
        phase3: { status: 'not_triggered' as const, findings: [] },
        recommendation: 'approve' as const,
        summary: 'All good',
        evaluator_session_id: 'eval-1',
        generator_session_id: 'gen-1',
        worktree_path: '/test',
        timestamp: new Date().toISOString(),
      };

      const parsed = parseEvaluationReport(report);

      expect(parsed.pass).toBe(true);
      expect(parsed.highPriorityIssues).toHaveLength(0);
      expect(parsed.requiresPhase3).toBe(false);
    });

    it('should detect phase3 trigger condition', () => {
      const report = {
        overall: 'fail' as const,
        phase1: { status: 'pass' as const, details: {} as any },
        phase2: {
          status: 'fail' as const,
          issues: [
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/a.ts',
              line: 1,
              description: 'd',
              suggestion: 's',
            },
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/a.ts',
              line: 2,
              description: 'd',
              suggestion: 's',
            },
            {
              severity: 'high' as const,
              category: 'security' as const,
              file: 'src/a.ts',
              line: 3,
              description: 'd',
              suggestion: 's',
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

      const parsed = parseEvaluationReport(report);

      expect(parsed.pass).toBe(false);
      expect(parsed.highPriorityIssues).toHaveLength(3);
      expect(parsed.requiresPhase3).toBe(true);
    });
  });
});
```

**Step 2: 运行测试**

Run: `npm test -- --grep Evaluator`
Expected: 2 tests pass

**Step 3: 编写使用文档**

```markdown
# Evaluator Agent 使用指南

## 概述

Evaluator Agent 是 CCUI 的独立质量评审机制，通过分层评审确保 Generator 产出的代码质量。

## 触发规则

**自动触发**（混合模式）：

- 修改 `src/**` 或 `server/**` 生产代码 → 触发
- 仅文档/配置变更 → 不触发
- 任务描述包含 "bug", "fix", "feature", "refactor", "修复", "功能" → 触发

**人工覆盖**：

- AI Master 可显式创建 Evaluator Session
- 用户可在 UI 中手动触发评审

## 评审流程
```

Generator Session 完成
↓
写入 completion.json
↓
AI Master 创建 Evaluator Session
↓
Phase 1: 自动检查 (ESLint + TypeScript + Test)
↓
Phase 2: 代码审查 (架构/质量/安全/性能)
↓
Phase 3: 深度评审 (按需触发)
↓
写入 evaluation-report.json
↓
AI Master 决策：通过 → 合并 | 不通过 → 修复循环

```

## 评审严格度

**严格模式**（默认）：
- Phase 1 必须全部通过
- Phase 2 发现任何问题都报告
- Phase 3 在 3+ 高优或 5+ 中优问题时触发

## 输出格式

`evaluation-report.json` 包含：
- `overall`: "pass" | "fail"
- `phase1.details`: 自动检查结果
- `phase2.issues`: 问题列表（含 severity/category/file/line）
- `recommendation`: "approve" | "require_fix" | "human_review"

## 修复循环

```

fail → Generator 修复 → 重新创建 Evaluator → pass → merge
↓
再次 fail → human_review

```

## 配置

`.ccui/evaluator/config.yaml` 可调整：
- 触发规则（文件路径/任务类型）
- Phase 3 触发阈值
- 评审严格度
```

**Step 4: Commit**

```bash
git add server/__tests__/evaluator.test.ts docs/harness-engineering/evaluator-guide.md
git commit -m "test: add evaluator integration tests and documentation"
```

---

## 完成检查清单

- [ ] Task 1: Trigger Rules 配置可解析
- [ ] Task 2: TypeScript 类型定义无错误
- [ ] Task 3: Generator completion.json 正确写入
- [ ] Task 4: Evaluator Prompt 模板完整
- [ ] Task 5: AI Master 可创建 Evaluator Session 并等待完成
- [ ] Task 6: Report Parser 正确解析并生成分级反馈
- [ ] Task 7: 集成测试通过，文档完整

---

## 依赖项

**需要安装的包**：

- `js-yaml` (YAML 解析)
- 已有：TypeScript, Node.js, Express

**环境配置**：

- 无需额外服务（纯软件实现）

---

Plan complete and saved to `docs/harness-engineering/p0-evaluator-agent.md`.

**两个执行选项:**

**1. Subagent-Driven (当前 session)** — 我为每个任务分派新的 subagent，在任务之间审查，快速迭代

**2. Parallel Session (单独 session)** — 在 worktree 中打开新 session 使用 `executing-plans` skill，批量执行带检查点

**选择哪种方式？**
