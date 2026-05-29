# PGE v2 Phase 3: Intelligence + Harness UX (Part 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add cross-FL analytics, convention injection for Generators, evaluator calibration rules, compression-aware review, and upgrade the Harness UI to display structured issues with severity grouping, timeout/rejection breakdown in cycle summaries, and per-session metrics.

**Architecture:** Phase 3 adds the `pge_analytics` MCP tool backed by new aggregate queries in `harness-db.ts`. Role templates (`generator.md`, `evaluator.md`) get pre-submit quality gates and calibration rules. `create_generator` injects `<codebase-conventions>` from FL brief; `create_evaluator` injects `<compression-warning>` when metrics indicate context compression. Frontend upgrades `EvaluationReportSection` to group issues by severity, `PGECycleSummaryCard` to show timeout/rejection breakdown, and adds a Metrics tab.

**Tech Stack:** TypeScript (server + frontend), Python (MCP tools), SQLite, React 18, TailwindCSS

**Spec Sections Covered:** 3c, 4a, 4b, 4c, 4d, 5c, 5d, 5e

---

## File Structure

| File                                    | Responsibility                                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `shared/types/harness.ts`               | Add `HarnessMetricsAggregate` type                                                                                     |
| `server/harness/database/harness-db.ts` | Add `getMetricsByFeatureList()` and `getAnalytics()` aggregate queries                                                 |
| `server/harness/routes/harness.ts`      | Add `GET /harness/metrics/by-feature-list/:id` and `GET /harness/analytics` routes                                     |
| `mcp-server/harness_tools.py`           | Add `pge_analytics` tool, convention injection in `create_generator`, compression warning in `create_evaluator`        |
| `server/harness/roles/generator.md`     | Add pre-submit quality check instruction                                                                               |
| `server/harness/roles/evaluator.md`     | Add calibration rules section                                                                                          |
| `src/components/FloatingHarness.tsx`    | Upgrade `EvaluationReportSection` (severity grouping), `PGECycleSummaryCard` (timeout/rejection), add `MetricsSection` |
| `src/hooks/useHarnessData.ts`           | Add metrics fetch for FL-level metrics                                                                                 |
| `src/utils/api.ts`                      | Add `metricsByFeatureList()` API method                                                                                |

---

### Task 1: Database — Aggregate metrics queries

**Files:**

- Modify: `server/harness/database/harness-db.ts:1889` (after `getMetricsBySession`)

- [ ] **Step 1: Add getMetricsByFeatureList method**

In `server/harness/database/harness-db.ts`, add after `getMetricsBySession` (after line 1889):

```typescript
  getMetricsByFeatureList(featureListId: string): HarnessMetrics[] {
    const rows = db
      .prepare(
        'SELECT * FROM harness_metrics WHERE feature_list_id = ? ORDER BY created_at'
      )
      .all(featureListId) as Array<{
      id: string;
      session_id: string;
      feature_list_id: string | null;
      role: string;
      items_assigned: number;
      items_completed: number;
      duration_ms: number | null;
      timed_out: number;
      context_compressed: number;
      message_count: number;
      tool_call_count: number;
      created_at: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      featureListId: row.feature_list_id,
      role: row.role as HarnessRole,
      itemsAssigned: row.items_assigned,
      itemsCompleted: row.items_completed,
      durationMs: row.duration_ms,
      timedOut: row.timed_out === 1,
      contextCompressed: row.context_compressed === 1,
      messageCount: row.message_count,
      toolCallCount: row.tool_call_count,
      createdAt: row.created_at,
    }));
  },
```

Also add the `HarnessMetrics` import at the top of the file if not already imported from shared types (it likely uses a local definition — check and ensure consistency).

- [ ] **Step 2: Add getAnalytics aggregate query method**

Add after `getMetricsByFeatureList`:

