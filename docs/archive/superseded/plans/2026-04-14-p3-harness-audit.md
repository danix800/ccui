---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-p3-harness-audit.md
---

# P3 Harness Audit Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a `run_harness_audit` MCP tool that creates an Auditor session to scan CCUI's configuration layers (Knowledge Store, AGENT.md, prompt templates, evaluator config) for stale, redundant, and contradictory content, producing a structured audit report.

**Architecture:** Follows the Evaluator session pattern — AI Master calls `run_harness_audit` → backend builds an Auditor session with a specialized prompt → Auditor reads all config sources → writes `audit-report.json`. No auto-deletion; report only. Reuses the same orchestrator pattern as P0 Evaluator.

**Tech Stack:** TypeScript (server-side types + orchestrator), Python (MCP tool), Prompt engineering (auditor system prompt)

---

### Task 1: Define TypeScript types for audit report

**Files:**

- Create: `shared/types/harness-audit.ts`

**Step 1: Create the types file**

```typescript
// shared/types/harness-audit.ts

export type AuditSeverity = 'high' | 'medium' | 'low';
export type AuditDimension = 'stale' | 'redundant' | 'contradictory' | 'unused' | 'bloat';
export type AuditScope = 'all' | 'knowledge' | 'agent_md' | 'prompts' | 'config';

export interface AuditFinding {
  id: string; // UUID
  severity: AuditSeverity;
  dimension: AuditDimension;
  source: string; // source file or knowledge entry ID
  location: string; // line number or section name
  description: string; // what's wrong
  suggestion: string; // recommended action
  evidence?: string; // supporting evidence (e.g., missing file path)
}

export interface HarnessAuditReport {
  timestamp: string; // ISO 8601
  project_path: string;
  scope: AuditScope;
  auditor_session_id?: string;

  summary: {
    total_findings: number;
    high: number;
    medium: number;
    low: number;
  };

  findings: AuditFinding[];
}
```

**Step 2: Commit**

```bash
git add shared/types/harness-audit.ts
git commit -m "feat: define harness audit report types"
```

---

### Task 2: Create auditor system prompt

**Files:**

- Create: `server/evaluator/prompts/auditor-system.ts`

**Step 1: Create the auditor prompt builder**

```typescript
// server/evaluator/prompts/auditor-system.ts
import type { AuditScope } from '@shared/types/harness-audit';

export function buildAuditorPrompt(projectPath: string, scope: AuditScope): string {
  const scopeInstructions = getScopeInstructions(scope);

  return `# Harness Configuration Auditor

You are an independent auditor reviewing the harness configuration for the project at:
\`${projectPath}\`

## Your Mission

Scan the project's configuration layers for **stale, redundant, contradictory, unused, and bloated** content. Generate a structured audit report.

**You do NOT modify any files.** You only read, analyze, and write a report.

## Scope: ${scope}

${scopeInstructions}

## Audit Dimensions

For each configuration source you review, check these dimensions:

### 1. Staleness (stale)
- File paths, function names, or API endpoints referenced that no longer exist
- Instructions about features that have been removed or refactored
- References to deprecated patterns or tools
- **How to check**: Use \`Glob\` and \`Grep\` to verify referenced paths exist

### 2. Redundancy (redundant)
- The same instruction repeated in multiple places (e.g., AGENT.md AND Knowledge Store)
- Overlapping rules that say the same thing differently
- **How to check**: Cross-reference content across sources

### 3. Contradiction (contradictory)
- Different sources giving conflicting instructions on the same topic
- e.g., Knowledge says "use pattern A" but AGENT.md says "use pattern B"
- **How to check**: Group instructions by topic and compare

### 4. Unused (unused)
- Knowledge entries with use_count=0 and last updated 30+ days ago
- Configuration sections that no code path references
- **How to check**: Query knowledge metrics, grep for references

### 5. Bloat (bloat)
- Configuration files that are excessively long (AGENT.md > 500 lines)
- Sections that could be condensed without losing information
- Over-specified rules that add noise without value
- **How to check**: Count lines and sections

## Output Format

You MUST write a JSON file at \`${projectPath}/audit-report.json\` with this exact schema:

\`\`\`json
{
  "timestamp": "<ISO 8601>",
  "project_path": "${projectPath}",
  "scope": "${scope}",
  "auditor_session_id": "<your session id>",
  "summary": {
    "total_findings": <number>,
    "high": <number>,
    "medium": <number>,
    "low": <number>
  },
  "findings": [
    {
      "id": "<uuid>",
      "severity": "high|medium|low",
      "dimension": "stale|redundant|contradictory|unused|bloat",
      "source": "<file path or knowledge entry id>",
      "location": "<line number or section name>",
      "description": "<what's wrong>",
      "suggestion": "<what to do about it>",
      "evidence": "<optional supporting evidence>"
    }
  ]
}
\`\`\`

## Severity Guidelines

- **high**: Active contradiction or stale reference that could cause agent errors
- **medium**: Redundancy or unused content that dilutes attention
- **low**: Minor bloat or style issues

## Process

1. Read all configuration sources in scope
2. For each source, check all 5 dimensions
3. Cross-reference between sources for redundancy and contradiction
4. Write audit-report.json
5. Print a brief summary of findings
`;
}

