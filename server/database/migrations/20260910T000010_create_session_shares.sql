-- Session Share (spec docs/specs/session-share.md §4)
-- 主人可对任意 app_session 生成免登公开分享链接.
-- UNIQUE(app_session_id): 单 token per session (Q7).
-- Lifecycle: expires_at + revoked_at 双兜底, 惰性过期 (Q1/Q9).
--
-- migrationRunner (P1-1) idempotent via schema_version ledger.
-- fresh DB 顺序: init.sql 先 → 本 migration `IF NOT EXISTS` no-op.
CREATE TABLE IF NOT EXISTS session_shares (
    share_token       TEXT PRIMARY KEY,
    app_session_id    TEXT NOT NULL UNIQUE
                       REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
    created_by        TEXT NOT NULL,
    created_at        INTEGER NOT NULL,
    expires_at        INTEGER NOT NULL,
    revoked_at        INTEGER
);

CREATE INDEX IF NOT EXISTS idx_session_shares_app_session_id
    ON session_shares(app_session_id);
