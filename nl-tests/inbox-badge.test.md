# Inbox sidebar badge reflects unread_count [vc-19]

## Setup

- Login as `test` / `test1234`.
- Backend seed (via dev hook or direct SQL): insert one `master_messages` row whose `message_type LIKE 'triage:%'`, `metadata->>'recommended_action' = 'pause'`, `status = 'pending'`, `target_user_id = <test user id>`.

## Steps

- Given I am authenticated and on `/` (any non-`/inbox` route).
- Then the sidebar control `[data-testid="inbox-sidebar-entry"]` displays a badge with text `1`.
- When I click the entry to navigate to `/inbox`.
- Then the badge disappears within 2s (POST `/api/inbox/mark-seen` cleared `users.inbox_last_visited_at`).
- When I navigate back to `/` and the seed inserts a second triage row.
- Then within 2s the badge re-appears showing `1` (only the newly inserted row is unread).

## Selectors

- Sidebar entry: `[data-testid="inbox-sidebar-entry"]`
- Badge: `[data-testid="inbox-sidebar-entry"] span:has-text(/^\d+\+?$/)`
