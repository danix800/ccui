---
kind: plan
status: done
owner: dingfei
created: 2026-04-11
updated: 2026-04-11
archived_from: docs/plans/2026-04-11-fts-injection-tests-design.md
---

# FTS Injection Precision — Test Design

**Date**: 2026-04-11
**Status**: Approved
**Branch**: feature/decentralized-memory

## Problem

The FTS injection precision improvement (IDF keyword filtering, multi-keyword hit count, BM25 threshold tuning) was implemented but lacks automated tests. Before merging to main, we need unit and integration tests to verify these filter stages work correctly and prevent false-positive regression.

## Test Scope

Extend existing `server/__tests__/knowledge-injection-e2e.test.ts` with a new S-10 series (8 test cases). This file already has in-memory SQLite, FTS5 triggers, seed helpers, and mock infrastructure.

## Test Cases

### P0: IDF Keyword Filtering (Lines 294-346 of knowledge-injection.ts)

**S-10a: High-DF keyword removal**

- Setup: 10 entries, 8 contain "消息" in different contexts (OOM, recursion, performance, etc.)
- Context: "消息提取考古" → keywords: ["消息", "提取", "考古"]
- Assert: "消息" removed (DF=8/10=80% > 50%), "提取" and "考古" kept
- Verification: injected entries should NOT include OOM/recursion/performance entries that only matched via "消息"

**S-10b: Floor guarantee (≥2 keywords preserved)**

- Setup: 10 entries, all keywords have DF > 50%
- Context produces 4 keywords, all high-DF
- Assert: exactly 2 keywords retained (the 2 with lowest DF)

**S-10c: Small corpus bypass (< 4 entries)**

- Setup: only 3 entries total
- Assert: IDF filtering skipped entirely, all keywords used in FTS query

### P1: Multi-Keyword Hit Count Filter (Lines 380-397)

**S-10d: ≤3 keywords → minHits=1**

- Setup: entries with varying keyword coverage
- Context produces 3 keywords
- Assert: entry matching just 1 keyword survives filter

**S-10e: ≥6 keywords → minHits=3**

- Setup: entries with 1-2 keyword matches + entries with 3+ matches
- Context produces 6 keywords
- Assert: entries with <3 keyword hits filtered out, entries with ≥3 kept

**S-10f: Original false-positive reproduction**

- Setup: reproduce the exact bug scenario:
  - 3 gotcha entries: OOM recursion (contains "消息"), memory leak (contains "消息"), performance (contains "消息")
  - 1 pattern entry: archaeology extraction workflow (contains "知识", "提取", "保存")
- Context: archaeology extraction task prompt (6+ keywords including "知识", "消息", "保存", "提取")
- Assert: OOM/memory/performance entries **not** injected, archaeology entry **is** injected

### P2: BM25 Threshold Enforcement (Lines 417-463)

**S-10g: Category-specific thresholds**

- Setup: entries in different categories with controlled BM25 scores
- Assert:
  - gotcha with score 0.4 → filtered (threshold 0.5)
  - gotcha with score 0.6 → kept
  - pattern with score 2.5 → filtered (threshold 3.0)
  - pattern with score 3.5 → kept

**S-10h: Environment variable override**

- Setup: set `KNOWLEDGE_THRESHOLD_pattern=1.0` in process.env
- Assert: pattern entry with score 2.0 now passes (threshold lowered from 3.0 to 1.0)
- Teardown: restore original env

## Test Infrastructure

### Seed Helpers (New)

```typescript
// Seed entries that all contain a common Chinese word
function seedHighDFEntries(commonWord: string, count: number): void;

// Seed the exact false-positive scenario from production
function seedFalsePositiveScenario(): {
  oomEntryId: string;
  workflowEntryId: string;
};
```

### Assertion Helpers

```typescript
// Check that specific entry IDs are/aren't in the injected result
function assertInjected(result: KnowledgeBlockResult, expectedIds: string[]): void;
function assertNotInjected(result: KnowledgeBlockResult, excludedIds: string[]): void;
```

### Mock Requirements

- Same as existing S-03/S-09: mock connection, logger, project-identity
- `getDocFrequencies()` should use actual in-memory FTS5 (not mocked) for realistic IDF testing
- `getThreshold()` tested with both default values and env var override

## Files to Modify

| File                                               | Change                                              |
| -------------------------------------------------- | --------------------------------------------------- |
| `server/__tests__/knowledge-injection-e2e.test.ts` | Add S-10a~S-10h test cases + seed/assertion helpers |

## Verification

```bash
npm test -- knowledge-injection-e2e
npm run check
```
