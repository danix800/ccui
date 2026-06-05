# Inbox toast severity gate + suppression [vc-21]

## Setup

- Login as `test` / `test1234`.
- Open page at `/` (NOT `/inbox`).

## Steps — severity gate

- When the backend inserts a triage row with severity `low`.
- Then NO toast `[data-testid="inbox-toast"]` is rendered (low is below the gate).
- When the backend inserts a triage row with severity `medium`.
- Then a toast appears within 2s with text matching the row's summary.
- And the toast disappears after ~4s.

## Steps — suppression while on /inbox

- Given I navigate to `/inbox`.
- When the backend inserts a triage row with severity `high`.
- Then NO toast appears (vc-15 — suppress while on `/inbox`).
- And the row appears in `[data-testid="inbox-active"]`.

## Steps — click-navigate

- Given I am on `/` and a toast for row `<id>` is visible.
- When I click `[data-testid="inbox-toast"]`.
- Then the page navigates to `/inbox` and `[data-testid="inbox-row-<id>"]` is in viewport.

## Selectors

- Toast: `[data-testid="inbox-toast"]`
- Active list: `[data-testid="inbox-active"]`
- Row: `[data-testid="inbox-row-<id>"]`
