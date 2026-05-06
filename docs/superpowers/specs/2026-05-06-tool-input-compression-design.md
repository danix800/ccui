# Tool Input Compression — Design Spec

**Date:** 2026-05-06
**Status:** Draft
**Location:** `scripts/ccui-qc.mjs` (extends existing microcompact)

## Problem

Tool call inputs (`tool_use.input`) consume ~14.6% of total tool input tokens in long sessions. A small number of calls (0.4%, mostly Write) produce disproportionately large inputs (>2000 tokens each), totaling ~198K tokens across 147 analyzed sessions. These inputs remain in context long after their value has been consumed by the model's reasoning, wasting context window budget.

## Data Summary

| Metric                       | Value                              |
| ---------------------------- | ---------------------------------- |
| Sessions analyzed            | 147                                |
| Total tool_use calls         | 11,601                             |
| Total input tokens           | 1,355,411                          |
| Inputs > 2000t               | 49 (0.4% of calls)                 |
| Tokens in inputs > 2000t     | 198,190 (14.6% of input tokens)    |
| Write tool (dominant)        | 37 large inputs → 165,762t (83.6%) |
| Net saving after compression | ~195,740t (14.4% of tool inputs)   |

## Design

### Overview

Add a **Phase 2** to the existing `microcompact()` function in `ccui-qc.mjs`. After Phase 1 clears old tool _results_, Phase 2 clears old tool _inputs_ that exceed a size threshold. Both phases share the same trigger condition, keepRecent window, and page-out infrastructure.

### Trigger & Scope

- **When:** Same as existing microcompact — every API call, only if `compactableIds.length > triggerThreshold` (default 40)
- **What:** Any `tool_use.input` block where:
  1. The tool_use ID is NOT in `keepSet` (not among the most recent 30)
  2. The estimated token count of `JSON.stringify(input)` exceeds `inputMinTokens` (default 2000)
  3. The corresponding `tool_result` is NOT an error (only compress successful calls)
  4. The input has not already been compressed (no `_cleared` key present on the input object)

### Replacement Format

All compressed inputs are replaced with a minimal object containing a page-out reference:

```json
{
  "_cleared": "[Tool input cleared, stored at /path/.claude-code-ui/tool-results/{tool_use_id}_input.txt]"
}
```

The `input` field in the Anthropic API typed as `unknown` but practically must be a JSON object (server-side validation). Using a single-key object with a `_cleared` field preserves schema compatibility while being unambiguous to the model.

**Rationale:** File content drifts after subsequent Edits, so even Write inputs cannot reliably point to the current file system. The page-out preserves the exact snapshot at call time. The model sees the `_cleared` key and knows to look for the stored file if it needs the original input.

### Page-out Storage

- **Location:** Same directory as tool result page-outs: `.claude-code-ui/tool-results/`
- **Filename:** `{tool_use_id}_input.txt` (suffix `_input` distinguishes from result page-outs `{tool_use_id}.txt`)
- **Content:** `JSON.stringify(input, null, 2)` — the full original input object, human-readable

### Safety Guarantees

1. **JSONL transcript untouched** — only the API-bound message copy is modified
2. **keepRecent window** — the 30 most recent tool calls are never compressed (input or result)
3. **Error preservation** — if `tool_result` indicates an error, the input is kept for diagnostics
4. **Idempotency** — already-compressed inputs (detected by `[Tool input cleared` prefix) are skipped
5. **tool_use metadata preserved** — `id`, `name`, and `type` fields are never modified; only `input` is replaced

### Configuration

| Env Var                                         | Default | Description                                                |
| ----------------------------------------------- | ------- | ---------------------------------------------------------- |
| `CCUI_PATHCHED_TOOL_USE_CLEAN_INPUT_MIN_TOKENS` | 2000    | Minimum estimated token count to trigger input compression |
| `CCUI_PATHCHED_TOOL_USE_CLEAN_INPUT_ENABLED`    | `true`  | Set to `false` to disable input compression entirely       |

