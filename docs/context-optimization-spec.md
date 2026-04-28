# Context Optimization Technical Spec

## Problem Statement

CCUI sessions suffer from accelerated context compaction. Analysis of production data (7-day, 40 sessions) shows:

- Average input/turn: **97.7K tokens** (~49% of 200K window)
- 87 compactions across 40 sessions (avg 2.2/session)
- CCUI "起步价" is **28.3%** vs CLI's **18.1%** (delta: +10.2% = ~20K tokens)

### Root Cause Breakdown

| Source                        | Share of Total Context | Nature                            |
| ----------------------------- | ---------------------- | --------------------------------- |
| **Tool results (Read/Bash)**  | **~59%**               | Dynamic, grows with conversation  |
| Tool call inputs (Write/Edit) | ~23%                   | Dynamic                           |
| Thinking (extended)           | ~7%                    | Output only, not in input context |
| Assistant reply text          | ~4%                    | Dynamic                           |
| System prompt / injections    | ~3.4%                  | Fixed per turn                    |
| User input                    | ~3.3%                  | Dynamic                           |
| Session Knowledge             | ~1%                    | Cumulative, low impact            |

**Two independent optimization tracks:**

1. **Track A**: MCP tool injection reduction (fixed overhead: ~10% window)
2. **Track B**: Tool result size control (dynamic overhead: ~59% of context)

---

## Track A: MCP Dynamic Tool Loading

### Current State

- 49 CCUI MCP tools injected into **every** session regardless of role
- ~12K tokens of fixed overhead per session
- MCP `tools/list` is static — returns all tools at session creation, immutable for session lifetime

### Proposed: Facade + `notifications/tools/list_changed`

#### Architecture

```
Session Creation
├── Always inject: CORE (5) + DEV (5) + 1 Facade tool = 11 tools (~3,400 tokens)
├── Deterministic sessions (create_generator/create_evaluator):
│   → Inject CORE + DEV + role-specific tools directly (no facade needed)
└── Regular dev sessions:
    → Facade tool catalog lists available tool groups
    → First call to facade triggers group expansion via list_changed
```

#### Role-Based Tool Groups

| Group         | Tools                                                              | Tokens | When                         |
| ------------- | ------------------------------------------------------------------ | ------ | ---------------------------- |
| **CORE**      | save/query/get_knowledge, reinforce_knowledge, send_message        | ~1,633 | Always                       |
| **DEV**       | code*intelligence*\* (5 tools)                                     | ~1,256 | Always                       |
| **PLANNER**   | session mgmt + harness + PGE (23 tools)                            | ~5,548 | On demand / Planner sessions |
| **GENERATOR** | update_feature, submit_completion, get_feature_list/stats          | ~888   | Generator sessions only      |
| **EVALUATOR** | submit_evaluation, get_report, get_feature_list/stats              | ~863   | Evaluator sessions only      |
| **ADMIN**     | archaeology, delete\_\*, knowledge admin, observability (14 tools) | ~2,763 | On demand (rare)             |

#### Facade Tool Design

```python
@mcp.tool()
async def ccui_action(action: str, params: dict = {}) -> str:
    """
    Execute a CCUI action not in the current tool set.
    On first use of a group, full tools are dynamically registered.

    Available action groups:
      planner: create_session, abort_session, get_session_messages, list_sessions,
               create_feature_list, create_generator, create_evaluator, ...
      admin:   cleanup_knowledge, delete_*, archaeology_*, knowledge_metrics, ...

    Call with action name and params dict. Example:
      ccui_action(action="create_session", params={"project_path": "/...", "initial_message": "..."})
    """
```

#### Dynamic Expansion Flow

```
1. Model calls ccui_action(action="create_session", params={...})
2. MCP server:
   a. Identifies action belongs to PLANNER group
   b. Executes the action (returns result)
   c. Registers PLANNER group tools with FastMCP
   d. Sends notifications/tools/list_changed
3. Claude Code SDK re-fetches tools/list
4. Subsequent calls use native create_session(...) with full schema
```

#### SDK Support

Confirmed: `@modelcontextprotocol/sdk@1.29.0` fully supports `notifications/tools/list_changed`:

- `_setupListChangedHandlers()` auto-registers handlers after initialize
- When notification arrives, SDK calls `listTools()` automatically
- Supports `autoRefresh` (default true) and `debounceMs`

Server must declare `capabilities.tools.listChanged = true` during initialize.

