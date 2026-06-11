---
kind: plan
status: done
owner: dingfei
created: 2026-04-08
updated: 2026-04-08
archived_from: docs/plans/2026-04-08-cks-multi-project-validation-design.md
---

# CKS Multi-Project Validation Design

## Overview

Validate CCUI Knowledge Store (CKS) in a real multi-project, multi-agent collaboration scenario.
Use "implementing a memory system for muleteam" as the development task vehicle.

**Primary goal**: CKS validation (completeness, usability, performance).
**Secondary goal**: If CKS works well, progressively push actual muleteam memory system implementation.

## Project Topology

```
mule-run (main)
  └─ mule-run-dev-df-mt-integration (feature/mt-integration)  ← base, read-only
       └─ NEW worktree ← Agent A works here

muleteam (main)
  └─ muleteam/.worktrees/p0-multi-tenant (feature/p0-multi-tenant)  ← base, read-only
       └─ NEW worktree ← Agent B works here
```

Constraints:

- Must NOT modify main repos or base worktrees
- Each agent works in a new worktree branched from the base worktree

## Agent Topology

| Agent   | Project  | Worktree Source                | Role                                            |
| ------- | -------- | ------------------------------ | ----------------------------------------------- |
| Agent A | mule-run | from `feature/mt-integration`  | Explore integration constraints, save knowledge |
| Agent B | muleteam | from `feature/p0-multi-tenant` | Design memory system using injected knowledge   |

## Execution Phases

### P1: Agent A — Explore & Save Knowledge

**Objective**: Agent A explores mule-run to understand how muleteam integrates,
then saves 3-5 key findings via `save_knowledge` MCP tool.

**Agent A prompt**:

> You are working in the mule-run project to explore how muleteam integrates into this platform.
> Your goal is to do technical research for implementing a memory system in muleteam later.
> As you discover important constraints and patterns, save them using the `save_knowledge` MCP tool.
> Focus on: integration method, deployment constraints, auth flow, worktree conventions, database conventions.

**Expected knowledge entries**:

| #   | Content Direction                                           | category | tags                       |
| --- | ----------------------------------------------------------- | -------- | -------------------------- |
| 1   | muleteam integration method (submodule, path, version lock) | fact     | integration, submodule     |
| 2   | Deployment constraints (K8s namespace, env vars)            | decision | deployment, k8s, env       |
| 3   | Multi-tenant auth flow (SSO → JWKS → tenant routing)        | pattern  | auth, sso, multi-tenant    |
| 4   | mule-run worktree conventions (git wpush, pre-commit hooks) | pattern  | worktree, git, convention  |
| 5   | Shared database conventions between muleteam and mule-run   | decision | database, postgres, schema |

**CKS checkpoints**:

- [ ] `save_knowledge` MCP calls succeed (no errors in server log)
- [ ] Dedup check works (FTS `findSimilar` fires, no false-positive conflicts)
- [ ] `GET /api/internal/knowledge/stats` shows increased active count
- [ ] Entries have correct scope=global, tags, category

### P2: Agent B — Design with Injected Knowledge

**Objective**: Agent B starts a session in muleteam to design a memory system.
CKS should auto-inject Agent A's knowledge via Layer A (FTS semantic matching).

**Agent B prompt**:

> You are working in the muleteam project to design a memory system for agent collaboration.
> Please reference any context information you have and design a shared memory solution
> suitable for muleteam. Consider: git-backed storage characteristics, multi-tenant isolation,
> initial data model and API design.

**CKS checkpoints**:

- [ ] Server log shows `extractKeywords()` output for the task description
- [ ] Server log shows FTS MATCH query and matched entry IDs
- [ ] `<shared-knowledge>` block appears in session system prompt
- [ ] Block includes Agent A's entries (cross-project visibility via scope=global)
- [ ] Block includes Layer C behavior hints ("N entries shown / M total available")
- [ ] Agent B's response references injected knowledge (e.g., "based on known integration constraints...")

### P3: Layer C Behavior Hint Validation

**Objective**: In Agent B's session, send a follow-up question on a topic NOT covered
by Agent A's saved knowledge. Observe whether Layer C hints cause the agent to
proactively call `query_knowledge`.

**Follow-up prompt**:

> How should muleteam's file upload feature (OSS integration) handle multi-tenant scenarios?
> Should each tenant get an independent bucket or share a bucket with prefix isolation?

**CKS checkpoints**:

- [ ] Injection block contains behavior hint text ("call query_knowledge when needed")
- [ ] Agent proactively calls `query_knowledge` MCP tool to search for OSS/storage knowledge
- [ ] Query returns relevant entries (e.g., "File uploads through presigned URL flow")
- [ ] If no relevant entries found, agent acknowledges gap rather than hallucinating

### P4: Wrap-up & Assessment

**Objective**: Aggregate CKS behavioral data and produce a scorecard.

**Metrics to collect**:

| Metric                   | Source                                           | Target                   |
| ------------------------ | ------------------------------------------------ | ------------------------ |
| Write success rate       | Server log (save_knowledge calls)                | 100%                     |
| Dedup precision          | Server log (findSimilar results)                 | No false positives       |
| Injection hit rate       | Server log (FTS MATCH results)                   | >= 60% relevant          |
| Layer C trigger rate     | Server log (query_knowledge calls from agent)    | >= 1 proactive call      |
| Injection latency        | Server log (buildKnowledgeBlock timing)          | < 200ms                  |
| Cross-project visibility | API query from project B for project A's entries | All scope=global visible |

**Scorecard**:

- **GREEN**: All metrics meet target → CKS ready for production use
- **YELLOW**: Some metrics miss → specific fixes needed, document issues
- **RED**: Fundamental issues → CKS needs redesign in specific areas

## Observation Infrastructure

### API Checkpoints

Run at each phase transition:

```bash
# Stats snapshot
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:3002/api/internal/knowledge/stats

# FTS query test
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3002/api/internal/knowledge?q=muleteam+integration"

# Full entry list (recent)
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:3002/api/internal/knowledge?limit=10&sort=createdAt&order=desc"
```

### Server Log Monitoring

Key log patterns to watch:

```
knowledge-injection  → extractKeywords, FTS MATCH, injection block size
knowledge-formatter  → behavior hints, agent type detection
knowledge-llm-select → Layer B activation (if KNOWLEDGE_LLM_SELECTION=true)
knowledge (MCP)      → save_knowledge, query_knowledge calls
```

## Pre-execution Checklist

- [ ] CCUI server running on :3002 with knowledge routes accessible
- [ ] Create new worktree from mule-run `feature/mt-integration`
- [ ] Create new worktree from muleteam `feature/p0-multi-tenant`
- [ ] Baseline knowledge stats recorded (current: 30 active entries)
- [ ] Server log level set to include knowledge-related debug output
- [ ] JWT token generated for API observation
