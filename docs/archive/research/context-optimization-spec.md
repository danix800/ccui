---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-28
updated: 2026-04-30
archived_from: docs/context-optimization-spec.md
---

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

## Track A: MCP Dynamic Tool Loading — ✅ COMPLETED

### Current State (Post-Implementation)

- 56 independent MCP tools → **1 `ccui_action(action, params)` facade tool**
- MCP server split into 7 modules: `session_tools`, `knowledge_tools`, `archaeology_tools`, `code_intelligence_tools`, `harness_tools`, `notebook`, `media`
- Dynamic docstring: `_build_docstring(high_freq)` pure function generates tool description at startup
- Usage-based ranking: `action_call_log` DB table records every call; top-N high-frequency actions get full signatures in docstring

### Final Design: Pure Facade Pattern

```python
@mcp.tool()
async def ccui_action(action: str, params: dict = {}) -> str:
    """
    [Dynamic docstring generated at startup]

    Top-N high-frequency actions listed with full parameter signatures.
    Remaining actions listed as compact name-only table.
    """
    handler = _ACTIONS.get(action)
    if not handler:
        return f"Unknown action: {action}. Available: {sorted(_ACTIONS)}"
    return await handler(**params)
```

All 56 actions are registered in `_ACTIONS` dict across the 7 modules. The facade dispatches by name.

### Abandoned Approaches

Two earlier approaches were implemented then reverted (commit `74673745`):

1. **P0: Role-based tool filtering** — Injected different tool subsets per session role (Planner/Generator/Evaluator). Abandoned because it added complexity without sufficient benefit; the facade approach achieves similar token savings more simply.

2. **P1: Facade + `notifications/tools/list_changed` lazy expansion** — First call to facade would dynamically register full tool group via `list_changed` notification. Abandoned because the pure facade pattern proved sufficient and simpler.

### Expected Savings

| Scenario    | Before                        | After                      | Saved       |
| ----------- | ----------------------------- | -------------------------- | ----------- |
| Any session | 56 tools / ~12K tokens schema | 1 tool / dynamic docstring | **~80-90%** |