function getScopeInstructions(scope: AuditScope): string {
  const sources: Record<string, string> = {
    knowledge: '- Query Knowledge Store entries using `query_knowledge` MCP tool',
    agent_md: '- Read `AGENT.md` and `CLAUDE.md` in the project root',
    prompts: [
      '- Read `server/templates/ai-master-agent.md`',
      '- Read `server/evaluator/prompts/evaluator-system.ts`',
    ].join('\n'),
    config: '- Read `.ccui/evaluator/config.yaml`',
  };

  if (scope === 'all') {
    return Object.values(sources).join('\n');
  }

  return sources[scope] || 'Review all available configuration sources.';
}
```

**Step 2: Commit**

```bash
git add server/evaluator/prompts/auditor-system.ts
git commit -m "feat: create auditor system prompt template"
```

---

### Task 3: Create auditor orchestrator

**Files:**

- Create: `server/evaluator/auditor.ts`

**Step 1: Create the auditor orchestration module**

Follow the same pattern as `server/evaluator/orchestrator.ts`:

```typescript
// server/evaluator/auditor.ts
import { promises as fs } from 'fs';
import path from 'path';

import { buildAuditorPrompt } from '@server/evaluator/prompts/auditor-system';
import { createLogger } from '@server/utils/logger';

import type { AuditScope, HarnessAuditReport } from '@shared/types/harness-audit';

const log = createLogger(import.meta.url);

/**
 * Build params for creating an Auditor session via MCP.
 * AI Master should call create_session with these params.
 */
export function buildCreateAuditorSessionParams(
  projectPath: string,
  scope: AuditScope = 'all'
): {
  project_path: string;
  initial_message: string;
  model: string;
  permission_mode: string;
} {
  return {
    project_path: projectPath,
    initial_message: buildAuditorPrompt(projectPath, scope),
    model: 'claude-sonnet-4-6', // Auditing is mostly reading, Sonnet is sufficient
    permission_mode: 'auto_safe', // Read-only + write audit-report.json
  };
}

/**
 * Parse the audit report written by the Auditor session.
 * AI Master should call this after the Auditor session completes.
 */
export async function parseAuditReport(projectPath: string): Promise<HarnessAuditReport> {
  const reportPath = path.join(projectPath, 'audit-report.json');
  const reportJson = await fs.readFile(reportPath, 'utf8');
  const report: HarnessAuditReport = JSON.parse(reportJson);

  log.info('audit completed', {
    scope: report.scope,
    total: report.summary.total_findings,
    high: report.summary.high,
    medium: report.summary.medium,
    low: report.summary.low,
  });

  return report;
}

/**
 * Format audit report as human-readable text.
 */
