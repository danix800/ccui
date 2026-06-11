---
kind: spec
status: accepted
owner: dingfei
created: 2026-02-08
updated: 2026-04-30
archived_from: docs/visual-regression-testing.md
---

# Visual Regression Testing - AI Master Orchestration Guide

## Overview

This document describes the **AI Master-orchestrated** visual regression testing workflow for ensuring UI parity between baseline and refactored versions. It includes role definitions, task templates, and step-by-step execution procedures.

**To continue testing**: Tell AI Master to read this document and execute the workflow.

---

## CRITICAL: Context Compression Recovery

**When session context is compressed**, the AI session MUST:

1. **Immediately re-read this document** at the start of the resumed conversation
2. **Check current state** by running:
   ```bash
   git -C /Users/dingfei/Sources/claudecodeui/.worktrees/refactoring log --oneline -10
   git -C /Users/dingfei/Sources/claudecodeui/.worktrees/refactoring status
   ```
3. **Review the Completed Fixes Log** section below to understand what has been done

**Why this is mandatory**: Context compression loses detailed execution state. Without re-reading this document, the AI will:

- Forget the testing methodology and tool locations
- Not know which batches have been completed
- Potentially duplicate work or skip important steps

**For conversation summaries**: When generating a context summary for compression, include:

- "MUST re-read `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring/docs/visual-regression-testing.md` before continuing"
- Current batch number and completion status
- Any in-progress fixes not yet committed

---

## Role Definitions

### AI Master (Orchestrator)

- **Identity**: The coordinating AI session running in `.claude-code-ui/ai-master`
- **Responsibilities**:
  - Plan and decompose testing tasks
  - Dispatch parallel analysis tasks to child sessions
  - Collect and aggregate difference reports
  - Analyze fix dependencies and determine execution order
  - Dispatch fix tasks in dependency-safe batches
  - Monitor progress and verify fixes
  - Commit successful fixes atomically

### Child Session (Worker)

- **Identity**: Sessions created via `create_session` in the refactoring worktree
- **Responsibilities**:
  - Execute specific analysis or fix tasks
  - Report results back to AI Master via `report_to_master`
  - Make atomic, isolated changes
  - Verify changes don't break builds

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                       AI Master                              │
│  - Reads this document                                       │
│  - Plans batches                                             │
│  - Dispatches tasks via create_session                       │
│  - Collects reports via get_pending_reports                  │
│  - Commits verified fixes                                    │
└─────────────────────────┬───────────────────────────────────┘
                          │
          ┌───────────────┼───────────────┐
          ▼               ▼               ▼
    ┌──────────┐    ┌──────────┐    ┌──────────┐
    │ Worker 1 │    │ Worker 2 │    │ Worker 3 │
    │ Analyze  │    │ Analyze  │    │ Fix Task │
    │ Page A   │    │ Page B   │    │ Issue X  │
    └──────────┘    └──────────┘    └──────────┘
```

---

## Prerequisites

### Environment Setup

1. **Two worktrees running**:
   - `v1-baseline` - Reference version (check `.claude-code-ui/dev-server.json` for port, typically 5175)
   - `refactoring` - Version being fixed (check `.claude-code-ui/dev-server.json` for port, typically 5174)

2. **Browser sessions ready**:

   ```bash
   agent-browser open http://localhost:5175 --headed --viewport null --session baseline
   agent-browser open http://localhost:5174 --headed --viewport null --session refactoring
   ```

3. **Test credentials**: `test` / `test1234`

### Tool Scripts

| Script                  | Location                     | Purpose                            |
| ----------------------- | ---------------------------- | ---------------------------------- |
| `extract-dom-inline.sh` | `scripts/visual-regression/` | Extract DOM structure from browser |
| `compare-dom.cjs`       | `scripts/visual-regression/` | Compare two DOM structures         |
| `run-test.sh`           | `scripts/visual-regression/` | Automated extraction + comparison  |

---

## Script Limitations (IMPORTANT)

### compare-dom.cjs Limitations

**Key Issue**: The comparison algorithm uses **index-based child matching**. If refactoring inserts a node, all subsequent siblings will be misreported as different.

**Example**:

```
Baseline:    [A, B, C]
Refactoring: [A, X, B, C]  (X inserted)
Report:      A=A✓, X≠B✗, B≠C✗, C=missing✗  (3 false positives!)
```

**Correct Interpretation**:

1. Focus on **lowest-level differences** first - these are often root causes
2. Large numbers of ADDED/REMOVED at consecutive levels usually indicate **layer shift**
3. After fixing a root cause, many "differences" will disappear automatically

---

## Execution Workflow

### Phase 1: Batch Analysis

**AI Master** dispatches parallel analysis tasks for different pages/components.

#### Test Pages to Cover

| Batch | Page                  | Navigation Steps                       | Priority |
| ----- | --------------------- | -------------------------------------- | -------- |
| 1     | Session Detail (Chat) | Login → Select project → Click session | Critical |
| 2     | Project List          | Login only                             | High     |
| 3     | Empty Session         | Login → Select project → New session   | Medium   |
| 4     | Settings Modal        | Login → Click settings                 | Medium   |
| 5     | Login Page            | No login needed                        | Low      |

#### Analysis Task Template

```javascript
create_session({
  project_path: '/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring',
  initial_message: `## DOM Analysis Task

### Objective
Analyze visual differences for: [PAGE NAME]

### Steps
1. Open browsers:
   - agent-browser open http://localhost:5175 --headed --viewport null --session baseline-[page]
   - agent-browser open http://localhost:5174 --headed --viewport null --session refactoring-[page]

2. Navigate to target page:
   [NAVIGATION STEPS]

3. Extract DOM:
   ./scripts/visual-regression/extract-dom-inline.sh baseline-[page] > /tmp/baseline-[page].json
   ./scripts/visual-regression/extract-dom-inline.sh refactoring-[page] > /tmp/refactoring-[page].json

4. Compare:
   node scripts/visual-regression/compare-dom.cjs /tmp/baseline-[page].json /tmp/refactoring-[page].json /tmp/diff-[page].json --json

5. Close browsers:
   agent-browser close --session baseline-[page]
   agent-browser close --session refactoring-[page]

### Report
Use report_to_master with:
- type: "task_completed"
- summary: Brief description of findings
- details: {
    page: "[PAGE NAME]",
    totalDifferences: N,
    criticalDifferences: [...],  // Top 10 most important
    suggestedFixes: [...]
  }`,
  model: 'claude-sonnet-4-20250514',
  permission_mode: 'bypass_all',
});
```

### Phase 2: Difference Aggregation

**AI Master** collects reports and categorizes differences:

```javascript
// Get all pending reports
get_pending_reports();

