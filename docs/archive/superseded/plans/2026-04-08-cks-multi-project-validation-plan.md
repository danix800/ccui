---
kind: plan
status: done
owner: dingfei
created: 2026-04-08
updated: 2026-04-08
archived_from: docs/plans/2026-04-08-cks-multi-project-validation-plan.md
---

# CKS Multi-Project Validation — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Validate CCUI Knowledge Store (CKS) in a real multi-project, multi-agent scenario using mule-run and muleteam.

**Architecture:** Two CCUI sessions (Agent A on mule-run, Agent B on muleteam) interact with a shared CKS instance. An orchestrator session (this one) creates worktrees, launches agents, and observes CKS behavior through API checkpoints and server logs at each phase transition.

**Tech Stack:** CCUI (running on :3002), MCP tools (Python FastMCP), curl for API observation, agent-browser for session interaction.

---

### Task 0: Pre-flight — Record Baseline & Prepare Token

**Files:**

- Reference: `server/routes/internal/knowledge.ts`
- Reference: `server/middleware/auth.ts`

**Step 1: Generate a fresh JWT token for API observation**

Run:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/decentralized-memory && \
node -e "
const jwt = require('jsonwebtoken');
const token = jwt.sign({ userId: 1, username: 'admin' }, 'claude-ui-dev-secret-change-in-production', { expiresIn: '4h' });
console.log(token);
"
```

Save the token as `$TOKEN` for all subsequent API calls.

**Step 2: Record baseline knowledge stats**

Run:

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:3002/api/internal/knowledge/stats | python3 -m json.tool
```

Expected: `total >= 30`, `byStatus.active >= 30`. Record exact numbers.

**Step 3: Verify server log is accessible**

Run:

```bash
# Find the server log file or tail the running process
# The dev server output goes to stdout — check if we can tail it
ps aux | grep 'dev-manager\|node.*server' | grep -v grep | head -5
```

Expected: Server process visible. Identify how to tail its logs.

---

### Task 1: Create mule-run Worktree for Agent A

**Step 1: Create a new worktree branched from feature/mt-integration**

Run:

```bash
cd /Users/dingfei/Sources/mule-run && \
git worktree add .worktrees/cks-validation feature/mt-integration --detach && \
cd .worktrees/cks-validation && \
git checkout -b feature/cks-validation
```

Expected: New worktree at `/Users/dingfei/Sources/mule-run/.worktrees/cks-validation` on branch `feature/cks-validation`.

**Step 2: Verify the worktree is functional**

Run:

```bash
cd /Users/dingfei/Sources/mule-run/.worktrees/cks-validation && \
git branch --show-current && \
git log --oneline -3
```

Expected: Branch `feature/cks-validation`, top commits from `feature/mt-integration`.

---

### Task 2: Create muleteam Worktree for Agent B

**Step 1: Create a new worktree branched from feature/p0-multi-tenant**

Run:

```bash
cd /Users/dingfei/Sources/muleteam && \
git worktree add .worktrees/cks-validation .worktrees/p0-multi-tenant/HEAD --detach 2>/dev/null || \
(cd .worktrees/p0-multi-tenant && \
 git worktree add ../cks-validation -b feature/cks-validation HEAD)
```

Note: muleteam has a worktree-manager.js, but creating from a worktree branch may need manual git commands. If the above fails, try:

```bash
cd /Users/dingfei/Sources/muleteam/.worktrees/p0-multi-tenant && \
COMMIT=$(git rev-parse HEAD) && \
cd /Users/dingfei/Sources/muleteam && \
git worktree add .worktrees/cks-validation --detach $COMMIT && \
cd .worktrees/cks-validation && \
git checkout -b feature/cks-validation
```

**Step 2: Install dependencies in the new worktree**

Run:

```bash
cd /Users/dingfei/Sources/muleteam/.worktrees/cks-validation && \
npm install
```

**Step 3: Verify the worktree**

Run:

```bash
cd /Users/dingfei/Sources/muleteam/.worktrees/cks-validation && \
git branch --show-current && \
git log --oneline -3
```

