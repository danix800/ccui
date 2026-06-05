# Inbox row expand + Handle/Dismiss [vc-20]

## Setup

- Login as `test` / `test1234`.
- Seed exactly one triage row with summary "build red", rationale "deps changed", next_steps `["check ci"]`.

## Steps

- Given I am on `/inbox`.
- Then I see `[data-testid="inbox-row-<id>"]` containing the summary "build red".
- When I click the row.
- Then `[data-testid="inbox-row-expanded-<id>"]` becomes visible, showing rationale + "check ci".
- When I click `[data-testid="inbox-row-action-handle-<id>"]`.
- Then within 2s the row disappears from `[data-testid="inbox-active"]`.
- When I switch to the History tab `[data-testid="inbox-tabs-history"]`.
- Then the row appears under `[data-testid="inbox-history"]` with status badge `handled`.

## Selectors

- Active list: `[data-testid="inbox-active"]`
- Row: `[data-testid="inbox-row-<id>"]`
- Expanded panel: `[data-testid="inbox-row-expanded-<id>"]`
- Handle button: `[data-testid="inbox-row-action-handle-<id>"]`
- History tab: `[data-testid="inbox-tabs-history"]`
- History list: `[data-testid="inbox-history"]`