export function formatAuditReport(report: HarnessAuditReport): string {
  const lines: string[] = [
    `Harness Audit Report — ${report.scope} scope`,
    `Timestamp: ${report.timestamp}`,
    `Project: ${report.project_path}`,
    '',
    `Summary: ${report.summary.total_findings} findings`,
    `  High:   ${report.summary.high}`,
    `  Medium: ${report.summary.medium}`,
    `  Low:    ${report.summary.low}`,
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('No issues found. Configuration looks clean.');
    return lines.join('\n');
  }

  // Group by severity
  for (const severity of ['high', 'medium', 'low'] as const) {
    const findings = report.findings.filter((f) => f.severity === severity);
    if (findings.length === 0) continue;

    lines.push(`--- ${severity.toUpperCase()} (${findings.length}) ---`);
    for (const f of findings) {
      lines.push(`  [${f.dimension}] ${f.source}:${f.location}`);
      lines.push(`    ${f.description}`);
      lines.push(`    Suggestion: ${f.suggestion}`);
      if (f.evidence) {
        lines.push(`    Evidence: ${f.evidence}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}
```

**Step 2: Commit**

```bash
git add server/evaluator/auditor.ts
git commit -m "feat: implement auditor orchestration and report parser"
```

---

### Task 4: Add REST API endpoint

**Files:**

- Modify: `server/routes/internal/orchestration.ts`

**Step 1: Add audit report parsing endpoint**

In `server/routes/internal/orchestration.ts`, add after the evaluator report endpoint (around line 186):

```typescript
// Parse audit report
router.post(
  '/orchestration/parse-audit-report',
  localhostOnly,
  express.json(),
  async (req: Request, res: Response) => {
    const { projectPath } = req.body;

    if (!projectPath) {
      return res.status(400).json({ error: 'projectPath is required' });
    }

    try {
      const { parseAuditReport, formatAuditReport } = await import('@server/evaluator/auditor');
      const report = await parseAuditReport(projectPath);
      const formatted = formatAuditReport(report);
      res.json({ success: true, report, formatted });
    } catch (error) {
      log.error('Parse audit report error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

Also add the import at the top of `orchestration.ts` (alongside the evaluator import):

```typescript
// No static import needed — using dynamic import in the handler
```

**Step 2: Commit**

```bash
git add server/routes/internal/orchestration.ts
git commit -m "feat: add audit report parsing API endpoint"
```

---

### Task 5: Add MCP tool

**Files:**

- Modify: `mcp-server/server.py`

**Step 1: Add run_harness_audit MCP tool**

Add at the end of `mcp-server/server.py`:

```python
# ============================================================================
# Harness Audit Tools (P3: Harness Simplification Audit)
# ============================================================================

@mcp.tool()
async def run_harness_audit(
    project_path: str,
    scope: str = "all"
) -> str:
    """
    Run a harness configuration audit on the project.

    Creates an Auditor session that scans configuration layers for
    stale, redundant, and contradictory content. Generates an
    audit-report.json with findings and suggestions.

    Does NOT modify any files — only reads and reports.

    Args:
        project_path: Path to the project to audit
        scope: Audit scope - one of:
            - all: All configuration layers (default)
            - knowledge: Only Knowledge Store entries
            - agent_md: Only AGENT.md / CLAUDE.md
            - prompts: Only AI Master and Evaluator prompt templates
            - config: Only evaluator configuration
    """
    try:
        async with httpx.AsyncClient() as client:
            # Get auditor session params from backend
            payload = {
                "projectPath": project_path,
                "scope": scope,
            }
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/build-auditor-session",
                json=payload,
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code != 200:
                return f"Error building auditor params: HTTP {response.status_code} - {response.text}"

            params = response.json().get("params", {})

            # Create the auditor session
            session_payload = {
                "projectPath": project_path,
                "initialMessage": params.get("initial_message", ""),
                "model": params.get("model", "claude-sonnet-4-6"),
                "permissionMode": params.get("permission_mode", "auto_safe"),
            }

            session_response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/sessions",
                json=session_payload,
                headers=get_headers(),
                timeout=30.0
            )

            if session_response.status_code in (200, 201):
                data = session_response.json()
                session_id = data.get("sessionId", "unknown")
                return (
                    f"Auditor session created: {session_id}\n"
                    f"Scope: {scope}\n"
                    f"Project: {project_path}\n\n"
                    f"The auditor will scan configuration and write audit-report.json.\n"
                    f"Check the session in the UI for progress."
                )
            else:
                return f"Error creating auditor session: HTTP {session_response.status_code} - {session_response.text}"

    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def get_audit_report(
    project_path: str
) -> str:
    """
    Read and format the audit report for a project.

    Call this after the auditor session has completed to see the findings.

    Args:
        project_path: Path to the project that was audited
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{CLAUDE_CODE_UI_URL}/api/internal/orchestration/parse-audit-report",
                json={"projectPath": project_path},
                headers=get_headers(),
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                return data.get("formatted", "No formatted report available.")
            else:
                return f"Error reading audit report: HTTP {response.status_code} - {response.text}"
    except Exception as e:
        return f"Error: {str(e)}"
```

**Step 2: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat: add run_harness_audit and get_audit_report MCP tools"
```

---

### Task 6: Add build-auditor-session API endpoint

**Files:**

- Modify: `server/routes/internal/orchestration.ts`

**Step 1: Add the endpoint that MCP tool calls**

In `server/routes/internal/orchestration.ts`, add:

```typescript
// Build auditor session params
router.post(
  '/orchestration/build-auditor-session',
  localhostOnly,
  express.json(),
  (req: Request, res: Response) => {
    const { projectPath, scope } = req.body;

    if (!projectPath) {
      return res.status(400).json({ error: 'projectPath is required' });
    }

    try {
      const { buildCreateAuditorSessionParams } = require('@server/evaluator/auditor');
      const params = buildCreateAuditorSessionParams(projectPath, scope || 'all');
      res.json({ success: true, params });
    } catch (error) {
      log.error('Build auditor session error:', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  }
);
```

**Step 2: Commit**

```bash
git add server/routes/internal/orchestration.ts
git commit -m "feat: add build-auditor-session API endpoint"
```

---

### Task 7: Register tools in auto-allow list

**Files:**

- Modify: `server/claude-sdk/tool-executor.ts`

**Step 1: Add audit tools to AI_MASTER_ORCHESTRATION_TOOLS**

```typescript
  // Harness audit
  'mcp__claude-code-ui__run_harness_audit',
  'mcp__claude-code-ui__get_audit_report',
```

**Step 2: Commit**

```bash
git add server/claude-sdk/tool-executor.ts
git commit -m "feat: auto-allow harness audit tools for AI Master sessions"
```

---

### Task 8: Update AI Master prompt template

**Files:**

- Modify: `server/templates/ai-master-agent.md`

**Step 1: Add harness audit section**

```markdown
### Harness Configuration Audit

Periodically audit the project's configuration for stale or contradictory content:

1. **Run audit**: Call `run_harness_audit(project_path, scope)`
   - Scopes: `all`, `knowledge`, `agent_md`, `prompts`, `config`
2. **Read results**: Call `get_audit_report(project_path)` after the auditor session completes
3. **Present findings**: Show the user high/medium/low severity findings
4. **Do NOT auto-fix**: Only present suggestions, let the user decide

**When to suggest an audit:**

- User mentions outdated instructions or conflicting guidance
- After major refactoring that might invalidate existing rules
- When AGENT.md or Knowledge Store grows significantly
```

**Step 2: Commit**

```bash
git add server/templates/ai-master-agent.md
git commit -m "feat: add harness audit guidance to AI Master template"
```

---

### Task 9: Run quality check

**Step 1: Run all checks**

```bash
npm run check
```

Expected: PASS

**Step 2: Fix any issues**

If lint/type errors, fix them.

**Step 3: Final commit if needed**

```bash
git add -A
git commit -m "fix: resolve lint/type issues in harness audit implementation"
```

---

## Summary

| Task | What             | Files                                        | Commit                                 |
| ---- | ---------------- | -------------------------------------------- | -------------------------------------- |
| 1    | TypeScript types | `shared/types/harness-audit.ts`              | `feat: define audit report types`      |
| 2    | Auditor prompt   | `server/evaluator/prompts/auditor-system.ts` | `feat: auditor prompt template`        |
| 3    | Orchestrator     | `server/evaluator/auditor.ts`                | `feat: auditor orchestration`          |
| 4    | Parse API        | `server/routes/internal/orchestration.ts`    | `feat: audit report parsing endpoint`  |
| 5    | MCP tools        | `mcp-server/server.py`                       | `feat: MCP tools`                      |
| 6    | Build API        | `server/routes/internal/orchestration.ts`    | `feat: build-auditor-session endpoint` |
| 7    | Auto-allow       | `server/claude-sdk/tool-executor.ts`         | `feat: auto-allow`                     |
| 8    | AI Master prompt | `server/templates/ai-master-agent.md`        | `feat: prompt update`                  |
| 9    | Quality check    | —                                            | (fix commit if needed)                 |