// For each report, mark as handled after processing
mark_report_handled(message_id, 'ai-master-session-id');
```

#### Difference Categories

| Category             | Characteristics                              | Action                     |
| -------------------- | -------------------------------------------- | -------------------------- |
| **Root Cause**       | Lowest level, CLASS_CHANGED or STYLE_CHANGED | Fix first                  |
| **Cascade Effect**   | Higher levels, follows a root cause fix      | Will resolve automatically |
| **Structural Shift** | CHILD_COUNT_CHANGED at container level       | Investigate wrapper layers |
| **Intentional**      | New features, improved structure             | Document and skip          |

### Phase 3: Fix Planning

**AI Master** analyzes dependencies and groups fixes:

#### Dependency Rules

1. **Parent before child**: Fix container structure before content
2. **Shared components first**: Fix shared utilities before page-specific
3. **No overlapping files**: Parallel fixes must not touch same files

#### Fix Batch Example

```
Batch 1 (can parallelize):
  - Fix MessageComponent.tsx (chat messages)
  - Fix Sidebar.tsx (project list)

Batch 2 (depends on Batch 1):
  - Fix UserMessage.tsx (uses MessageComponent structure)
  - Fix SessionItem.tsx (uses Sidebar structure)
```

### Phase 4: Fix Dispatch

**AI Master** dispatches fix tasks:

#### Fix Task Template

```javascript
create_session({
  project_path: '/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring',
  initial_message: `## Visual Regression Fix

### Issue
[Description from diff report]

### Difference Details
- Type: [CLASS_CHANGED/STYLE_CHANGED/etc]
- Level: [N]
- Path: [DOM path]
- Baseline: [expected value]
- Refactoring: [current value]

### Target File
[File path to modify]

### Baseline Reference
Check: /Users/dingfei/Sources/claudecodeui/.worktrees/v1-baseline/src/[path]

### Fix Instructions
1. Read the baseline file to understand expected structure
2. Modify refactoring file to match baseline
3. Run build to verify no errors: npm run build
4. Report result via report_to_master

### Constraints
- Make minimal, atomic changes
- Do NOT modify other files
- Do NOT refactor or "improve" - just match baseline
- If fix requires structural changes, report back for guidance`,
  model: 'claude-sonnet-4-20250514',
  permission_mode: 'bypass_all',
});
```

### Phase 5: Verification & Commit

After each fix batch:

1. **Re-run analysis** for affected pages
2. **Verify difference count decreased**
3. **Commit successful fixes**:

   ```bash
   git add [fixed files]
   git commit -m "fix: [component] restore baseline visual parity"
   ```

4. **Document remaining issues** for next batch

---

## Quick Start for AI Master

**To resume testing**, AI Master should:

```
1. Read this document
2. Check current git status for pending changes
3. Determine which batch to run next
4. Execute the appropriate phase
```

### Starting Command

When user says "继续视觉回归测试" or similar:

1. Read `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring/docs/visual-regression-testing.md`
2. Check: `git -C /Users/dingfei/Sources/claudecodeui/.worktrees/refactoring status`
3. If clean, start Phase 1 with Batch 1
4. If pending changes, verify and commit first

---

## Completed Fixes Log

| Date       | Component                           | Issue                                                      | Commit  |
| ---------- | ----------------------------------- | ---------------------------------------------------------- | ------- |
| 2026-02-09 | MessageComponent.tsx                | Claude icon size (w-6→w-8), missing classes                | Earlier |
| 2026-02-09 | TodoList.tsx                        | Priority badge conditional rendering                       | Earlier |
| 2026-02-09 | ContentPanels.tsx                   | Closing tag fix (`</div>` → `</>`)                         | e5254d6 |
| 2026-02-09 | SessionsList.tsx                    | Mobile button styling                                      | e5254d6 |
| 2026-02-09 | MessageComponent.tsx                | DOM structure: messageType logic, w-full group wrapper     | d11630d |
| 2026-02-09 | MessageComponent.tsx                | Remove tool output space-y-2 wrapper                       | bc4d570 |
| 2026-02-09 | ChatInput/TextareaWithHighlight.tsx | Restructure: overlay outside z-10, children prop           | 2e94583 |
| 2026-02-09 | ChatInput/index.tsx                 | Pass InputControls as children                             | 2e94583 |
| 2026-02-09 | LoginForm.tsx                       | Input border transparent→visible (border-gray-300)         | 55c962e |
| 2026-02-09 | SessionItem.tsx                     | Blue pulse indicator, proper styling                       | 32bf63a |
| 2026-02-09 | GitHistoryView.tsx                  | Empty check, tailwindcss-animate plugin                    | 32bf63a |
| 2026-02-09 | Toolbar buttons                     | Icons and proper styling for source control                | e52cecd |
| 2026-02-09 | GitPanel.tsx                        | File Status Guide in History tab                           | c7d3c80 |
| 2026-02-09 | useCommandHandling.ts               | Restore slash commands badge via API fetch                 | 90cc5db |
| 2026-02-09 | MessageComponent.tsx                | Grep/Glob details structure, permissionSuggestion position | 29a2ffa |

### Batch Completion Status

| Batch | Page                  | Differences  | Status                                                                |
| ----- | --------------------- | ------------ | --------------------------------------------------------------------- |
| 1     | Session Detail (Chat) | 145 → 1      | ✅ Complete (1 remaining is runtime state: chat-input-expanded class) |
| 2     | Project List          | 0            | ✅ Complete                                                           |
| 3     | Empty Session         | 3 structural | ✅ Complete (2 intentional, 1 minor - see notes)                      |
| 4     | Settings Modal        | 0            | ✅ Complete                                                           |
| 5     | Login Page            | 1 → 0        | ✅ Complete (fixed in 55c962e)                                        |

---

## Known Issues & Workarounds

### Issue: DOM comparison shows many false positives after structural fix

**Cause**: Index-based comparison cascades errors
**Workaround**:

1. Make structural fix
2. Re-extract DOM
3. Re-compare to get accurate count
4. Don't trust intermediate comparison during fix

### Issue: Runtime state classes cause spurious differences

**Example**: `chat-input-expanded` class appears only when textarea content exceeds 2 lines
**Resolution**: These are acceptable differences - document and ignore

### Issue: Border color noise (627+ differences)

**Symptom**: All elements show border color difference: `rgb(226, 232, 240)` vs `rgb(229, 231, 235)`
**Cause**: Tailwind CSS compiles `border-border` differently between builds despite identical source
**Resolution**: Filter these differences when analyzing - focus on CHILD*COUNT_CHANGED, CLASS_CHANGED, REMOVED*\* types

---

## Appendix: File Locations

### Worktrees

- Baseline: `/Users/dingfei/Sources/claudecodeui/.worktrees/v1-baseline`
- Refactoring: `/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring`

### Key Directories

- Chat components: `src/features/chat/components/`
- Shared components: `src/components/`
- Scripts: `scripts/visual-regression/`

### Baseline References (for comparison)

- ChatInterface: `.worktrees/v1-baseline/src/components/ChatInterface.jsx`
- MainContent: `.worktrees/v1-baseline/src/components/MainContent.jsx`

---

## Version History

| Date       | Author    | Changes                                                                        |
| ---------- | --------- | ------------------------------------------------------------------------------ |
| 2026-02-09 | AI Master | Added CRITICAL context compression recovery section                            |
| 2026-02-09 | AI Master | Updated Completed Fixes Log with all commits, added Batch Completion Status    |
| 2026-02-09 | AI Master | Complete rewrite with orchestration workflow, role definitions, task templates |
| 2026-02-09 | AI Master | Added script limitations section, fix planning methodology                     |
| 2026-02-08 | AI Master | Initial methodology document                                                   |