```typescript
  getAnalytics(options?: {
    projectPath?: string;
    dateFrom?: string;
    dateTo?: string;
  }): {
    scope: { flCount: number; itemCount: number; dateRange: [string | null, string | null] };
    completion: { rate: number };
    iterations: {
      timeoutCount: number;
      rejectionCount: number;
      avgIterationsPerFL: number;
      firstPassApprovalRate: number;
    };
    duration: {
      avgCycleMs: number;
      p50CycleMs: number;
    };
    issues: {
      bySeverity: { high: number; medium: number; low: number };
      byCategory: Record<string, number>;
    };
  } {
    // Build WHERE clauses
    const conditions: string[] = ['fl.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (options?.projectPath) {
      conditions.push('fl.project_path = ?');
      params.push(options.projectPath);
    }
    if (options?.dateFrom) {
      conditions.push('fl.created_at >= ?');
      params.push(options.dateFrom);
    }
    if (options?.dateTo) {
      conditions.push('fl.created_at <= ?');
      params.push(options.dateTo);
    }
    const where = conditions.join(' AND ');

    // Scope
    const scopeRow = db
      .prepare(
        `SELECT COUNT(*) as fl_count, MIN(fl.created_at) as min_date, MAX(fl.created_at) as max_date
         FROM feature_lists fl WHERE ${where}`
      )
      .get(...params) as { fl_count: number; min_date: string | null; max_date: string | null };
    const itemCountRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM feature_items fi
         JOIN feature_lists fl ON fi.feature_list_id = fl.id
         WHERE ${where} AND fi.deleted_at IS NULL`
      )
      .get(...params) as { cnt: number };

    // Completion rate
    const completionRow = db
      .prepare(
        `SELECT
           COUNT(CASE WHEN fi.status = 'completed' THEN 1 END) as completed,
           COUNT(*) as total
         FROM feature_items fi
         JOIN feature_lists fl ON fi.feature_list_id = fl.id
         WHERE ${where} AND fi.deleted_at IS NULL`
      )
      .get(...params) as { completed: number; total: number };
    const completionRate = completionRow.total > 0 ? completionRow.completed / completionRow.total : 0;

    // Iteration stats from events
    const iterationRows = db
      .prepare(
        `SELECT
           he.feature_list_id,
           SUM(CASE WHEN he.event_type = 'evaluation_submitted' THEN 1 ELSE 0 END) as eval_count,
           SUM(CASE WHEN he.event_type = 'session_timeout' THEN 1 ELSE 0 END) as timeout_count,
           SUM(CASE WHEN he.event_type = 'iteration_requested' THEN 1 ELSE 0 END) as rejection_count
         FROM harness_events he
         JOIN feature_lists fl ON he.feature_list_id = fl.id
         WHERE ${where} AND he.deleted_at IS NULL
         GROUP BY he.feature_list_id`
      )
      .all(...params) as Array<{
      feature_list_id: string;
      eval_count: number;
      timeout_count: number;
      rejection_count: number;
    }>;
    const totalTimeouts = iterationRows.reduce((s, r) => s + r.timeout_count, 0);
    const totalRejections = iterationRows.reduce((s, r) => s + r.rejection_count, 0);
    const totalEvals = iterationRows.reduce((s, r) => s + r.eval_count, 0);
    const avgIterations = iterationRows.length > 0 ? totalEvals / iterationRows.length : 0;

    // First-pass approval rate: FLs where the first evaluation was 'approve'
    const firstPassRows = db
      .prepare(
        `SELECT hr.feature_list_id, hr.recommendation
         FROM harness_reports hr
         JOIN feature_lists fl ON hr.feature_list_id = fl.id
         WHERE ${where} AND hr.type = 'evaluation' AND hr.deleted_at IS NULL
         ORDER BY hr.created_at`
      )
      .all(...params) as Array<{ feature_list_id: string; recommendation: string }>;
    const firstByFL = new Map<string, string>();
    for (const row of firstPassRows) {
      if (!firstByFL.has(row.feature_list_id)) {
        firstByFL.set(row.feature_list_id, row.recommendation);
      }
    }
    const approvedFirst = [...firstByFL.values()].filter((r) => r === 'approve').length;
    const firstPassRate = firstByFL.size > 0 ? approvedFirst / firstByFL.size : 0;

    // Duration stats
    const durationRows = db
      .prepare(
        `SELECT hm.duration_ms
         FROM harness_metrics hm
         JOIN feature_lists fl ON hm.feature_list_id = fl.id
         WHERE ${where} AND hm.duration_ms IS NOT NULL`
      )
      .all(...params) as Array<{ duration_ms: number }>;
    const durations = durationRows.map((r) => r.duration_ms).sort((a, b) => a - b);
    const avgCycleMs = durations.length > 0 ? durations.reduce((s, d) => s + d, 0) / durations.length : 0;
    const p50CycleMs = durations.length > 0 ? durations[Math.floor(durations.length / 2)] : 0;

    // Issue stats from evaluation reports
    const issuesBySeverity = { high: 0, medium: 0, low: 0 };
    const issuesByCategory: Record<string, number> = {};
    const evalReports = db
      .prepare(
        `SELECT hr.payload
         FROM harness_reports hr
         JOIN feature_lists fl ON hr.feature_list_id = fl.id
         WHERE ${where} AND hr.type = 'evaluation' AND hr.deleted_at IS NULL`
      )
      .all(...params) as Array<{ payload: string }>;
    for (const report of evalReports) {
      try {
        const payload = JSON.parse(report.payload);
        const allIssues: Array<{ severity?: string; category?: string }> = [
          ...((payload.phase2?.issues as Array<{ severity?: string; category?: string }>) ?? []),
          ...((payload.phase3?.findings as Array<{ severity?: string; category?: string }>) ?? []),
        ];
        for (const issue of allIssues) {
          if (issue.severity === 'high') issuesBySeverity.high++;
          else if (issue.severity === 'medium') issuesBySeverity.medium++;
          else if (issue.severity === 'low') issuesBySeverity.low++;
          if (issue.category) {
            issuesByCategory[issue.category] = (issuesByCategory[issue.category] ?? 0) + 1;
          }
        }
      } catch {
        // skip malformed payloads
      }
    }

    return {
      scope: {
        flCount: scopeRow.fl_count,
        itemCount: itemCountRow.cnt,
        dateRange: [scopeRow.min_date, scopeRow.max_date],
      },
      completion: { rate: completionRate },
      iterations: {
        timeoutCount: totalTimeouts,
        rejectionCount: totalRejections,
        avgIterationsPerFL: avgIterations,
        firstPassApprovalRate: firstPassRate,
      },
      duration: { avgCycleMs, p50CycleMs },
      issues: { bySeverity: issuesBySeverity, byCategory: issuesByCategory },
    };
  },