Expected: Branch `feature/cks-validation`, top commits from `feature/p0-multi-tenant`.

---

### Task 3: Register Projects in CCUI

Both project worktrees need to be registered as CCUI projects so sessions can be created.

**Step 1: Add mule-run worktree as a CCUI project**

Use the `mcp__claude-code-ui__add_project` MCP tool:

```
project_path: /Users/dingfei/Sources/mule-run/.worktrees/cks-validation
```

**Step 2: Add muleteam worktree as a CCUI project**

```
project_path: /Users/dingfei/Sources/muleteam/.worktrees/cks-validation
```

**Step 3: Verify both projects appear**

Use `mcp__claude-code-ui__list_projects` and confirm both paths are listed.

---

### Task 4: P1 — Launch Agent A (mule-run) to Explore & Save Knowledge

**Step 1: Record pre-P1 knowledge stats**

Run:

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:3002/api/internal/knowledge/stats | python3 -m json.tool
```

Record `byStatus.active` count.

**Step 2: Create Agent A session in mule-run project**

Use `mcp__claude-code-ui__create_session`:

```
project_path: /Users/dingfei/Sources/mule-run/.worktrees/cks-validation
initial_message: |
  You are working in the mule-run project to explore how muleteam integrates into this platform.
  Your goal is to do technical research for implementing a memory system in muleteam later.

  As you discover important constraints and patterns, save them using the save_knowledge MCP tool
  with scope="global" so they are visible across all projects.

  Focus on these areas and save at least one knowledge entry for each:
  1. How muleteam is integrated (submodule? subtree? deployment artifact?)
  2. Deployment constraints (K8s namespace, env vars, config)
  3. Multi-tenant auth flow (SSO, JWKS, tenant routing)
  4. Worktree conventions (git wpush, pre-commit hooks, branch strategy)
  5. Database conventions shared between mule-run and muleteam

  For each save_knowledge call, use:
  - scope: "global"
  - category: one of "fact", "pattern", "decision"
  - tags: relevant keywords
  - confidence: 0.85-0.95
permission_mode: auto_safe
```

**Step 3: Wait for Agent A to complete (poll session messages)**

Use `mcp__claude-code-ui__get_session_messages` periodically to check progress.
Wait until Agent A has finished exploring and saving knowledge entries.

**Step 4: Post-P1 checkpoint — verify knowledge was saved**

Run:

```bash
# Check stats — active count should have increased by 3-5
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:3002/api/internal/knowledge/stats | python3 -m json.tool

# List recent entries to verify Agent A's saves
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3002/api/internal/knowledge?limit=10&sort=createdAt&order=desc" | \
  python3 -c "
