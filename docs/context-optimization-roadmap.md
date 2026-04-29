# Context Optimization — Implementation Roadmap

Phased execution plan for Track B (tool result size optimization) with measurement gates.

---

## Implementation Phases

### Phase 0: Measurement Foundation (1-2 days)

- [ ] Extend turn_metrics schema (add byte tracking columns)
- [ ] Update context-tracking.ts to capture tool result sizes
- [ ] Run 3-day baseline collection
- [ ] Add context_management_events table
- [ ] Create baseline snapshot script

### Phase 1: Layer 2 — Model Guidance (Quick Win, 0.5 day)

- [ ] Add code_intelligence preference to session system prompt
- [ ] Modify AI Master template to emphasize outline-first reading
- [ ] Measure: compare Read call frequency and size before/after

### Phase 2: Layer 0 — Client-Side Microcompact (Done)

- [x] ~~Test if `extraArgs` can pass context_management config~~ (blocked: USER_TYPE=ant gate)
- [x] Implemented client-side microcompact via cli.js patch (`scripts/ccui-qc.mjs`)
- [x] Page-out: tool results written to `.claude-code-ui/tool-results/{tool_use_id}.txt` before clearing
- [x] LLM can Read paged-out files to recover full content when needed
- [x] Configurable via `CCUI_PATCHED_TOOL_USE_CLEAN_*` env vars

### Phase 3: Layer 1 — PostToolUse Hook (Done)

- [x] Implement PostToolUse hook for MCP tool result truncation (`server/claude-sdk/post-tool-truncation.ts`)
- [x] Smart truncation: JSON arrays (keep first N + count), objects (preserve structure), text (head + tail lines)
- [x] Page-out: full results stored to disk, truncated output includes file path reference
- [x] `additionalContext` notifies LLM of truncation + how to access full result
- [x] Configure: threshold via `CCUI_POST_TOOL_USE_TRUNCATE_THRESHOLD` (default 20KB)
- [x] Unit tests: 19 tests covering all truncation strategies
- [ ] Measure: MCP result size reduction, model behavior changes

### Phase 4: Dashboard + Comparison (1 day)

- [ ] Add tool result size distribution chart
- [ ] Add context management events panel
- [ ] Implement before/after comparison API
- [ ] Experiment selector UI

### Phase 5: Layer 3 — MCP Result Audit (1 day)

- [ ] Audit all 49 CCUI MCP tool response sizes
- [ ] Identify verbose tools (>2KB typical response)
- [ ] Optimize: trim unnecessary fields, add summary modes
- [ ] Measure: per-tool response size reduction

---

## Success Criteria

| Metric                  | Baseline (Current) | Target                               |
| ----------------------- | ------------------ | ------------------------------------ |
| Avg compactions/session | 2.2                | < 1.5                                |
| Avg input tokens/turn   | 97.7K              | < 75K                                |
| Cache hit rate          | 47.6%              | > 55%                                |
| CCUI 起步价             | 28.3%              | < 22%                                |
| Avg Read result size    | 4.1 KB             | < 2.5 KB (effective, after clearing) |

---

## Dependencies

- **Phase 0** has no dependencies — start immediately
- **Phase 1** requires no code changes to SDK — can run in parallel with Phase 0
- **Phase 2** depends on Phase 0 (need metrics to measure impact)
- **Phase 3** is a fallback if Phase 2 is blocked by SDK limitations
- **Phase 4** depends on Phase 0 (needs new metrics tables)
- **Phase 5** can run in parallel with any phase

```mermaid
%%{init: {'theme': 'dark'}}%%
graph LR
    P0["Phase 0: Metrics"] --> P2["Phase 2: clear_tool_uses"]
    P0 --> P4["Phase 4: Dashboard"]
    P1["Phase 1: Model Guidance"] -.->|"parallel"| P0
    P2 -->|"if blocked"| P3["Phase 3: PostToolUse Hook"]
    P5["Phase 5: MCP Audit"] -.->|"parallel"| P0
```