起步价: 28.3% → significantly reduced (approaching CLI's 18.1%)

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

### Detailed Design

#### Key Discovery: API-Native `clear_tool_uses_20250919`

The Anthropic API provides a zero-cost server-side mechanism for clearing old tool results:

```typescript
context_management: {
  edits: [
    {
      type: 'clear_tool_uses_20250919',
      trigger: { type: 'input_tokens', value: 100000 }, // When context exceeds this
      keep: { type: 'tool_uses', value: 3 }, // Keep last N tool results
      exclude_tools: ['Read'], // Never clear specific tools
      clear_at_least: { type: 'input_tokens', value: 5000 }, // Minimum tokens to free
      clear_tool_inputs: true, // Also clear tool_input blocks
    },
  ];
}
```

Effect: Replaces old `tool_result` content with `[cleared to save context]`, preserving `tool_use` blocks so model knows calls happened. Zero inference cost.

**Current State**: Neither Claude Code CLI nor Agent SDK enables this feature. CLI only uses `clear_thinking_20251015` (keep: "all"). SDK Options type has NO `context_management` field.

**Extension Points Found**:

1. `PostToolUse` hook — SDK supports transforming results via `updatedMCPToolOutput` (MCP tools only)
2. `extraArgs` in Options — can pass arbitrary CLI flags
3. CLI internal: builds `context_management.edits` array but only populates clear_thinking

#### Industry Research

| Approach            | Source                                  | Effectiveness                                              |
| ------------------- | --------------------------------------- | ---------------------------------------------------------- |
| Observation Masking | JetBrains Research (SWE-bench Verified) | -52% cost, +2.6% accuracy                                  |
| Cascading Pruning   | Atlassian Rovo Dev                      | Tool output → tool input → assistant response, tiered      |
| Dual-phase Pruning  | OpenCode (sst)                          | 40K protection threshold, prune first, compact as fallback |
| clear_tool_uses     | Anthropic API native                    | Zero inference cost, configurable trigger/keep/exclude     |

JetBrains key finding: observation masking (replace old outputs with placeholders, keep full reasoning chain) outperforms LLM summarization which unexpectedly extends trajectories by ~15%.

#### Layered Optimization Strategy

| Layer | Approach                             | Extension Point                      | Expected Impact                            | Complexity            |
| ----- | ------------------------------------ | ------------------------------------ | ------------------------------------------ | --------------------- |
| **0** | Enable `clear_tool_uses_20250919`    | SDK extraArgs / wait for SDK support | Highest — automatic old result reclamation | Low (if SDK supports) |
| **1** | PostToolUse Hook: smart truncation   | `Options.hooks.PostToolUse`          | High — intercept large Read results        | Medium                |
| **2** | Guide model to use code_intelligence | System prompt + tool description     | Medium — reduce large Read frequency       | Low                   |
| **3** | CCUI MCP tool result optimization    | MCP server response trimming         | Low-Medium                                 | Low                   |

#### Layer 0: `clear_tool_uses_20250919` Configuration

Proposed default config for CCUI sessions:

```typescript
{
  type: 'clear_tool_uses_20250919',
  trigger: { type: 'input_tokens', value: 120000 },  // 60% of 200K window
  keep: { type: 'tool_uses', value: 5 },              // Keep last 5 tool results
  clear_at_least: { type: 'input_tokens', value: 10000 },
  clear_tool_inputs: ['Write', 'Edit'],                // Only clear large inputs
  exclude_tools: []                                     // Don't exclude any
}
```

**Blocker**: SDK `Options` doesn't expose `context_management`. Paths forward:

1. Contribute upstream to Agent SDK to expose this
2. Use `extraArgs` if CLI accepts a flag (needs investigation)
3. Fork/patch SDK locally (last resort)

#### Layer 1: PostToolUse Hook (Immediate, No SDK Changes Needed)

```typescript
// In CCUI session creation
const options = {
  hooks: {
    PostToolUse: [
      {
        matcher: '*',
        hooks: [
          async (input) => {
            if (input.tool_name === 'Read' && typeof input.tool_response === 'string') {
              const size = input.tool_response.length;
              if (size > 20000) {
                // >20KB (~5K tokens)
                // Return outline + first/last N lines
                return {
                  hookEventName: 'PostToolUse',
                  updatedMCPToolOutput: truncateWithOutline(input.tool_response, 8000),
                };
              }
            }
            return { hookEventName: 'PostToolUse' };
          },
        ],
        timeout: 5,
      },
    ],
  },
};
```

**IMPORTANT CAVEAT**: `updatedMCPToolOutput` only works for MCP tools, NOT built-in tools (Read/Bash). For built-in tools, we need Layer 0 or Layer 2.

#### Layer 2: Model Guidance via System Prompt

Add to session system prompt:

```
When investigating code, prefer code_intelligence tools (skeleton, outline, references, search)
over full file reads. Only use Read for specific line ranges after identifying targets via
outline/search. Never read files > 500 lines without first checking their outline.
```

Also modify Read tool descriptions in system-reminder to emphasize line-range usage.

#### Layer 3: MCP Result Audit

- Audit all 49 CCUI MCP tool response sizes
- Identify verbose tools (>2KB typical response)
- Trim unnecessary fields, add summary modes where applicable

---

## Implementation Priority

| Phase  | Track | Action                                                            | Status           | Impact                      |
| ------ | ----- | ----------------------------------------------------------------- | ---------------- | --------------------------- |
| **P0** | A     | ~~Role-based tool groups for deterministic sessions~~             | **Reverted**     | ~~-68% MCP tokens~~         |
| **P1** | A     | ~~Facade tool + list_changed for regular sessions~~               | **Reverted**     | ~~-71% MCP tokens~~         |
| **—**  | A     | Pure facade pattern: single `ccui_action` + dynamic docstring     | **✅ Completed** | ~80-90% MCP token reduction |
| **P2** | B     | Audit and optimize MCP tool result sizes (L3)                     | **✅ Completed** | Medium                      |
| **P3** | B     | Read result smart truncation (requires CC SDK changes or wrapper) | Pending          | High but complex            |

---

## Industry Context

This is a recognized industry problem with active MCP specification discussions:

- [SEP-1576: Mitigating Token Bloat](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/1576) — Schema compression + tool selection
- [RFC: lazyRegistration](https://github.com/modelcontextprotocol/specification/issues/2376) — Deferred tools/list
- [#2470: Capability-Aware Tool Presentation](https://github.com/modelcontextprotocol/specification/issues/2470) — Per-tier tool schemas
- [HATEOAS hints](https://github.com/modelcontextprotocol/specification/discussions/2569) — Dynamic next-action suggestions
- [Tool bloat discussion](https://github.com/modelcontextprotocol/modelcontextprotocol/discussions/2036) — Community solutions

Our pure facade approach (single `ccui_action` with dynamic docstring) is a simpler variant — instead of dynamic tool registration via `list_changed`, all actions are permanently behind the facade with usage-ranked documentation.

---

## Data Sources

- Production Context metrics: Debug → Context tab (7-day: 87 compactions, 40 sessions)
- JSONL analysis: 133 sessions, 30.2 MB, 2026-04-22 onwards
- MCP tool inventory: 56 actions across 7 modules (server.py entry + session_tools, knowledge_tools, archaeology_tools, code_intelligence_tools, harness_tools, notebook, media)
- Baseline comparison: CLI 18.1% vs CCUI 28.3% (fresh "hello" session)
