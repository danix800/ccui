---
kind: spec
status: accepted
owner: dingfei
created: 2026-04-13
updated: 2026-04-13
archived_from: docs/frontend-heap-analysis-20260413.md
---

# Frontend Heap Snapshot Analysis — 2026-04-13

## Background

Chrome tabs displaying Claude Code UI occasionally crash with **"Aw, Snap!" (Error code 5)**, which indicates the renderer process ran out of memory (OOM). To investigate, three heap snapshots were captured from Chrome DevTools:

| #   | Snapshot               | File Size | State                                                                           |
| --- | ---------------------- | --------- | ------------------------------------------------------------------------------- |
| 1   | `Heap-20260413T202448` | 290 MB    | **Baseline** — no long session loaded                                           |
| 2   | `Heap-20260413T202456` | 413 MB    | **After switching away** — loaded a long session, then navigated to a short one |
| 3   | `Heap-20260413T202502` | 492 MB    | **During long session** — actively viewing the long session                     |

Analysis was performed using `scripts/analyze-frontend-heap.mjs`, a streaming heap snapshot parser that handles files too large for `JSON.parse()`.

---

## Summary of Findings

### Overall Memory Growth

| Metric          | Baseline      | After Switch      | During Long Session |
| --------------- | ------------- | ----------------- | ------------------- |
| Total nodes     | 3,377,386     | 4,708,116 (+1.3M) | 5,729,071 (+2.4M)   |
| Total self size | 643 MB        | 885 MB (+242 MB)  | 1,200 MB (+557 MB)  |
| String objects  | 940K (487 MB) | 1.38M (672 MB)    | 1.61M (942 MB)      |

### Key Observation: Strings Dominate Everything

**Strings account for 76–79% of total heap across all three snapshots.** This is the single largest contributor to memory pressure.

| Snapshot            | String Self Size | % of Total |
| ------------------- | ---------------- | ---------- |
| Baseline            | 490 MB           | 76.2%      |
| After Switch        | 676 MB           | 76.4%      |
| During Long Session | 944 MB           | 78.7%      |

---

## Root Cause Analysis

### 1. Message Text Strings (Primary — ~455 MB growth)

The `(string)` category grew by **+455 MB** between baseline and long-session snapshots. These are the raw text contents of session messages held in React state (`sessionMessages` and `chatMessages` arrays).

**Why**: `useMessageLoader.ts` sets `MESSAGES_PER_PAGE = 10000`, effectively loading ALL messages from the API in a single request. Every message's full text content, tool use/result details, and metadata are stored as JavaScript strings in memory.

**Evidence**: +666,829 string objects between baseline and long-session snapshots.

### 2. Base64 Image Strings (Secondary — ~25 MB in baseline alone)

The "Large strings" analysis reveals multiple **2.2–2.6 MB** base64-encoded PNG images (`iVBORw0KGgo...`). These are screenshot/image attachments embedded in session messages.

- Baseline already contains **5× 2.6 MB + 5× 2.2 MB** = ~24 MB of base64 images
- Long-session snapshot contains **10× 2.6 MB** = ~26 MB of base64 images
- Each image is stored as a decoded base64 string in `chatMessages[n].base64Images`
- The same image may exist in **multiple copies** (raw API response + converted message + possible React re-render copies)

### 3. Memory NOT Released on Session Switch (+242 MB retained)

Snapshot 2 was taken **after navigating away** from the long session to a short one. The heap was **242 MB larger than baseline** despite viewing a short session. This indicates:

- Session message data from the long session was **not garbage collected**
- Possible causes: closures retaining references, WebSocket message buffers, or React state not being fully cleared

### 4. DOM/SVG Object Accumulation (Minor — ~15 MB)

SVG-related objects (icons in the message list) grow proportionally with message count:

| Object Type       | Baseline | Long Session | Growth   |
| ----------------- | -------- | ------------ | -------- |
| SVGAnimatedLength | 12,304   | 59,869       | +47,565  |
| SVGPathElement    | 3,106    | 14,507       | +11,401  |
| SVGSVGElement     | –        | 10,489       | +10,489  |
| Text (DOM nodes)  | 91,914   | 216,717      | +124,803 |

This growth is expected with `react-virtuoso` keeping a buffer of pre-rendered items (`overscan={600}`), but 124K text nodes suggest the overscan buffer may be too generous.

---

## Top Growth Categories (Baseline → Long Session)

| Category                    | Growth    | Count Δ  |
| --------------------------- | --------- | -------- |
| (string)                    | +455.2 MB | +666,829 |
| (object properties)         | +24.6 MB  | +201,394 |
| native: Text (DOM)          | +10.2 MB  | +124,803 |
| Object                      | +9.3 MB   | +272,249 |
| nd (internal V8)            | +5.6 MB   | +58,587  |
| PerformanceEventTiming      | +3.0 MB   | +12,359  |
| SVGAnimatedLength           | +2.9 MB   | +47,565  |
| PropertyArray (V8 internal) | +2.8 MB   | +143,466 |

---

## Recommendations

### P0: Reduce String Memory (target: -400 MB)

1. **Implement true data-level pagination/virtualization**: Instead of loading all 10,000 messages into memory, only keep a sliding window (e.g., 200–500 messages around the current viewport). Load more on scroll via API.
2. **Lazy-load message content**: For messages outside the viewport, store only metadata (id, timestamp, role) and fetch full content on demand.
3. **Release session data on switch**: When the user navigates away from a session, aggressively clear the message arrays in React state. Reload from API when they return.

### P1: Deduplicate/Optimize Images (target: -20 MB)

4. **Serve base64 images as blob URLs**: Convert base64 strings to `Blob` objects and create `URL.createObjectURL()` references. This moves image data out of the V8 heap into browser-native memory, which is not subject to the same per-tab limits.
5. **Lazy-load images**: Only decode/display images for messages currently in the viewport.

### P2: Reduce DOM/SVG Overhead (target: -10 MB)

6. **Reduce Virtuoso overscan**: Lower `overscan` from 600px to 200–300px to reduce pre-rendered DOM nodes.
7. **Simplify SVG icons**: The outline/sidebar appears to render many SVG icons — consider using a sprite sheet or simpler icon representations.

---

## How to Reproduce This Analysis

```bash
# Take heap snapshots in Chrome DevTools (Memory tab → Take heap snapshot)
# Then run:
node --max-old-space-size=8192 scripts/analyze-frontend-heap.mjs \
  snapshot1.heapsnapshot \
  snapshot2.heapsnapshot \
  snapshot3.heapsnapshot
```

The script uses streaming parsing to handle large snapshot files without V8 OOM. It outputs:

- Per-snapshot top-30 object categories by self size
- Large string detection (>50KB) with content preview
- Cross-snapshot comparison with growth categories