#### Expected Savings

| Session Type | Current                  | After                   | Saved    |
| ------------ | ------------------------ | ----------------------- | -------- |
| Regular dev  | 49 tools / ~11.7K tokens | 11 tools / ~3.4K tokens | **-71%** |
| Generator    | 49 tools / ~11.7K tokens | 14 tools / ~3.8K tokens | **-68%** |
| Evaluator    | 49 tools / ~11.7K tokens | 14 tools / ~3.8K tokens | **-68%** |
| Planner      | 49 tools / ~11.7K tokens | 33 tools / ~8.4K tokens | **-28%** |

起步价: 28.3% → ~20% (approaching CLI's 18.1%)

---

## Track B: Tool Result Size Optimization

### Problem

Tool results (especially Read and Bash) are the **dominant context consumer** at ~59% of total context.

Production data from JSONL analysis (133 sessions, 30.2 MB total):

| Tool          | Share of Tool Results | Avg Size | Max Size  | Call Count |
| ------------- | --------------------- | -------- | --------- | ---------- |
| **Read**      | **48.7%** (8.7 MB)    | 4.1 KB   | **91 KB** | 2,171      |
| Bash/Other    | 40.9% (7.3 MB)        | 0.9 KB   | 31 KB     | 8,087      |
| MCP results   | 5.5% (1.0 MB)         | 1.0 KB   | 16 KB     | 1,008      |
| Agent results | 4.7% (857 KB)         | 9.9 KB   | 25 KB     | 87         |
| Grep          | 0.1% (26 KB)          | 0.1 KB   | 8.6 KB    | 231        |

### Key Insight

A single `Read` of a large file (91 KB) = **~23,000 tokens** = the same as **300 SK blocks** or **8 full MCP tool schemas**. This is the real driver of compaction acceleration.

### Potential Optimizations (to be designed)

1. **Read result truncation with smart summarization**
   - Files > N KB: return outline/structure + first/last sections
   - Let model request specific line ranges instead of full file

2. **Bash result capping**
   - Truncate stdout/stderr beyond N chars with "... (truncated, N more chars)"
   - Already partially implemented by Claude Code itself

3. **Tool result compaction on context pressure**
   - When approaching context limit, compress older tool results
   - Replace full file contents with "File X was read (4.2KB, 120 lines)"
   - Preserve recent results, summarize older ones

4. **MCP result size guidelines**
   - CCUI MCP tools should return concise results
   - Audit current response sizes and trim verbose outputs

---

## Implementation Priority

| Phase  | Track | Action                                                                  | Impact                             |
| ------ | ----- | ----------------------------------------------------------------------- | ---------------------------------- |
| **P0** | A     | Role-based tool groups for deterministic sessions (Generator/Evaluator) | -68% MCP tokens for child sessions |
| **P1** | A     | Facade tool + list_changed for regular sessions                         | -71% MCP tokens for dev sessions   |
| **P2** | B     | Audit and optimize MCP tool result sizes                                | Medium                             |
| **P3** | B     | Read result smart truncation (requires CC SDK changes or wrapper)       | High but complex                   |

---

## Industry Context

This is a recognized industry problem with active MCP specification discussions:

- [SEP-1576: Mitigating Token Bloat](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/1576) — Schema compression + tool selection
- [RFC: lazyRegistration](https://github.com/modelcontextprotocol/specification/issues/2376) — Deferred tools/list
- [#2470: Capability-Aware Tool Presentation](https://github.com/modelcontextprotocol/specification/issues/2470) — Per-tier tool schemas
- [HATEOAS hints](https://github.com/modelcontextprotocol/specification/discussions/2569) — Dynamic next-action suggestions
- [Tool bloat discussion](https://github.com/modelcontextprotocol/modelcontextprotocol/discussions/2036) — Community solutions

Our Facade + `list_changed` approach combines Tool Groups (most common) with Dynamic Loading, going beyond static grouping to handle the "fuzzy need" case in regular dev sessions.

---

## Data Sources

- Production Context metrics: Debug → Context tab (7-day: 87 compactions, 40 sessions)
- JSONL analysis: 133 sessions, 30.2 MB, 2026-04-22 onwards
- MCP tool inventory: server.py (29 tools) + harness_tools.py (20 tools) = 49 tools
- Baseline comparison: CLI 18.1% vs CCUI 28.3% (fresh "hello" session)