```

- [ ] **Step 3: Verify typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add server/harness/database/harness-db.ts
git commit -m "feat(harness): add getMetricsByFeatureList and getAnalytics aggregate queries"
```

---

### Task 2: Routes — Analytics and FL metrics endpoints

**Files:**

- Modify: `server/harness/routes/harness.ts:815` (after existing metrics routes)

- [ ] **Step 1: Add GET /harness/metrics/by-feature-list/:id route**

In `server/harness/routes/harness.ts`, after the existing `GET /harness/metrics/:sessionId` route (after line 815), add:

```typescript
// GET /harness/metrics/by-feature-list/:id — Get all metrics for a feature list
router.get('/harness/metrics/by-feature-list/:id', localhostOnly, (req: Request, res: Response) => {
  try {
    const metrics = harnessDb.getMetricsByFeatureList(req.params.id);
    return res.json({ success: true, data: metrics });
  } catch (error) {
    log.error('get metrics by feature list error', { err: error });
    return res.status(500).json({ error: (error as Error).message });
  }
});

// GET /harness/analytics — Cross-FL aggregate analytics
router.get('/harness/analytics', localhostOnly, (req: Request, res: Response) => {
  try {
    const { project_path, date_from, date_to } = req.query;
    const analytics = harnessDb.getAnalytics({
      projectPath: project_path as string | undefined,
      dateFrom: date_from as string | undefined,
      dateTo: date_to as string | undefined,
    });
    return res.json({ success: true, data: analytics });
  } catch (error) {
    log.error('get analytics error', { err: error });
    return res.status(500).json({ error: (error as Error).message });
  }
});
```

- [ ] **Step 2: Add frontend API method**

In `src/utils/api.ts`, inside the `harness` object, add:

```typescript
    metricsByFeatureList: (featureListId: string): Promise<Response> =>
      authenticatedFetch(`/api/internal/harness/metrics/by-feature-list/${featureListId}`),
```

- [ ] **Step 3: Verify typecheck**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add server/harness/routes/harness.ts src/utils/api.ts
git commit -m "feat(harness): add analytics and FL metrics routes + frontend API method"
```

---

### Task 3: MCP Tool — pge_analytics

**Files:**

- Modify: `mcp-server/harness_tools.py:2106` (before the return dict)

- [ ] **Step 1: Add pge_analytics function**

In `mcp-server/harness_tools.py`, add before line 2108 (the `return {` line):

```python
    async def get_pge_analytics(
        project_path: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
    ) -> str:
        """
        Cross-FL analytics: aggregated completion rates, iteration patterns, duration stats, and issue distribution.

        Returns structured analytics across all feature lists, optionally filtered by project and date range.

        Args:
            project_path: Filter to FLs for this project (optional)
            date_from: ISO date string, e.g. '2026-01-01' (optional)
            date_to: ISO date string, e.g. '2026-12-31' (optional)
        """
        try:
            params = {}
            if project_path:
                params["project_path"] = project_path
            if date_from:
                params["date_from"] = date_from
            if date_to:
                params["date_to"] = date_to

            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/analytics",
                    params=params,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})

                scope = data.get("scope", {})
                comp = data.get("completion", {})
                iters = data.get("iterations", {})
                dur = data.get("duration", {})
                issues = data.get("issues", {})

                # Format duration
                avg_ms = dur.get("avgCycleMs", 0)
                p50_ms = dur.get("p50CycleMs", 0)

                def fmt_dur(ms):
                    total_s = int(ms / 1000)
                    h, rem = divmod(total_s, 3600)
                    m, s = divmod(rem, 60)
                    if h > 0:
                        return f"{h}h {m}m"
                    elif m > 0:
                        return f"{m}m {s}s"
                    return f"{s}s"

                sev = issues.get("bySeverity", {})
                cat = issues.get("byCategory", {})
                top_cats = sorted(cat.items(), key=lambda x: x[1], reverse=True)[:5]
                cat_str = ", ".join(f"{k}: {v}" for k, v in top_cats) if top_cats else "none"

                date_range = scope.get("dateRange", [None, None])
                range_str = f"{date_range[0] or '?'} → {date_range[1] or '?'}"

                return (
                    f"PGE Analytics\n"
                    f"{'=' * 40}\n"
                    f"Scope: {scope.get('flCount', 0)} feature lists, {scope.get('itemCount', 0)} items ({range_str})\n"
                    f"\nCompletion: {comp.get('rate', 0):.1%}\n"
                    f"\nIterations:\n"
                    f"  Avg per FL: {iters.get('avgIterationsPerFL', 0):.1f}\n"
                    f"  First-pass approval: {iters.get('firstPassApprovalRate', 0):.1%}\n"
                    f"  Timeouts: {iters.get('timeoutCount', 0)}\n"
                    f"  Rejections: {iters.get('rejectionCount', 0)}\n"
                    f"\nDuration:\n"
                    f"  Avg cycle: {fmt_dur(avg_ms)}\n"
                    f"  P50 cycle: {fmt_dur(p50_ms)}\n"
                    f"\nIssues:\n"
                    f"  By severity: {sev.get('high', 0)} high, {sev.get('medium', 0)} medium, {sev.get('low', 0)} low\n"
                    f"  Top categories: {cat_str}"
                )
        except Exception as e:
            return f"Error: {str(e)}"
