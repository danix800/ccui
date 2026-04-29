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

- [x] Add context-efficiency guidance to session systemPrompt.append (`server/claude-sdk/core.ts`)
  - Prefer `code_intelligence_outline` over full Read for exploration
  - Use Read with `offset`/`limit` for specific sections
  - Use `code_intelligence_search` over grep/Read scanning
  - Always use pagination params (limit, max_chars) on MCP tools
  - ~70 tokens overhead per session — negligible vs. savings
- [x] Existing AGENT.md already has "prefer code_intelligence tools" guidance (reinforced, not duplicated)
- [ ] Measure: compare Read call frequency, avg Read size, and code_intelligence usage before/after
  - **Metric 1**: `Read` calls/session (baseline: 54.3 calls/session, 4.1 KB avg)
  - **Metric 2**: `code_intelligence_*` calls/session (baseline: near 0 in non-CCUI projects)
  - **Metric 3**: Avg Read result size (target: < 2.5 KB effective via offset/limit usage)
  - **Method**: Compare 7-day rolling averages from turn_metrics after deployment

### Phase 2: Layer 0 — Investigate clear_tool_uses Enablement (1 day)

- [ ] Test if `extraArgs` can pass context_management config
- [ ] If not, file upstream SDK issue for context_management Options support
- [ ] If accessible: configure and test with conservative settings
- [ ] Track: context_management_events for clearing activity

### Phase 3: Layer 1 — Per-Tool Page-Out Strategy (redesigned after revert) (2 days)

- [ ] Implement per-tool page-out: `get_notebook`/`get_report` → always page-out to disk
- [ ] Whitelist tools that pass through without truncation (e.g., `get_knowledge`)
- [ ] Extreme safety net: >50KB generic threshold for any unclassified tool
- [ ] Measure: MCP result size reduction, model behavior changes

### Phase 4: Dashboard + Comparison (1 day)

- [ ] Add tool result size distribution chart
- [ ] Add context management events panel
- [ ] Implement before/after comparison API
- [ ] Experiment selector UI

### Phase 5: Layer 3 — MCP Result Audit (1 day)

- [x] Audit all 49 CCUI MCP tool response sizes
- [x] Identify verbose tools (>2KB typical response)
- [x] Optimize: trim unnecessary fields, add summary modes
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
