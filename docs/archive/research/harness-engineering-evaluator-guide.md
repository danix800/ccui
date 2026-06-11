---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/harness-engineering/evaluator-guide.md
---

# Evaluator Agent 使用指南

> **来源**: Harness Engineering - P0 独立 Evaluator Agent
> **优先级**: P0
> **状态**: Implemented

---

## 概述

Evaluator Agent 是 CCUI 的独立质量评审机制，通过分层评审（自动检查 → 代码审查 → 深度评审）确保 Generator 产出的代码质量。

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

```typescript
{
  overall: "pass" | "fail",
  phase1: {
    status: "pass" | "fail",
    details: {
      eslint: { status: "pass" | "fail"; errors: string[] },
      typecheck: { status: "pass" | "fail"; errors: string[] },
      test: { status: "pass" | "fail"; total: number; passed: number; failed: number },
      coverage: { status: "pass" | "fail"; current: string; baseline: string }
    }
  },
  phase2: {
    status: "pass" | "fail",
    issues: EvaluatorIssue[]
  },
  phase3: {
    status: "not_triggered" | "completed",
    findings: EvaluatorIssue[]
  },
  recommendation: "approve" | "require_fix" | "human_review",
  summary: string
}
```

## EvaluatorIssue 格式

```typescript
interface EvaluatorIssue {
  severity: 'high' | 'medium' | 'low';
  category: 'architecture' | 'code_quality' | 'error_handling' | 'security' | 'performance';
  file: string;
  line: number;
  description: string;
  suggestion: string;
  code_snippet?: string;
}
```

## 修复循环

```
fail → Generator 修复 → 重新创建 Evaluator → pass → merge
                              ↓
                         再次 fail → human_review
```

## 配置

`.ccui/evaluator/config.yaml` 可调整：

```yaml
trigger_mode: hybrid # 混合模式

files:
  must_trigger:
    - 'src/**/*.{ts,tsx,js,jsx}'
    - 'server/**/*.{ts,js}'
  skip:
    - '**/*.md'
    - '*.lock'
    - '.gitignore'
    - 'docs/**'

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

review_strictness: strict

phase3_threshold:
  high_severity_count: 3
  medium_severity_count: 5
```

## AI Master 集成

AI Master 使用以下函数进行编排：

```typescript
import {
  parseEvaluatorReport,
  buildCreateEvaluatorSessionParams,
} from '@server/evaluator/orchestrator';

// 1. 读取 completion.json
const completion = JSON.parse(await fs.readFile(completionPath, 'utf8'));

// 2. 创建 Evaluator Session
const params = buildCreateEvaluatorSessionParams(worktreePath, completion);
const createResult = await create_session(params);

// 3. 等待完成
const sessionResult = await waitForSessionCompletion(createResult.requestId);

// 4. 解析报告并决策
const result = await parseEvaluatorReport(worktreePath);

// 5. 根据决策行动
if (result.status === 'ready_to_merge') {
  // 自动合并
} else if (result.status === 'require_fix') {
  // 发送反馈给 Generator 修复
} else {
  // 请求人工审批
}
```

## API Endpoints

### POST /orchestration/parse-evaluator-report

解析评审报告并返回结构化反馈。

**Request:**

```json
{
  "report": {
    /* EvaluationReport */
  }
}
```

**Response:**

```json
{
  "success": true,
  "parsed": {
    "pass": true,
    "highPriorityIssues": [],
    "mediumPriorityIssues": [],
    "lowPriorityIssues": [],
    "requiresPhase3": false,
    "summaryForGenerator": "..."
  }
}
```

## 测试

运行测试：

```bash
npm test -- --grep Evaluator
```

---

## 参考资料

- [P0 Evaluator Agent 实现计划](./p0-evaluator-agent.md)
- [Harness Engineering 深度调研报告](./harness-engineering.md)