```

- [ ] **Step 2: Register pge_analytics in the return dict**

In the `return {` dict (line 2108), add:

```python
        "pge_analytics": get_pge_analytics,
```

- [ ] **Step 3: Verify Python syntax**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('OK')"`
Expected: OK

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): add pge_analytics MCP tool for cross-FL aggregation"
```

---

### Task 4: Convention Injection in create_generator

**Files:**

- Modify: `mcp-server/harness_tools.py:1607-1614` (initial_message assembly in `create_generator`)

- [ ] **Step 1: Add convention extraction logic**

In `create_generator`, after `fix_context_tag` assembly (after line 1605) and before `initial_message` construction (line 1607), add:

```python
        # Convention injection: extract ## Conventions from FL brief
        conventions_tag = ""
        if fl_data:
            fl_brief_text = fl_data.get("brief", "") or ""
            import re
            conv_match = re.search(
                r'##\s*(?:Conventions|代码惯例)\s*\n(.*?)(?=\n##|\Z)',
                fl_brief_text,
                re.DOTALL,
            )
            if conv_match:
                conventions_content = conv_match.group(1).strip()
                if conventions_content:
                    conventions_tag = f"\n<codebase-conventions>\n{conventions_content}\n</codebase-conventions>\n"
```

Note: `fl_data` is already fetched earlier in `create_generator` (around line 1470) via `_get_feature_list_data`. Verify this variable is in scope.

- [ ] **Step 2: Inject conventions_tag into initial_message**

Modify the `initial_message` assembly (lines 1607-1614) to include `conventions_tag`:

```python
        initial_message = (
            f"<role>generator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"{brief_text}"
            f"{assigned_items_tag}"
            f"{conventions_tag}"
            f"{fix_context_tag}\n"
            f"{task}"
        )
