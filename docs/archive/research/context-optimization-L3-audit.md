---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-29
updated: 2026-04-30
archived_from: docs/context-optimization-L3-audit.md
---

# L3 — MCP Action Response Audit & Optimization

## Audit Date: 2026-04-29

## Methodology

Reviewed all MCP action implementations across the modular MCP server:

- `mcp-server/server.py` (entry point + core actions)
- `mcp-server/session_tools.py` (session management)
- `mcp-server/knowledge_tools.py` (knowledge CRUD + queries)
- `mcp-server/archaeology_tools.py` (session archaeology)
- `mcp-server/code_intelligence_tools.py` (code analysis)
- `mcp-server/harness_tools.py` (feature list/report management)
- `mcp-server/notebook.py` (notebook CRUD)
- `mcp-server/media.py` (image/video generation)

All 56 actions are exposed via a single `ccui_action(action, params)` facade tool.

Assessed each action's typical response payload size, format efficiency, and optimization opportunity.

---

## Tool Response Size Analysis

### High-Impact Tools (Optimized)

| Tool                                   | Issue                                                                      | Fix Applied                                          | Est. Savings                |
| -------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------- |
| `list_knowledge`                       | Used full `_fmt_knowledge_entry` (incl. content) instead of catalog format | Switched to `_fmt_knowledge_catalog_entry` + hint    | 60-80% per entry            |
| `list_projects`                        | Multi-line per project with encoded name (unused by LLM)                   | One-line format, dropped `encodedName`               | ~60%                        |
| `list_sessions`                        | Multi-line with bold markdown per session                                  | One-line compact format                              | ~50%                        |
| `get_active_sessions`                  | Multi-line per session                                                     | One-line `[status] id (key) — path` format           | ~50%                        |
| `get_notebook`                         | `indent=2` JSON with all fields                                            | Compact JSON, only `id/title/content`                | 20-40%                      |
| `get_report`                           | `indent=2` payload, no size cap                                            | Compact JSON payload, 4KB cap with truncation marker | Up to 90% for large reports |
| `get_harness_timeline`                 | Untruncated event payloads                                                 | 200-char cap per event payload                       | 50-80% for long timelines   |
| `archaeology_get_unprocessed_messages` | No default limit, 2000-char truncation                                     | Default limit=20, 1000-char truncation               | ~50%                        |
| `_fmt_knowledge_entry`                 | Always included empty `evidence: []`                                       | Only include evidence when non-empty                 | 5-10% per entry             |

### Already Efficient (No Changes Needed)

| Tool                             | Notes                                                          |
| -------------------------------- | -------------------------------------------------------------- |
| `get_session_messages`           | Already has limit=10, max_chars=1000, tool result stripping    |
| `query_knowledge`                | Already uses `_fmt_knowledge_catalog_entry`                    |
| `get_knowledge`                  | Intentionally returns full content (user explicitly requested) |
| `get_feature_list`               | One-line per item with status markers                          |
| `get_feature_stats`              | Compact counter format                                         |
| `code_intelligence_outline`      | Compact `sig // Lx-Ly [read: ...]` format                      |
| `code_intelligence_references`   | One-line `file:line (kind)` format                             |
| `code_intelligence_search`       | One-line per result with read hint                             |
| `code_intelligence_skeleton`     | Token-budget constrained by design                             |
| `code_intelligence_dependencies` | Compact arrow notation                                         |
| `estimate_scope`                 | Capped at 20 files displayed                                   |
| `knowledge_metrics`              | Well-structured report with inline counts                      |
| `list_notebooks`                 | One-line per notebook                                          |
| `validate_decomposition`         | Error/warning/info list format                                 |

### Low-Volume Tools (Not Worth Optimizing)

| Tool                         | Notes                                      |
| ---------------------------- | ------------------------------------------ |
| `create_session`             | Returns once; small confirmation message   |
| `send_message`               | Returns short status                       |
| `abort_session`              | Returns short status                       |
| `save_knowledge`             | Returns confirmation + similarity warnings |
| `link_knowledge`             | Returns confirmation                       |
| `cleanup_knowledge`          | Returns lifecycle stats                    |
| `create_feature_list`        | Returns confirmation                       |
| `update_feature`             | Returns confirmation                       |
| `submit_completion`          | Returns confirmation                       |
| `submit_evaluation`          | Returns confirmation                       |
| `archaeology_mark_processed` | Returns confirmation                       |

---

## Summary of Changes

### `mcp-server/server.py` + `mcp-server/knowledge_tools.py` + `mcp-server/session_tools.py` + `mcp-server/archaeology_tools.py`

1. **`list_knowledge`** — switched from `_fmt_knowledge_entry` to `_fmt_knowledge_catalog_entry` + added hint for `get_knowledge()` follow-up
2. **`list_projects`** — one-line format, dropped internal `encodedName`
3. **`list_sessions`** — one-line format
4. **`get_active_sessions`** — one-line format
5. **`archaeology_get_unprocessed_messages`** — default limit 20 (was None/unlimited), truncation 1000 chars (was 2000)
6. **`_fmt_knowledge_entry`** — only include `evidence` field when non-empty

### `mcp-server/harness_tools.py`

7. **`get_report`** — compact JSON payload, 4KB truncation cap
8. **`get_harness_timeline`** — 200-char cap per event payload

### `mcp-server/notebook.py`

9. **`get_notebook`** — compact JSON (no indent), stripped to essential fields only

---

## Design Principles Applied

1. **No breaking changes** — All tools return the same semantic data; only formatting/verbosity changed
2. **Follow catalog/detail pattern** — List tools return summaries; detail tools return full content
3. **Add hints for follow-up** — When truncating, tell the model how to get more data
4. **Cap unbounded output** — Every tool that could return unlimited data now has sensible defaults
5. **Compact serialization** — Remove `indent=2`, drop empty arrays, use one-line formats