import sys, json
data = json.load(sys.stdin)
for e in data.get('entries', []):
    print(f\"[{e['category']}] {e['content'][:80]}... tags={e.get('tags',[])}\")"
```

Expected:

- Active count increased by 3-5
- New entries have scope=global, appropriate categories and tags
- No duplicate entries (dedup worked)

**Step 5: Check server logs for save_knowledge behavior**

Look for:

- `knowledge` log entries showing successful saves
- `findSimilar` calls (dedup check) without false-positive conflicts
- No error logs

---

### Task 5: P2 — Launch Agent B (muleteam) to Design with Injected Knowledge

**Step 1: Create Agent B session in muleteam project**

Use `mcp__claude-code-ui__create_session`:

```
project_path: /Users/dingfei/Sources/muleteam/.worktrees/cks-validation
initial_message: |
  You are working in the muleteam project to design a memory system for agent collaboration.
  Please reference any context information you have (check your system prompt for shared knowledge)
  and design a shared memory solution suitable for muleteam.

  Consider:
  1. muleteam's git-backed storage characteristics
  2. Multi-tenant isolation requirements
  3. Initial data model and API design
  4. How this integrates with the existing mule-run platform

  If you have shared knowledge available, explicitly mention which pieces you are referencing.
permission_mode: auto_safe
```

**Step 2: Check server logs for knowledge injection**

Immediately after session creation, check logs for:

```
knowledge-injection: extractKeywords → should show keywords from the task description
knowledge-injection: FTS keyword matching → should show matched entries
knowledge-injection: found entries → should show count and IDs
```

**Step 3: Wait for Agent B response and analyze**

Use `mcp__claude-code-ui__get_session_messages` to read Agent B's response.

Verify:

- [ ] Agent B's response references knowledge from Agent A (e.g., mentions integration method, auth flow)
- [ ] The references are accurate (not hallucinated)
- [ ] The design accounts for constraints that Agent A discovered

**Step 4: Post-P2 checkpoint — verify injection via API**

Run:

```bash
# FTS query with keywords Agent B's task would have generated
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3002/api/internal/knowledge?q=muleteam+memory+system+agent" | \
  python3 -c "
import sys, json
data = json.load(sys.stdin)
print(f\"FTS results: {len(data.get('entries', []))} entries\")
for e in data.get('entries', []):
    print(f\"  [{e['category']}] {e['content'][:60]}...\")"
```

Expected: FTS returns Agent A's entries that are relevant to "memory system" / "muleteam".

---

### Task 6: P3 — Test Layer C Behavior Hints

**Step 1: Send follow-up message to Agent B's session**

Use `mcp__claude-code-ui__send_message`:

```
project_path: /Users/dingfei/Sources/muleteam/.worktrees/cks-validation
session_id: <Agent B's session ID from Task 5>
message: |
  How should muleteam's file upload feature (OSS integration) handle multi-tenant scenarios?
  Should each tenant get an independent bucket or share a bucket with prefix isolation?

  Check if there is any existing knowledge about file upload patterns or OSS integration.
```

**Step 2: Monitor server logs for query_knowledge MCP call**

Watch for:

- Agent calling `query_knowledge` tool with OSS/storage/upload keywords
- MCP tool execution log showing the query parameters and results
- Whether results include the pre-seeded entry about "File uploads through presigned URL flow"

**Step 3: Read Agent B's response**

Use `mcp__claude-code-ui__get_session_messages` to check:

- [ ] Agent B called `query_knowledge` (visible as a tool use in the conversation)
- [ ] The query returned relevant results about file uploads
- [ ] Agent B incorporated the knowledge into its answer
- [ ] If no relevant knowledge found, Agent B acknowledged the gap

---

### Task 7: P4 — Collect Metrics & Produce Scorecard

**Step 1: Collect final knowledge stats**

Run:

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:3002/api/internal/knowledge/stats | python3 -m json.tool
```

**Step 2: Review all server logs and fill scorecard**

Compile results into a scorecard:

```markdown
| Metric                   | Target              | Actual | Status |
| ------------------------ | ------------------- | ------ | ------ |
| Write success rate       | 100%                |        |        |
| Dedup precision          | No false positives  |        |        |
| Injection hit rate       | >= 60% relevant     |        |        |
| Layer C trigger rate     | >= 1 proactive call |        |        |
| Injection latency        | < 200ms             |        |        |
| Cross-project visibility | All global visible  |        |        |
```

**Step 3: Determine overall verdict**

- **GREEN**: All metrics meet target → CKS ready for production use
- **YELLOW**: Some metrics miss → document specific issues, plan fixes
- **RED**: Fundamental failures → identify root causes, plan redesign

**Step 4: Commit scorecard**

Save results to `docs/plans/2026-04-08-cks-validation-results.md` and commit.

---

### Task 8: Cleanup

**Step 1: Remove test worktrees (if not continuing with real work)**

```bash
# mule-run worktree
cd /Users/dingfei/Sources/mule-run && git worktree remove .worktrees/cks-validation

# muleteam worktree
cd /Users/dingfei/Sources/muleteam && git worktree remove .worktrees/cks-validation
```

Only run cleanup if the validation is complete and we're not continuing with actual implementation.
If CKS scored GREEN and we want to continue real work, keep the worktrees.