```

- [ ] **Step 3: Verify Python syntax**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('OK')"`
Expected: OK

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): inject codebase conventions from FL brief into Generator initial_message"
```

---

### Task 5: Compression-Aware Evaluator Review

**Files:**

- Modify: `mcp-server/harness_tools.py:1757-1762` (initial_message assembly in `create_evaluator`)

- [ ] **Step 1: Add compression check and warning injection**

In `create_evaluator`, after `criteria_tag` assembly (after line 1755) and before `initial_message` construction (line 1757), add:

```python
        # Compression-aware review: check if Generator experienced context compression
        compression_tag = ""
        try:
            async with httpx.AsyncClient() as client:
                metrics_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/metrics/{generator_session_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if metrics_resp.status_code == 200:
                    metrics_data = metrics_resp.json().get("data", {})
                    if metrics_data.get("contextCompressed"):
                        compression_tag = (
                            "\n<compression-warning>\n"
                            "The Generator session experienced context compression during execution.\n"
                            "Pay extra attention to:\n"
                            "1. Consistency between early-completed and late-completed items\n"
                            "2. Whether design decisions from early items are reflected in later items\n"
                            "3. Naming consistency, import patterns, and error handling across all items\n"
                            "4. Missing integration between items that should reference each other\n"
                            "</compression-warning>\n"
                        )
        except Exception as e:
            log(f"Warning: failed to check compression metrics: {e}")
```

Note: the route `GET /harness/metrics/:sessionId` already exists (harness.ts line 806), no need to add it. Graceful degradation: if metrics not found (404) or error, `compression_tag` stays empty — no error, no warning.

- [ ] **Step 2: Inject compression_tag into initial_message**

Modify the `initial_message` assembly (lines 1757-1762):

```python
        initial_message = (
            f"<role>evaluator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"<generator-session>{generator_session_id}</generator-session>\n"
            f"{criteria_tag}"
            f"{compression_tag}\n"
            f"{resolved_task}"
        )
```

- [ ] **Step 3: Verify Python syntax**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('OK')"`
Expected: OK

- [ ] **Step 4: Commit**

```bash
git add mcp-server/harness_tools.py
git commit -m "feat(harness): inject compression warning into Evaluator when Generator had context compression"
```

---

### Task 6: Generator Pre-Submit Quality Check (generator.md)

**Files:**

- Modify: `server/harness/roles/generator.md:113-117` (between Step 3 "验证" and Step 4 "确认无遗漏")

- [ ] **Step 1: Add pre-submit quality gate instruction**

In `server/harness/roles/generator.md`, replace the content of "第 3 步：验证" (lines 113-117) with an expanded version:

```markdown
#### 第 3 步：验证与质量检查

执行以下检查，**全部通过后才能提交**：

1. **运行项目质量检查**：执行 `npm run check`（或项目等效命令）。如果 typecheck、lint 或 format 失败，修复后重新运行
2. **检查 `<validation-criteria>`**（如有）：逐条执行 automated criteria 中的命令，确认全部 pass
3. **自查 selfEvaluation**：在 `report_gen` 的 `selfEvaluation` 中如实填写每项检查的结果，包含实际命令输出摘要，不可省略为 "pass" 而不运行

**禁止**：跳过质量检查直接提交。常见的 `require_fix` 原因（TypeScript 错误、lint 失败）都应在提交前被 Generator 自行发现和修复。
```

- [ ] **Step 2: Verify file is valid markdown**

Run: `cat server/harness/roles/generator.md | head -5`
Expected: shows `## 你的角色：Generator`

- [ ] **Step 3: Commit**

```bash
git add server/harness/roles/generator.md
git commit -m "feat(harness): add pre-submit quality gate to Generator template"
```

---

### Task 7: Evaluator Calibration Rules (evaluator.md)

**Files:**

- Modify: `server/harness/roles/evaluator.md:91` (after Phase 2 severity explanation, before structured issues format)

- [ ] **Step 1: Add calibration rules section**

In `server/harness/roles/evaluator.md`, after line 91 (`每个问题标记严重程度：**high**（影响功能/安全）、**medium**（代码质量/可维护性）、**low**（风格/建议）`), add:

```markdown
**Calibration Rules — 决定 recommendation 的硬性标准：**

**必须 `require_fix` 的情况**（任一条满足即阻塞）：

- 任何 `security` 类别的 issue（无论 severity）
- 任何 `high` severity issue
- 3 个或更多 `medium` severity issue
- 任何 `<validation-criteria>` 中的 automated criterion 失败

**可以 `approve`（附注意事项）的情况**：

- 仅有 `low` severity issue
- 1-2 个 `medium` issue 且属于 code quality 建议类

**并行 Evaluator 行为**：如果你是多个 Evaluator 之一，你的判断是独立的。任何一个 Evaluator 的 `require_fix` 都会触发迭代 — 多数 `approve` 不能覆盖一个阻塞性发现。
```

- [ ] **Step 2: Verify file is valid markdown**

Run: `cat server/harness/roles/evaluator.md | head -5`
Expected: shows `## 你的角色：Evaluator`

- [ ] **Step 3: Commit**

```bash
git add server/harness/roles/evaluator.md
git commit -m "feat(harness): add calibration rules to Evaluator template"
```

---

### Task 8: Frontend — Structured Issues Display (5c)

**Files:**

- Modify: `src/components/FloatingHarness.tsx:535-636` (EvaluationReportSection and IssueRow)

- [ ] **Step 1: Add issue grouping helper**

In `src/components/FloatingHarness.tsx`, before the `IssueRow` component (before line 514), add:

```typescript
function groupIssuesBySeverity(
  issues: EvaluatorIssue[]
): { severity: string; issues: EvaluatorIssue[] }[] {
  const order = ['high', 'medium', 'low'] as const;
  const grouped = new Map<string, EvaluatorIssue[]>();
  for (const issue of issues) {
    const sev = issue.severity ?? 'low';
    if (!grouped.has(sev)) grouped.set(sev, []);
    grouped.get(sev)!.push(issue);
  }
  return order.filter((s) => grouped.has(s)).map((s) => ({ severity: s, issues: grouped.get(s)! }));
}

const severityHeaderColor: Record<string, string> = {
  high: 'text-red-400 border-red-400/30',
  medium: 'text-yellow-400 border-yellow-400/30',
  low: 'text-blue-400 border-blue-400/30',
};
```

- [ ] **Step 2: Update IssueRow to show category badge**

Replace the existing `IssueRow` component (lines 514-533) with:

```typescript
function IssueRow({ issue }: { issue: EvaluatorIssue }) {
  const severityVariant =
    issue.severity === 'high' ? 'destructive' : issue.severity === 'medium' ? 'default' : 'outline';
  return (
    <div className="text-xs border-b border-gray-100 dark:border-gray-800 py-1.5 last:border-0">
      <div className="flex items-center gap-2">
        <Badge variant={severityVariant} className="text-[10px]">
          {issue.severity}
        </Badge>
        {issue.category && (
          <Badge variant="secondary" className="text-[10px]">
            {issue.category}
          </Badge>
        )}
        {issue.file && (
          <span className="text-gray-500 dark:text-gray-400 font-mono">
            {issue.file}
            {issue.line != null ? `:${issue.line}` : ''}
          </span>
        )}
      </div>
      <p className="text-gray-600 dark:text-gray-300 mt-0.5">{issue.description}</p>
      {issue.suggestion && (
        <p className="text-gray-400 dark:text-gray-500 italic mt-0.5">{issue.suggestion}</p>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Update EvaluationReportSection to group issues by severity**

In `EvaluationReportSection`, replace the Phase 2 issues block (lines 608-621) with:

```typescript
      {/* Phase 2 — grouped by severity */}
      {payload.phase2 && (
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 2</span>
            <PassFailIcon status={payload.phase2.status === 'pass'} />
          </div>
          {payload.phase2.issues?.length > 0 && (
            <div className="ml-2 space-y-2">
              <div className="text-[10px] text-gray-500">
                {payload.phase2.issues.filter((i: EvaluatorIssue) => i.severity === 'high').length} high
                {' / '}
                {payload.phase2.issues.filter((i: EvaluatorIssue) => i.severity === 'medium').length} med
                {' / '}
                {payload.phase2.issues.filter((i: EvaluatorIssue) => i.severity === 'low').length} low
              </div>
              {groupIssuesBySeverity(payload.phase2.issues).map((group) => (
                <div key={group.severity}>
                  <div
                    className={`text-[10px] font-medium uppercase border-b pb-0.5 mb-1 ${severityHeaderColor[group.severity] ?? 'text-gray-400 border-gray-700'}`}
                  >
                    {group.severity} ({group.issues.length})
                  </div>
                  {group.issues.map((issue, i) => (
                    <IssueRow key={i} issue={issue} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
```

Similarly update the Phase 3 block (lines 624-636) to use the same grouping:

```typescript
      {/* Phase 3 — grouped by severity */}
      {payload.phase3 && payload.phase3.status !== 'not_triggered' && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Phase 3</span>
          {payload.phase3.findings?.length > 0 && (
            <div className="ml-2 space-y-2">
              {groupIssuesBySeverity(payload.phase3.findings).map((group) => (
                <div key={group.severity}>
                  <div
                    className={`text-[10px] font-medium uppercase border-b pb-0.5 mb-1 ${severityHeaderColor[group.severity] ?? 'text-gray-400 border-gray-700'}`}
                  >
                    {group.severity} ({group.issues.length})
                  </div>
                  {group.issues.map((issue, i) => (
                    <IssueRow key={i} issue={issue} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
```

- [ ] **Step 4: Verify typecheck and lint**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npm run check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/FloatingHarness.tsx
git commit -m "feat(harness): group evaluation issues by severity with color-coded headers and category badges"
```

---

### Task 9: Frontend — Timeout/Rejection in Cycle Summary (5d)

**Files:**

- Modify: `src/components/FloatingHarness.tsx:361-398` (PGECycleSummaryCard)

- [ ] **Step 1: Update PGECycleSummaryCard**

Replace the entire `PGECycleSummaryCard` function (lines 361-398) with:

```typescript
export function PGECycleSummaryCard({ summary }: { summary: CycleSummary }) {
  const { featureStats, evaluatorIssues } = summary;
  const hasBreakdown =
    summary.timeoutCount != null && summary.rejectionCount != null;
  return (
    <div className="bg-gray-800 rounded-lg border border-gray-700 p-3 space-y-2">
      <div className="text-xs font-medium text-gray-300">PGE Cycle Summary</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div className="text-gray-400">
          Duration:{' '}
          <span className="text-gray-200">
            {summary.cycleDurationMs != null ? formatDuration(summary.cycleDurationMs) : '\u2014'}
          </span>
        </div>
        <div className="text-gray-400">
          {hasBreakdown ? (
            <>
              Iterations:{' '}
              <span className="text-gray-200">{summary.trueIterationCount ?? summary.iterationCount}</span>
              {(summary.timeoutCount ?? 0) > 0 && (
                <span className="text-yellow-400 ml-1" title="Timeouts">
                  ⏱ {summary.timeoutCount}
                </span>
              )}
              {(summary.rejectionCount ?? 0) > 0 && (
                <span className="text-red-400 ml-1" title="Rejections">
                  ✕ {summary.rejectionCount}
                </span>
              )}
            </>
          ) : (
            <>
              Iterations: <span className="text-gray-200">{summary.iterationCount}</span>
            </>
          )}
        </div>
        <div className="text-gray-400">
          Outcome:{' '}
          <span className={outcomeColor(summary.outcome)}>
            {outcomeIcon(summary.outcome)} {summary.outcome ?? 'unknown'}
          </span>
        </div>
        <div className="text-gray-400">
          Features:{' '}
          <span className="text-gray-200">
            {featureStats.completed}/{featureStats.total} completed
          </span>
        </div>
        <div className="col-span-2 text-gray-400">
          Issues: <span className="text-red-400">{evaluatorIssues.high} high</span>
          {' / '}
          <span className="text-yellow-400">{evaluatorIssues.medium} med</span>
          {' / '}
          <span className="text-gray-300">{evaluatorIssues.low} low</span>
        </div>
      </div>
    </div>
  );
}
```

Key changes:

- Checks `hasBreakdown` (Phase 2+ data present)
- Shows `trueIterationCount` (eval-driven) as the primary number
- Shows timeout count with ⏱ icon in yellow
- Shows rejection count with ✕ icon in red
- Graceful fallback: if `timeoutCount`/`rejectionCount` are undefined (Phase 1 only), shows `iterationCount` as before

- [ ] **Step 2: Verify typecheck and lint**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npm run check`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/components/FloatingHarness.tsx
git commit -m "feat(harness): show timeout/rejection breakdown in PGE cycle summary card"
```

---

### Task 10: Frontend — Metrics Tab (5e)

**Files:**

- Modify: `src/hooks/useHarnessData.ts` (add metrics fetch)
- Modify: `src/components/FloatingHarness.tsx` (add MetricsSection, update tab type and tab rendering)

- [ ] **Step 1: Add metrics fetch to useHarnessData**

In `src/hooks/useHarnessData.ts`:

1. Add `HarnessMetrics` to the import from `@shared/types/harness` (line 6-14):

```typescript
import type {
  CycleSummary,
  FeatureList,
  FeatureStats,
  HarnessDependency,
  HarnessEvent,
  HarnessMetrics,
  HarnessReport,
  HarnessSession,
} from '@shared/types/harness';
```

2. Add `sessionMetrics` to the `UseHarnessDataReturn` interface (after line 25):

```typescript
  sessionMetrics: HarnessMetrics[];
```

3. Add `sessionMetrics` state (after line 39):

```typescript
const [sessionMetrics, setSessionMetrics] = useState<HarnessMetrics[]>([]);
```

4. In `fetchData`, add `api.harness.metricsByFeatureList` to the parallel fetch (inside the `Promise.all`, after `depsRes`):

```typescript
            api.harness.metricsByFeatureList(featureListId).catch(() => null),
```

And destructure it:

```typescript
        const [statsRes, eventsRes, reportsRes, summaryRes, sessionsRes, depsRes, metricsRes] =
```

5. Add the handler after depsRes handling:

```typescript
if (metricsRes?.ok) {
  const metricsData = (await metricsRes.json()) as { data: HarnessMetrics[] };
  setSessionMetrics(metricsData.data);
} else {
  setSessionMetrics([]);
}
```

6. Add to reset block (line 113):

```typescript
setSessionMetrics([]);
```

7. Return `sessionMetrics` from the hook:

```typescript
    sessionMetrics,
```

- [ ] **Step 2: Add MetricsSection component**

In `src/components/FloatingHarness.tsx`, before `SessionsTab` (before line 831), add:

```typescript
// ── Metrics Tab ──

function MetricsSection({ metrics }: { metrics: HarnessMetrics[] }) {
  if (metrics.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 py-8">
        <Clock size={24} className="mb-2 opacity-50" />
        <span className="text-xs">No metrics collected yet</span>
      </div>
    );
  }

  const totalDurationMs = metrics.reduce((s, m) => s + (m.durationMs ?? 0), 0);
  const avgMessages = metrics.length > 0
    ? metrics.reduce((s, m) => s + m.messageCount, 0) / metrics.length
    : 0;
  const compressed = metrics.filter((m) => m.contextCompressed).length;
  const timedOut = metrics.filter((m) => m.timedOut).length;

  return (
    <div className="p-3 overflow-y-auto h-full space-y-3">
      {/* Aggregate stats */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Total Duration</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {formatDuration(totalDurationMs)}
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Avg Messages</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {avgMessages.toFixed(0)}/session
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Compression</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {compressed}/{metrics.length} sessions
          </div>
        </div>
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded p-2">
          <div className="text-[10px] text-gray-500 dark:text-gray-400">Timeouts</div>
          <div className="text-sm font-medium text-gray-700 dark:text-gray-200">
            {timedOut}/{metrics.length} sessions
          </div>
        </div>
      </div>

      {/* Per-session cards */}
      <div className="text-[10px] font-medium text-gray-500 dark:text-gray-400 uppercase">
        Per Session
      </div>
      {metrics.map((m) => (
        <div
          key={m.id}
          className="border border-gray-200 dark:border-gray-700 rounded-md p-2.5 space-y-1"
        >
          <div className="flex items-center justify-between">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${roleBadgeColor(m.role)}`}
            >
              {m.role}
            </span>
            <span className="text-[10px] text-gray-400">
              {m.durationMs != null ? formatDuration(m.durationMs) : '\u2014'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-[10px] text-gray-500 dark:text-gray-400">
            <span>{m.messageCount} msgs</span>
            <span>{m.toolCallCount} tools</span>
            <span>
              {m.itemsCompleted}/{m.itemsAssigned} items
            </span>
          </div>
          <div className="flex gap-2 text-[10px]">
            {m.contextCompressed && (
              <span className="text-yellow-500" title="Context was compressed">
                ⚠ compressed
              </span>
            )}
            {m.timedOut && (
              <span className="text-red-400" title="Session timed out">
                ⏱ timeout
              </span>
            )}
          </div>
          <div className="text-[10px] text-gray-400 font-mono truncate">{m.sessionId}</div>
        </div>
      ))}
    </div>
  );
}
```

Note: `roleBadgeColor` and `formatDuration` are already defined earlier in the file.

- [ ] **Step 3: Add HarnessMetrics to type imports**

In `src/components/FloatingHarness.tsx`, add `HarnessMetrics` to the type imports (line 27-40):

```typescript
import type {
  CompletionPayload,
  CycleSummary,
  EvaluationPayload,
  EvaluatorIssue,
  FeatureItem,
  FeatureList,
  FeatureListSummary,
  FeatureStats,
  HarnessEvent,
  HarnessMetrics,
  HarnessReport,
  HarnessSession,
  ValidationPayload,
} from '@shared/types/harness';
```

- [ ] **Step 4: Update HarnessTab type and tab rendering**

1. Update the `HarnessTab` type (line 43):

```typescript
export type HarnessTab =
  | 'features'
  | 'reports'
  | 'timeline'
  | 'dependencies'
  | 'sessions'
  | 'metrics';
```

2. Find the tab buttons rendering in the detail panel (search for `tabButtons` or the array of tab labels). Add `'metrics'` to the tabs array alongside the existing tabs (features, dependencies, reports, timeline, sessions).

3. Find where the tab content is rendered (the `switch` or conditional that renders based on active tab). Add a case for `'metrics'`:

```typescript
{activeTab === 'metrics' && (
  <MetricsSection metrics={sessionMetrics} />
)}
```

4. Pass `sessionMetrics` from `useHarnessData` into the detail panel. In the component where `useHarnessData` is called, destructure `sessionMetrics`:

```typescript
const { featureList, featureStats, cycleSummary, reports, events, sessions, dependencies, sessionMetrics, ... } = useHarnessData(selectedFL);
```

- [ ] **Step 5: Verify typecheck and lint**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npm run check`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/hooks/useHarnessData.ts src/components/FloatingHarness.tsx src/utils/api.ts
git commit -m "feat(harness): add Metrics tab with per-session execution data and aggregate stats"
```

---

### Task 11: Integration Verification

**Files:** (no new files — verification only)

- [ ] **Step 1: Run full quality checks**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npm run check`
Expected: PASS (typecheck + lint + format)

- [ ] **Step 2: Verify Python syntax**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && python3 -c "import ast; ast.parse(open('mcp-server/harness_tools.py').read()); print('OK')"`
Expected: OK

- [ ] **Step 3: Run frontend tests**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && npx vitest run --reporter=verbose 2>&1 | tail -30`
Expected: All tests pass

- [ ] **Step 4: Verify pge_analytics is registered**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && grep -n "pge_analytics" mcp-server/harness_tools.py`
Expected: Function definition + entry in return dict

- [ ] **Step 5: Verify convention injection code**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && grep -n "codebase-conventions" mcp-server/harness_tools.py`
Expected: Tag appears in create_generator

- [ ] **Step 6: Verify compression warning code**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && grep -n "compression-warning" mcp-server/harness_tools.py`
Expected: Tag appears in create_evaluator

- [ ] **Step 7: Verify calibration rules in evaluator.md**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && grep -c "require_fix" server/harness/roles/evaluator.md`
Expected: >= 3 (original mentions + calibration rules)

- [ ] **Step 8: Verify pre-submit quality gate in generator.md**

Run: `cd /Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade && grep "质量检查" server/harness/roles/generator.md`
Expected: Shows quality check section

- [ ] **Step 9: Commit if any fixes were needed**

```bash
git add -A
git commit -m "fix(harness): Phase 3 integration verification fixes"
```