### Implementation Location

All changes are within `scripts/ccui-qc.mjs`. No patch script changes required — the stub already delegates to this file's default export.

### Algorithm (Pseudocode)

```javascript
// Phase 2: Tool Input Compression (after Phase 1: tool result clearing)

if (!inputEnabled) return { messages: phase1Messages };

const inputClearSet = new Set();
for (const id of compactableIds) {
  if (keepSet.has(id)) continue;
  const useBlock = toolUseMap.get(id);
  if (!useBlock) continue;
  const inputStr = JSON.stringify(useBlock.input);
  if (useBlock.input?._cleared) continue;
  if (roughTokenCountEstimation(inputStr) <= inputMinTokens) continue;
  // Check corresponding result is not an error
  const resultBlock = resultMap.get(id);
  if (resultBlock?.is_error) continue;
  inputClearSet.add(id);
}

// Apply clearing
const finalMessages = phase1Messages.map((message) => {
  if (message.type !== 'assistant') return message;
  const newContent = message.message.content.map((block) => {
    if (block.type === 'tool_use' && inputClearSet.has(block.id)) {
      const filePath = pageOutToolInput(block.id, block.input);
      const replacement = filePath
        ? { _cleared: `[Tool input cleared, stored at ${filePath}]` }
        : { _cleared: '[Tool input cleared]' };
      return { ...block, input: replacement };
    }
    return block;
  });
  return { ...message, message: { ...message.message, content: newContent } };
});
```

### Debug Logging

When `CCUI_PATHCHED_TOOL_USE_CLEAN_DEBUG` is set, log input compression stats alongside result compression:

```
[ISO] [DEBUG] [ccui-microcompact] pid=X ... inputs_cleared=N input_tokens_saved=M
  CLEAR_INPUT toolu_xxx WriteTool 5000t
```

### Interaction with Existing Features

- **Tool result page-out cleanup** (`cleanupPagedOutToolResults` in `claude-sessions.ts`): Already scans `.claude-code-ui/tool-results/` and deletes files when sessions are removed. The `_input.txt` suffix files will be cleaned up by the same glob pattern.
- **Frontend rendering** (`messageConverter.ts`): The replacement string appears in `tool_use.input` which is rendered as a collapsible JSON block. The string will render as-is — no frontend changes needed.
- **Existing microcompact guards**: The `clearToolResults` function already skips results starting with `[Old tool result content cleared`. The new input compression has its own guard checking for the `_cleared` key on the input object.

### Risks & Mitigations

| Risk                                                    | Mitigation                                                                                             |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Model loses context about what it wrote                 | Page-out file is accessible via Read; model can recover if needed                                      |
| Compressed input breaks API schema validation           | `input` replaced with a `{ _cleared: "..." }` object, preserving JSON object type requirement          |
| False positive on error detection                       | Only check `is_error` field on `tool_result` block, not content heuristics                             |
| Interaction with future Anthropic API `clear_tool_uses` | That API clears results; our Phase 2 clears inputs. They target different fields and are complementary |

### Success Metrics

- **Token savings**: Measured via existing `context-tracking.ts` infrastructure
- **Regression signal**: Monitor re-read rate (existing `analyze-reread-after-compaction.ts`) — input compression should not increase it since the reasoning chain is preserved
- **Error rate**: No increase in tool call failures or model confusion

## Files Changed

- `scripts/ccui-qc.mjs` — Add Phase 2 logic, `pageOutToolInput()` helper, input size estimation, config reading
- `scripts/ccui-qc.mjs` test coverage — New test cases for input compression

## Out of Scope

- Compressing `tool_use.input` for MCP tools (they use different message structure)
- Differential/incremental compression (future enhancement)
- Deduplication of identical tool results (separate optimization, analyzed but deferred)
