"""Regression tests for harness_tools.py fl_get criteria rendering.

Bug 1: item.acceptanceCriteria stored as JSON string was iterated as a
       string, producing "Acceptance criteria (210):" (=str length) and
       one bullet per character.
Bug 2: FL.validationCriteria of Criterion objects was rendered via the
       wrong field (c.get("text")), producing "- None" for every entry.
"""

import json
import asyncio
import subprocess
from pathlib import Path
from unittest.mock import AsyncMock, patch

from harness_tools import get_tools


def make_tools():
    return get_tools(
        claude_code_ui_url="http://localhost:9999",
        get_headers=lambda: {"Authorization": "Bearer test"},
        log=lambda *a, **k: None,
    )


class FakeResponse:
    def __init__(self, status_code, data):
        self.status_code = status_code
        self._data = data
        self.text = json.dumps(data)

    def json(self):
        return self._data


def _run_fl_get(payload, **kwargs):
    tools = make_tools()
    fake_resp = FakeResponse(200, {"data": payload})

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=fake_resp)
            return await tools["fl_get"](feature_list_id="fl-test", **kwargs)

    return asyncio.run(_run())


def test_fl_validation_criteria_renders_description_not_none():
    """FL-level validationCriteria objects must render their description, not 'None'."""
    payload = {
        "id": "fl-test",
        "validationCriteria": [
            {"id": "fl-ac-1", "description": "All endpoints return 200", "type": "automated"},
            {"id": "fl-ac-2", "description": "UI loads under 2s", "type": "behavioral"},
        ],
        "items": [],
    }
    result = _run_fl_get(payload)
    assert "Validation criteria (2):" in result
    assert "All endpoints return 200" in result
    assert "UI loads under 2s" in result
    # Regression: must NOT render "None" for each criterion
    assert "- None" not in result


def test_fl_item_acceptance_criteria_json_string_is_parsed():
    """item.acceptanceCriteria stored as a JSON string must be parsed, not char-iterated."""
    criteria_objs = [
        {"id": "ac-1", "description": "Function exists"},
        {"id": "ac-2", "description": "Returns expected value"},
    ]
    payload = {
        "id": "fl-test",
        "items": [
            {
                "id": "fl-x-1",
                "name": "Add helper",
                "status": "pending",
                # Stored as JSON string (matches DB raw column behavior)
                "acceptanceCriteria": json.dumps(criteria_objs),
            }
        ],
    }
    result = _run_fl_get(payload)
    # Count must be 2 (parsed list length), NOT len(json string)
    assert "Acceptance criteria (2):" in result
    assert "Function exists" in result
    assert "Returns expected value" in result
    # Regression: must NOT iterate string into single chars
    assert "- [" not in result  # first char of JSON string
    assert "- {" not in result


def test_fl_item_acceptance_criteria_plain_string_list():
    """Plain string acceptanceCriteria (per generator.md doc) must still render."""
    payload = {
        "id": "fl-test",
        "items": [
            {
                "id": "fl-x-1",
                "name": "Add helper",
                "status": "pending",
                "acceptanceCriteria": ["Criterion A", "Criterion B"],
            }
        ],
    }
    result = _run_fl_get(payload)
    assert "Acceptance criteria (2):" in result
    assert "- Criterion A" in result
    assert "- Criterion B" in result


def test_fl_no_criteria_renders_nothing_extra():
    """When no criteria present, no Validation/Acceptance lines should appear."""
    payload = {
        "id": "fl-test",
        "items": [
            {"id": "fl-x-1", "name": "Task", "status": "pending"},
        ],
    }
    result = _run_fl_get(payload)
    assert "Validation criteria" not in result
    assert "Acceptance criteria" not in result


# ── report_eval (submit_evaluation): payload.phase2.issues gate ──
# Spec §3b: phase2.issues must always be present (may be []); each issue
# must include severity/category/description. Missing the issues key was
# previously silently accepted because the old check used `if issues is not None`.


def _run_report_eval(payload, post_status=201, post_body=None):
    """Invoke report_eval (submit_evaluation) with mocked HTTP and return the result string."""
    tools = make_tools()
    body = post_body if post_body is not None else {"id": "rpt-test"}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            # Pre-flight session lookup (only used when feature_list_id is not provided)
            instance.get = AsyncMock(return_value=FakeResponse(404, {"error": "not found"}))
            instance.post = AsyncMock(return_value=FakeResponse(post_status, body))
            # Sprint 2 I3-2: this caller already moved to the new names
            # (evaluator_session_id / generator_session_id). The legacy
            # session_id / related_session_id are exercised by the dedicated
            # deprecation test cases at the bottom of this module.
            return await tools["report_eval"](
                evaluator_session_id="app-eval-1",
                generator_session_id="app-gen-1",
                payload=payload,
                recommendation="approve",
                feature_list_id="fl-test",
            )

    return asyncio.run(_run())


def test_report_eval_rejects_missing_issues_key():
    """phase2 without an 'issues' key must be rejected before any API call."""
    payload = {"phase2": {"summary": "looks fine"}}
    result = _run_report_eval(payload)
    assert "issues" in result
    assert "required" in result.lower()
    assert "Error" in result


def test_report_eval_accepts_empty_issues_array():
    """phase2.issues = [] is the canonical 'no issues found' shape and must succeed."""
    payload = {"phase2": {"issues": [], "summary": "no problems"}}
    result = _run_report_eval(payload)
    # Success path emits "Evaluation submitted!" header
    assert "Evaluation submitted" in result
    # And does NOT echo the issues-required error
    assert "Error" not in result


def test_report_eval_accepts_valid_issue_element():
    """phase2.issues with a well-formed issue object (all 6 fields) must succeed."""
    payload = {
        "phase2": {
            "issues": [
                {
                    "severity": "high",
                    "category": "security",
                    "description": "SQL injection risk in user lookup",
                    "file": "server/db/users.ts",
                    "line": 42,
                    "suggestion": "Use parameterized queries instead of string interpolation.",
                }
            ]
        }
    }
    result = _run_report_eval(payload)
    assert "Evaluation submitted" in result
    assert "Error" not in result


def _issue_with(**overrides):
    """Build a fully-populated EvaluatorIssue, then apply overrides (e.g. delete a key)."""
    base = {
        "severity": "high",
        "category": "security",
        "description": "SQL injection risk in user lookup",
        "file": "server/db/users.ts",
        "line": 42,
        "suggestion": "Use parameterized queries instead of string interpolation.",
    }
    base.update(overrides)
    return base


def test_report_eval_rejects_issue_missing_file():
    """Issues missing the 'file' field must be rejected by the gate."""
    issue = _issue_with()
    del issue["file"]
    payload = {"phase2": {"issues": [issue]}}
    result = _run_report_eval(payload)
    assert "Error" in result
    assert "file" in result
    assert "missing required fields" in result


def test_report_eval_rejects_issue_missing_line():
    """Issues missing the 'line' field must be rejected by the gate."""
    issue = _issue_with()
    del issue["line"]
    payload = {"phase2": {"issues": [issue]}}
    result = _run_report_eval(payload)
    assert "Error" in result
    assert "line" in result
    assert "missing required fields" in result


def test_report_eval_rejects_issue_missing_suggestion():
    """Issues missing the 'suggestion' field must be rejected by the gate."""
    issue = _issue_with()
    del issue["suggestion"]
    payload = {"phase2": {"issues": [issue]}}
    result = _run_report_eval(payload)
    assert "Error" in result
    assert "suggestion" in result
    assert "missing required fields" in result


# ── pge_analytics: group_by + new spec §3c fields (byBucket, generatorAvgMs,
# evaluatorAvgMs, topReasons) ──


_ANALYTICS_PAYLOAD = {
    "groupBy": "session",
    "scope": {"flCount": 3, "itemCount": 7, "dateRange": ["2026-05-01", "2026-05-29"]},
    "completion": {
        "rate": 0.857,
    },
    "iterations": {
        "timeoutCount": 1,
        "rejectionCount": 2,
        "avgIterationsPerFL": 1.5,
        "firstPassApprovalRate": 0.5,
    },
    "duration": {
        "avgCycleMs": 600_000,
        "p50CycleMs": 480_000,
        "generatorAvgMs": 360_000,
        "evaluatorAvgMs": 240_000,
        "byBucket": {"fast": 2, "normal": 1, "slow": 0},
    },
    "issues": {
        "bySeverity": {"high": 1, "medium": 2, "low": 0},
        "byCategory": {"implementation_bug": 2, "integration_gap": 1},
        "topReasons": [
            {"reason": "implementation_bug", "count": 2},
            {"reason": "integration_gap", "count": 1},
        ],
    },
}


def _run_pge_analytics(**kwargs):
    """Invoke pge_analytics with a mocked HTTP backend and capture the request params."""
    tools = make_tools()
    fake_resp = FakeResponse(200, {"data": _ANALYTICS_PAYLOAD})
    captured = {}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value

            async def _get(url, params=None, headers=None, timeout=None):
                captured["url"] = url
                captured["params"] = params
                return fake_resp

            instance.get = AsyncMock(side_effect=_get)
            return await tools["pge_analytics"](**kwargs)

    text = asyncio.run(_run())
    return text, captured


def _assert_new_field_names_present(text):
    """All four spec §3c field names must appear verbatim in the rendered output."""
    for needle in ("byBucket", "generatorAvgMs", "evaluatorAvgMs", "topReasons"):
        assert needle in text, f"missing field name in output: {needle!r}\n--- output ---\n{text}"


def test_pge_analytics_without_group_by_defaults_to_session():
    """When the caller omits group_by, the tool sends group_by='session' and renders all new fields."""
    text, captured = _run_pge_analytics()
    assert captured["params"].get("group_by") == "session"
    _assert_new_field_names_present(text)
    # Existing/legacy field names remain (back-compat)
    assert "Top categories" in text


def test_pge_analytics_with_group_by_session_passes_through():
    """Explicit group_by='session' must be forwarded as a query param."""
    text, captured = _run_pge_analytics(group_by="session")
    assert captured["params"].get("group_by") == "session"
    _assert_new_field_names_present(text)


def test_pge_analytics_with_group_by_day_passes_through():
    """group_by='day' must be forwarded and the new fields still render."""
    text, captured = _run_pge_analytics(group_by="day")
    assert captured["params"].get("group_by") == "day"
    _assert_new_field_names_present(text)


def test_pge_analytics_rejects_invalid_group_by():
    """An invalid group_by value must be rejected client-side without an HTTP call."""
    tools = make_tools()

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(
                side_effect=AssertionError("HTTP must not be called for invalid group_by")
            )
            return await tools["pge_analytics"](group_by="month")

    result = asyncio.run(_run())
    assert "Error" in result
    assert "group_by" in result


# ── Sprint 1 / I1: get_report multi-key fallback + list_reports tool ──
# get_report's server-side `by-session` route now falls back from session_id
# to related_session_id when the primary lookup is empty. The Python tool
# itself is unchanged at the wire — it still calls /reports/by-session/<id>
# — but the test below pins that contract so a future refactor cannot silently
# regress to "No reports found" when the Generator's app session ID is used to
# fetch the Evaluator's report on it. list_reports calls the new
# /reports/by-feature-list/<id> route and must forward the optional type
# filter.


def _run_get_report(target_session_id="app-gen-1", type=None, server_data=None):
    """Invoke get_report with a mocked /reports/by-session route and capture the URL.

    Sprint 2 I3-2: this helper uses the new role-specific name (`target_session_id`).
    Tests calling with `session_id=` are covered separately in the deprecation cases.
    """
    tools = make_tools()
    fake_resp = FakeResponse(200, {"data": server_data if server_data is not None else []})
    captured = {}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value

            async def _get(url, params=None, headers=None, timeout=None):
                captured["url"] = url
                captured["params"] = params
                return fake_resp

            instance.get = AsyncMock(side_effect=_get)
            kwargs = {"target_session_id": target_session_id}
            if type is not None:
                kwargs["type"] = type
            return await tools["get_report"](**kwargs)

    text = asyncio.run(_run())
    return text, captured


def test_get_report_falls_back_to_related_session_id():
    """Server returns an Evaluator report keyed on related_session_id; tool must surface it.

    The Python tool always calls /reports/by-session/<id>. The server-side
    multi-key fallback (Sprint 1 / I1) is what makes the lookup succeed when
    <id> is the Generator's app session ID and the matching row only carries
    it in related_session_id. This test mocks the route as if the fallback
    already kicked in, so a regression to "No reports found" or a route name
    change becomes immediately visible.
    """
    server_data = [
        {
            "id": "rpt-eval-1",
            "type": "evaluation",
            "recommendation": "approve",
            "createdAt": "2026-05-30T00:00:00.000Z",
            "payload": {"overall": "pass"},
        }
    ]
    text, captured = _run_get_report(
        target_session_id="app-gen-1", type="evaluation", server_data=server_data
    )
    assert "by-session/app-gen-1" in captured["url"]
    assert captured["params"] == {"type": "evaluation"}
    assert "rpt-eval-1" in text
    assert "approve" in text
    assert "No reports found" not in text


def _run_list_reports(feature_list_id="fl-test", type=None, server_data=None):
    """Invoke list_reports with a mocked /reports/by-feature-list route and capture the URL."""
    tools = make_tools()
    fake_resp = FakeResponse(200, {"data": server_data if server_data is not None else []})
    captured = {}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value

            async def _get(url, params=None, headers=None, timeout=None):
                captured["url"] = url
                captured["params"] = params
                return fake_resp

            instance.get = AsyncMock(side_effect=_get)
            kwargs = {"feature_list_id": feature_list_id}
            if type is not None:
                kwargs["type"] = type
            return await tools["list_reports"](**kwargs)

    text = asyncio.run(_run())
    return text, captured


def test_list_reports_calls_by_feature_list_route():
    """list_reports must hit /reports/by-feature-list/<fl-id> and render every report's id."""
    server_data = [
        {
            "id": "rpt-gen-1",
            "type": "completion",
            "sessionId": "app-gen-1",
            "createdAt": "2026-05-30T00:00:00.000Z",
        },
        {
            "id": "rpt-eval-1",
            "type": "evaluation",
            "sessionId": "app-eval-1",
            "relatedSessionId": "app-gen-1",
            "recommendation": "approve",
            "createdAt": "2026-05-30T00:01:00.000Z",
        },
    ]
    text, captured = _run_list_reports(feature_list_id="fl-test", server_data=server_data)
    assert "by-feature-list/fl-test" in captured["url"]
    # No type filter passed => params dict empty (not None, not {"type": None})
    assert captured["params"] == {}
    assert "rpt-gen-1" in text
    assert "rpt-eval-1" in text
    assert "fl-test" in text
    # Both roles' sessions surfaced so Planner can pick the right one
    assert "app-eval-1" in text
    assert "app-gen-1" in text


def test_list_reports_passes_type_filter():
    """type='evaluation' must be forwarded as a query param to the server route."""
    server_data = [
        {
            "id": "rpt-eval-1",
            "type": "evaluation",
            "sessionId": "app-eval-1",
            "recommendation": "approve",
            "createdAt": "2026-05-30T00:00:00.000Z",
        }
    ]
    text, captured = _run_list_reports(
        feature_list_id="fl-test", type="evaluation", server_data=server_data
    )
    assert captured["params"] == {"type": "evaluation"}
    assert "rpt-eval-1" in text


def test_list_reports_empty_returns_no_reports_message():
    """Empty data must render a clear 'no reports' line — not a stack trace."""
    text, captured = _run_list_reports(feature_list_id="fl-empty", server_data=[])
    assert "No reports found" in text
    assert "fl-empty" in text


# ── Sprint 1 / I2: safe_commit primitive for parallel-Generator isolation ──
# safe_commit must:
#   (1) commit ONLY the explicit files passed in, with hooks enabled, in a
#       clean worktree;
#   (2) stash any other modified/untracked files first, commit our explicit
#       set, then pop the stash so the other Generator's WIP is restored;
#   (3) refuse catch-all tokens ('.', '-A', '--all') so the lesson from the
#       89eb1257 incident (a `git stash -u` swallowed mid-commit work) cannot
#       be reintroduced via lazy caller arguments;
#   (4) when invoked twice in alternation in the same worktree, leave the
#       other Generator's commit-target untouched between rounds.


def _init_git_repo(path):
    """Initialise a fake git repo at `path` with one initial commit, hooks disabled.

    Returns no value; callers run subsequent subprocess.run with cwd=path.
    """
    subprocess.run(["git", "init", "--quiet"], cwd=path, check=True)
    subprocess.run(
        ["git", "config", "user.email", "safe-commit-test@example.invalid"],
        cwd=path,
        check=True,
    )
    subprocess.run(
        ["git", "config", "user.name", "Safe Commit Test"], cwd=path, check=True
    )
    subprocess.run(["git", "config", "commit.gpgsign", "false"], cwd=path, check=True)
    # Disable any host-level hooks so the test does not depend on husky / lint-staged.
    subprocess.run(["git", "config", "core.hooksPath", "/dev/null"], cwd=path, check=True)
    (path / "README.md").write_text("seed\n")
    subprocess.run(["git", "add", "README.md"], cwd=path, check=True)
    subprocess.run(
        ["git", "commit", "--quiet", "-m", "seed"], cwd=path, check=True
    )


def _last_commit_message(path):
    res = subprocess.run(
        ["git", "log", "-1", "--pretty=%s"],
        cwd=path,
        capture_output=True,
        text=True,
        check=True,
    )
    return res.stdout.strip()


def _files_in_last_commit(path):
    res = subprocess.run(
        ["git", "show", "--name-only", "--pretty=format:", "HEAD"],
        cwd=path,
        capture_output=True,
        text=True,
        check=True,
    )
    return {line.strip() for line in res.stdout.splitlines() if line.strip()}


def _run_safe_commit(repo_path, session_id, files, message):
    """Sprint 2 I3-2: invoke safe_commit via the new caller_session_id name."""
    tools = make_tools()

    async def _run():
        return await tools["safe_commit"](
            caller_session_id=session_id,
            files=files,
            message=message,
            project_path=str(repo_path),
        )

    return asyncio.run(_run())


def test_safe_commit_clean_worktree_commits_only_files(tmp_path):
    """When only the target file is dirty, safe_commit commits it without any stash."""
    _init_git_repo(tmp_path)

    (tmp_path / "feature.py").write_text("def feature():\n    return 1\n")

    result = _run_safe_commit(
        tmp_path,
        session_id="app-gen-abcd1234",
        files=["feature.py"],
        message="feat: add feature [F-TEST]",
    )

    assert "Error" not in result, result
    assert "commit" in result
    assert "stashed 0 other" in result
    assert "no stash" in result  # nothing to pop
    assert _last_commit_message(tmp_path) == "feat: add feature [F-TEST]"
    assert _files_in_last_commit(tmp_path) == {"feature.py"}


def test_safe_commit_stashes_others_then_pops(tmp_path):
    """Other Generator's untracked WIP must be stashed, our commit lands clean, stash pops back."""
    _init_git_repo(tmp_path)

    # Our target — the file WE want to commit.
    (tmp_path / "mine.py").write_text("mine = 1\n")
    # Other Generator's WIP — modified tracked file + untracked file.
    (tmp_path / "README.md").write_text("seed\nother WIP edit\n")
    (tmp_path / "others_new.py").write_text("# untracked WIP from another Generator\n")

    result = _run_safe_commit(
        tmp_path,
        session_id="app-gen-abcd1234",
        files=["mine.py"],
        message="feat: mine only [F-TEST]",
    )

    assert "Error" not in result, result
    assert "stashed 2 other" in result, result
    assert "popped OK" in result, result
    # Only our file landed in the commit — README.md and others_new.py must stay out.
    assert _files_in_last_commit(tmp_path) == {"mine.py"}
    assert _last_commit_message(tmp_path) == "feat: mine only [F-TEST]"

    # Stash was popped — others_new.py is back as untracked, README.md is back as modified.
    status = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    )
    porcelain = status.stdout
    assert "others_new.py" in porcelain
    assert "README.md" in porcelain
    # And our file is gone from the working-tree status (it was committed).
    assert "mine.py" not in porcelain


def test_safe_commit_rejects_dot_or_dash_A(tmp_path):
    """Catch-all tokens must be rejected — no commit, no stash side-effects."""
    _init_git_repo(tmp_path)
    (tmp_path / "feature.py").write_text("x = 1\n")

    head_before = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()

    for bad in (".", "-A", "--all", "-a", "*"):
        result = _run_safe_commit(
            tmp_path,
            session_id="app-gen-xxxxxxxx",
            files=[bad],
            message="should not commit",
        )
        assert "Error" in result, f"token {bad!r} not rejected: {result}"

    # Empty list also rejected.
    result_empty = _run_safe_commit(
        tmp_path,
        session_id="app-gen-xxxxxxxx",
        files=[],
        message="should not commit",
    )
    assert "Error" in result_empty
    assert "non-empty" in result_empty

    # Absolute path also rejected.
    result_abs = _run_safe_commit(
        tmp_path,
        session_id="app-gen-xxxxxxxx",
        files=["/etc/hosts"],
        message="should not commit",
    )
    assert "Error" in result_abs
    assert "absolute" in result_abs

    # HEAD must be unchanged after all the rejections.
    head_after = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert head_after == head_before


def test_safe_commit_two_generators_alternating_simulated(tmp_path):
    """Two Generators alternating commits in the same worktree must not pollute each other.

    Scenario: Generator A and Generator B each have their own files dirty.
    A commits first (B's file must be stashed and popped intact).
    Then B commits (A is now clean; B's file goes in clean).
    The resulting history must contain both commits, each with only its own file.
    """
    _init_git_repo(tmp_path)

    (tmp_path / "a.py").write_text("a = 1\n")
    (tmp_path / "b.py").write_text("b = 1\n")

    # --- Round 1: A commits while B is dirty ---
    result_a = _run_safe_commit(
        tmp_path,
        session_id="app-gen-aaaaaaaa",
        files=["a.py"],
        message="feat(a): add a.py [F-A]",
    )
    assert "Error" not in result_a, result_a
    assert "stashed 1 other" in result_a, result_a
    assert "popped OK" in result_a, result_a
    assert _files_in_last_commit(tmp_path) == {"a.py"}

    # b.py must be back in the working tree, untracked.
    status1 = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert "b.py" in status1
    assert "a.py" not in status1

    # --- Round 2: B commits (no other WIP now) ---
    result_b = _run_safe_commit(
        tmp_path,
        session_id="app-gen-bbbbbbbb",
        files=["b.py"],
        message="feat(b): add b.py [F-B]",
    )
    assert "Error" not in result_b, result_b
    assert "stashed 0 other" in result_b, result_b
    assert _files_in_last_commit(tmp_path) == {"b.py"}
    assert _last_commit_message(tmp_path) == "feat(b): add b.py [F-B]"

    # --- History sanity: 3 commits (seed, A, B), each commit isolated to its own file ---
    log = subprocess.run(
        ["git", "log", "--pretty=%s"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    assert log[0] == "feat(b): add b.py [F-B]"
    assert log[1] == "feat(a): add a.py [F-A]"
    assert log[2] == "seed"


# ── Regression: 2026-06-04 stash-pop incident ──
# safe_commit must never apply a foreign stash to the active worktree, and
# must never pop a concurrent stash that happens to land at stash@{0}
# between our push and our pop. Stashes are repo-wide; pop-by-position is
# unsafe.


def test_safe_commit_does_not_pop_foreign_stash_when_push_was_a_noop(tmp_path):
    """Regression for 2026-06-04 incident.

    A stash from a totally unrelated branch (created days earlier from a
    different worktree) was applied onto the active sub-worktree, producing
    `<<<<<<< Updated upstream` conflict markers in the Generator's source
    files.

    Root cause: `git stash push -m <label> -- <paths>` exits 0 *without
    creating a stash entry* when the paths produced no changes (e.g.
    race: a file listed as "modified" during snapshot was reset/deleted
    before the push reached it). The old code set `stash_created=True`
    purely on returncode==0 and then unconditionally ran `git stash pop`,
    eating the top entry of the REPO-WIDE stash list.

    We reproduce by patching `harness_tools.subprocess.run` so the actual
    `git stash push -- other.py` fires with other.py already deleted,
    while a foreign stash sits at stash@{0}.
    """
    import harness_tools

    _init_git_repo(tmp_path)

    # 1. Plant a foreign stash whose payload would visibly corrupt
    #    README.md if it were applied onto this worktree.
    (tmp_path / "README.md").write_text(
        "FOREIGN STASH CONTENT — must not appear in working tree\n"
    )
    subprocess.run(
        ["git", "stash", "push", "-u", "-m", "foreign-from-another-branch"],
        cwd=tmp_path,
        check=True,
        capture_output=True,
    )
    foreign_stash_sha = subprocess.run(
        ["git", "rev-parse", "refs/stash"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert foreign_stash_sha, "foreign stash should be planted"

    # 2. Set up the scenario. mine.py is our explicit file. other.py exists
    #    so it shows up in the untracked listing, but we delete it during
    #    the actual stash push to simulate the race.
    (tmp_path / "mine.py").write_text("mine = 1\n")
    (tmp_path / "other.py").write_text("transient = 1\n")

    real_run = subprocess.run

    def fake_run(args, *a, **kw):
        # Right before the git stash push fires, delete other.py so the
        # push becomes a no-op ("No local changes to save", exit 0, NO
        # new stash entry).
        if (
            isinstance(args, list)
            and len(args) >= 3
            and args[0] == "git"
            and args[1] == "stash"
            and args[2] == "push"
        ):
            try:
                (tmp_path / "other.py").unlink()
            except FileNotFoundError:
                pass
        return real_run(args, *a, **kw)

    with patch.object(harness_tools.subprocess, "run", side_effect=fake_run):
        result = _run_safe_commit(
            tmp_path,
            session_id="app-victim01",
            files=["mine.py"],
            message="feat: mine [F-RACE]",
        )

    # 3. The commit itself must succeed.
    assert "Error" not in result, result
    assert _files_in_last_commit(tmp_path) == {"mine.py"}, result

    # 4. The foreign stash must STILL be on the list (we did not eat it).
    stash_list = subprocess.run(
        ["git", "stash", "list", "--format=%H %gs"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert foreign_stash_sha in stash_list, (
        f"Foreign stash was eaten! safe_commit corrupted the repo-wide "
        f"stash list.\nExpected {foreign_stash_sha} to remain; stash list:\n"
        f"{stash_list}\nsafe_commit output:\n{result}"
    )

    # 5. README.md in the working tree must NOT have the foreign stash's
    #    payload — only the seed content (or whatever HEAD has).
    readme_now = (tmp_path / "README.md").read_text()
    assert readme_now == "seed\n", (
        f"README.md was corrupted by foreign-stash payload!\n"
        f"Content: {readme_now!r}\nsafe_commit output:\n{result}"
    )


def test_safe_commit_pops_only_its_own_stash_when_concurrent_stash_exists(tmp_path):
    """Even when our stash push succeeds, a concurrent stash push from
    another worktree of the same repo would slide ahead of ours in
    stash@{0}. Position-based `git stash pop` would then eat the
    concurrent stash. We must target our stash by SHA/ref instead.

    Reproduce by patching `subprocess.run`: after our `git stash push`
    completes, immediately fabricate a concurrent stash from this test
    process so it becomes the new stash@{0}.
    """
    import harness_tools

    _init_git_repo(tmp_path)

    (tmp_path / "mine.py").write_text("mine = 1\n")
    # An "other" file we legitimately want stashed.
    (tmp_path / "other_ours.py").write_text("ours = 1\n")

    real_run = subprocess.run
    injected = {"done": False}

    def fake_run(args, *a, **kw):
        out = real_run(args, *a, **kw)
        # Right AFTER our own stash push completes, inject a "concurrent"
        # stash so it becomes the new stash@{0}.
        if (
            not injected["done"]
            and isinstance(args, list)
            and len(args) >= 3
            and args[0] == "git"
            and args[1] == "stash"
            and args[2] == "push"
            and getattr(out, "returncode", 1) == 0
        ):
            injected["done"] = True
            (tmp_path / "concurrent.py").write_text(
                "CONCURRENT STASH — must not be popped by safe_commit\n"
            )
            real_run(
                [
                    "git",
                    "stash",
                    "push",
                    "-u",
                    "-m",
                    "concurrent-from-other-worktree",
                    "--",
                    "concurrent.py",
                ],
                cwd=tmp_path,
                check=True,
                capture_output=True,
            )
        return out

    with patch.object(harness_tools.subprocess, "run", side_effect=fake_run):
        result = _run_safe_commit(
            tmp_path,
            session_id="app-victim02",
            files=["mine.py"],
            message="feat: mine [F-CONCURRENT]",
        )

    assert "Error" not in result, result
    assert _files_in_last_commit(tmp_path) == {"mine.py"}, result

    # The CONCURRENT stash must still be in the list — we must not have
    # popped it. We target by message because its SHA isn't known to us
    # outside the test's stash list.
    stash_list = subprocess.run(
        ["git", "stash", "list", "--format=%gs"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert "concurrent-from-other-worktree" in stash_list, (
        f"safe_commit ate the concurrent stash. stash list:\n{stash_list}\n"
        f"output:\n{result}"
    )

    # Our own "other" file must be restored to the working tree (our
    # stash was applied + dropped).
    assert (tmp_path / "other_ours.py").exists(), (
        f"Our 'other' file was NOT restored. safe_commit output:\n{result}"
    )
    assert (tmp_path / "other_ours.py").read_text() == "ours = 1\n"

    # And we must NOT have applied the concurrent payload.
    concurrent_path = tmp_path / "concurrent.py"
    if concurrent_path.exists():
        assert (
            concurrent_path.read_text()
            != "CONCURRENT STASH — must not be popped by safe_commit\n"
        ), "concurrent stash payload leaked into working tree"


# ── Sprint 2 / I6: report_gen.payload.specDrift schema gate ──
# Optional field. When present, must be a list of {specRef, impl, suggestion}
# objects with non-empty string values. The field, when valid, is forwarded
# unchanged in the POST body so the Evaluator's phase2 spec-drift check can
# read it back via get_report.


def _run_report_gen(payload, feature_list_id=None):
    """Invoke report_gen (submit_completion) with mocked HTTP. Capture POST body.

    Sprint 2 I3-2: this helper uses the new role-specific name
    (`generator_session_id`). The legacy `session_id` is exercised by the
    dedicated deprecation tests at the bottom of this module.
    """
    tools = make_tools()
    captured = {}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value

            async def _get(url, params=None, headers=None, timeout=None):
                # Session lookup, FL stats, and FL fetch — all return "no data"
                # so the validate-then-submit path proceeds without blocking
                # on pending items.
                return FakeResponse(404, {"error": "not found"})

            async def _post(url, json=None, headers=None, timeout=None):
                if "/reports" in url:
                    captured["report_url"] = url
                    captured["report_body"] = json
                    return FakeResponse(201, {"data": {"id": json.get("id")}})
                # Metrics or events — accept silently.
                return FakeResponse(201, {"data": {}})

            instance.get = AsyncMock(side_effect=_get)
            instance.post = AsyncMock(side_effect=_post)
            kwargs = {"generator_session_id": "app-gen-1", "payload": payload}
            if feature_list_id is not None:
                kwargs["feature_list_id"] = feature_list_id
            return await tools["report_gen"](**kwargs)

    text = asyncio.run(_run())
    return text, captured


def test_report_gen_accepts_payload_without_spec_drift():
    """Omitting specDrift must succeed (backward compatibility)."""
    # Sprint 3 F-N1+N5: taskDescription >= 50 chars + outputs non-empty.
    payload = {
        "taskDescription": (
            "Implemented backward-compat round-trip case so omitted specDrift still submits"
        ),
        "status": "completed",
        "outputs": ["server/harness/example.ts"],
    }
    text, captured = _run_report_gen(payload)
    assert "Error" not in text
    assert "Completion submitted" in text
    # Field absent in => field absent out.
    assert "specDrift" not in captured["report_body"]["payload"]


def test_report_gen_accepts_well_formed_spec_drift_and_forwards_it():
    """A valid specDrift list must pass schema gate and round-trip into the POST body."""
    drift = [
        {
            "specRef": "docs/superpowers/specs/2026-05-30-pge-ux-sprint2-design.md#I6",
            "impl": "Added optional payload.specDrift field with schema validation.",
            "suggestion": "Spec should clarify that empty list is equivalent to omission.",
        },
        {
            "specRef": "server/harness/roles/generator.md#mandatory-discipline",
            "impl": "Inserted Rule 8 after Rule 7.",
            "suggestion": "Spec should renumber discipline list to include Rule 8 explicitly.",
        },
    ]
    payload = {
        "taskDescription": (
            "I6 spec drift round-trip — confirm valid specDrift entries forward verbatim"
        ),
        "status": "completed",
        "outputs": ["mcp-server/harness_tools.py"],
        "specDrift": drift,
    }
    text, captured = _run_report_gen(payload)
    assert "Error" not in text, text
    assert "Completion submitted" in text
    # The list must be forwarded verbatim — Evaluator reads it back via get_report.
    forwarded = captured["report_body"]["payload"].get("specDrift")
    assert forwarded == drift


def test_report_gen_rejects_spec_drift_with_non_list_value():
    """specDrift must be a list — passing a dict is a client-side error, no POST."""
    payload = {"status": "completed", "specDrift": {"specRef": "x"}}
    tools = make_tools()
    posted = []

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(return_value=FakeResponse(404, {}))

            async def _post(url, json=None, headers=None, timeout=None):
                posted.append(url)
                return FakeResponse(201, {})

            instance.post = AsyncMock(side_effect=_post)
            # Sprint 2 I3-2: uses new name.
            return await tools["report_gen"](
                generator_session_id="app-gen-1", payload=payload
            )

    result = asyncio.run(_run())
    assert "Error" in result
    assert "specDrift" in result
    assert "list" in result.lower()
    # Schema gate must reject BEFORE any POST.
    assert posted == []


def test_report_gen_rejects_spec_drift_entry_missing_fields():
    """Each specDrift entry must have non-empty specRef, impl, and suggestion strings."""
    payload = {
        "status": "completed",
        "specDrift": [
            {"specRef": "docs/spec.md#x", "impl": "did X"},  # missing suggestion
        ],
    }
    text, _ = _run_report_gen(payload)
    assert "Error" in text
    assert "specDrift[0]" in text
    assert "suggestion" in text


def test_report_gen_rejects_spec_drift_entry_with_empty_string_field():
    """Empty / whitespace-only strings are not acceptable specRef/impl/suggestion values."""
    payload = {
        "status": "completed",
        "specDrift": [
            {"specRef": "  ", "impl": "did X", "suggestion": "spec should say Y"},
        ],
    }
    text, _ = _run_report_gen(payload)
    assert "Error" in text
    assert "specDrift[0]" in text
    assert "specRef" in text


# ── Sprint 3 / F-N1+N5: schema gate (specDriftDeclared + placeholder + outputs) ──
# Three additional safeguards layered onto submit_completion:
#   1. discoveredIssues that mention "drift"/"spec" without payload.specDrift
#      AND without specDriftDeclared=true must be rejected (forces explicit
#      Rule 8 commit-gate acknowledgement).
#   2. taskDescription < 50 chars, or containing "placeholder"/"todo"/"test"
#      placeholder tokens, must be rejected.
#   3. Empty outputs must be rejected unless noChangesIntended=true.


def test_submit_completion_rejects_drift_mentioned_without_specDrift():
    """discoveredIssues mentions 'drift' but specDrift is empty AND specDriftDeclared
    is not set → schema gate must reject before POST."""
    payload = {
        "taskDescription": (
            "Refactor harness DB validation logic to enforce new schema constraints for FL ownership"
        ),
        "acceptanceCriteria": ["pytest pass", "lint clean"],
        "status": "completed",
        "selfEvaluation": {"pytest": "pass"},
        "outputs": ["server/harness/database/harness-db.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["fix X"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": [
                "found a spec drift in §3c but didn't file specDrift"
            ],
        },
    }
    text, captured = _run_report_gen(payload)
    assert "Error" in text
    assert "specDriftDeclared" in text
    assert "required" in text.lower() or "true" in text.lower()
    # Must reject BEFORE any /reports POST.
    assert "report_body" not in captured


def test_submit_completion_rejects_placeholder_task_description():
    """taskDescription = 'test' (placeholder) must be rejected."""
    payload = {
        "taskDescription": "test",
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
    }
    text, captured = _run_report_gen(payload)
    assert "Error" in text
    assert "taskDescription" in text
    lowered = text.lower()
    assert ("placeholder" in lowered) or ("too short" in lowered)
    # Must reject BEFORE any /reports POST.
    assert "report_body" not in captured


def test_submit_completion_rejects_empty_outputs_without_no_changes_intended():
    """Empty outputs must be rejected unless noChangesIntended=true is declared."""
    payload = {
        "taskDescription": (
            "Implemented the full feature and verified with the integration test harness end to end"
        ),
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": [],
        "knownIssues": [],
    }
    text, captured = _run_report_gen(payload)
    assert "Error" in text
    assert "outputs" in text.lower()
    # Must reject BEFORE any /reports POST.
    assert "report_body" not in captured


def test_submit_completion_allows_empty_outputs_when_no_changes_intended():
    """noChangesIntended=true unlocks the empty-outputs path (investigation-only task)."""
    payload = {
        "taskDescription": (
            "Investigated the issue and confirmed no code change is required because the bug was external"
        ),
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": [],
        "knownIssues": [],
        "noChangesIntended": True,
    }
    text, captured = _run_report_gen(payload)
    assert "Error" not in text, text
    assert "Completion submitted" in text
    # Field forwarded unchanged into the POST body so the Evaluator can read it.
    assert captured["report_body"]["payload"].get("noChangesIntended") is True


# ── fl_create: auto_dispatch_notify (F-I8) ──
# When the Planner sets auto_dispatch_notify=False, the backend skips the
# post-approval send_msg that notifies the Planner about newly-dispatchable
# items. Default (omitted) must stay True (notification enabled) so existing
# Planners don't lose the feature silently.


def _run_fl_create(post_status=201, post_body=None, **kwargs):
    """Invoke fl_create with mocked HTTP. Capture POST body to /feature-lists.

    Sprint 2 I3-2: this helper uses the new role-specific name
    (`owner_session_id`). Tests calling with the legacy `session_id=` are
    covered by the deprecation cases at the bottom of this module.
    """
    tools = make_tools()
    body = post_body if post_body is not None else {"data": {"id": "fl-test", "items": []}}
    captured = {}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value

            async def _post(url, json=None, headers=None, timeout=None):
                if "/feature-lists" in url:
                    captured["url"] = url
                    captured["body"] = json
                return FakeResponse(post_status, body)

            instance.post = AsyncMock(side_effect=_post)
            base_kwargs = {
                "name": "test-fl",
                "features": [{"name": "f1"}],
                "owner_session_id": "app-planner-1",
            }
            base_kwargs.update(kwargs)
            return await tools["fl_create"](**base_kwargs)

    text = asyncio.run(_run())
    return text, captured


def test_fl_create_auto_dispatch_notify_default_omits_field():
    """Default (not passed): backend body must NOT include autoDispatchNotify."""
    text, captured = _run_fl_create()
    assert "Error" not in text
    body = captured.get("body") or {}
    assert "autoDispatchNotify" not in body


def test_fl_create_auto_dispatch_notify_true_serializes_true():
    """auto_dispatch_notify=True: backend body must include autoDispatchNotify=True."""
    text, captured = _run_fl_create(auto_dispatch_notify=True)
    assert "Error" not in text
    body = captured.get("body") or {}
    assert body.get("autoDispatchNotify") is True


def test_fl_create_auto_dispatch_notify_false_serializes_false():
    """auto_dispatch_notify=False: backend body must include autoDispatchNotify=False."""
    text, captured = _run_fl_create(auto_dispatch_notify=False)
    assert "Error" not in text
    body = captured.get("body") or {}
    assert body.get("autoDispatchNotify") is False


# ── Sprint 3 / F-N2: auto-derive maxIterations from feature count ──


def test_fl_create_auto_max_iterations_for_6_features():
    """Omitting max_iterations with 6 features must send maxIterations = max(3, 6+2) = 8."""
    features = [{"name": f"f{i}", "description": "x"} for i in range(6)]
    text, captured = _run_fl_create(features=features)
    assert "Error" not in text
    body = captured.get("body") or {}
    assert body.get("maxIterations") == 8


def test_fl_create_keeps_explicit_max_iterations():
    """Explicit max_iterations must be forwarded unchanged (auto-derive must not override)."""
    features = [{"name": f"f{i}", "description": "x"} for i in range(6)]
    text, captured = _run_fl_create(features=features, max_iterations=20)
    assert "Error" not in text
    body = captured.get("body") or {}
    assert body.get("maxIterations") == 20


def test_fl_create_auto_max_iterations_single_feature():
    """Single feature must still send maxIterations = max(3, 1+2) = 3 (back-compat)."""
    text, captured = _run_fl_create(features=[{"name": "only", "description": "x"}])
    assert "Error" not in text
    body = captured.get("body") or {}
    assert body.get("maxIterations") == 3


# ── Sprint 3 / F-I6+I7: fl_create accepts spec_ref → backend body has specRef ──


def test_fl_create_accepts_spec_ref():
    """spec_ref passthrough: kwarg must arrive as camelCase specRef in the body so
    backend can persist feature_lists.spec_ref for `cmd_template='spec-drift'`."""
    text, captured = _run_fl_create(
        spec_ref="docs/superpowers/specs/2026-05-30-pge-ux-sprint3-design.md",
    )
    assert "Error" not in text
    body = captured.get("body") or {}
    assert body.get("specRef", "").endswith("sprint3-design.md")


def test_fl_create_default_omits_spec_ref():
    """Default: spec_ref kwarg omitted ⇒ backend body must NOT include specRef field
    (back-compat with FLs that don't reference a spec)."""
    text, captured = _run_fl_create()
    assert "Error" not in text
    body = captured.get("body") or {}
    assert "specRef" not in body


# ── Sprint 2 / F-I7: fl_create criterion cmd/diff_filter + fl_validate tool ──


def test_fl_create_validation_criteria_camelcases_diff_filter():
    """validation_criteria with snake_case diff_filter must be sent as camelCase diffFilter
    so the backend's Criterion shape (and fl_validate dispatcher) sees the same field."""
    text, captured = _run_fl_create(
        validation_criteria=[
            {
                "id": "vc-cmd-only",
                "description": "npm run check passes",
                "type": "automated",
                "cmd": "npm run check",
            },
            {
                "id": "vc-diff-only",
                "description": "no scope creep",
                "type": "automated",
                "diff_filter": "scope_files",
            },
            {
                "id": "vc-behavioral",
                "description": "human reviews UX",
                "type": "behavioral",
            },
        ],
    )
    assert "Error" not in text
    body = captured.get("body") or {}
    sent = body.get("validationCriteria")
    assert isinstance(sent, list) and len(sent) == 3
    # cmd field preserved verbatim
    assert sent[0]["cmd"] == "npm run check"
    assert "diff_filter" not in sent[0]
    # snake_case diff_filter rewritten as camelCase diffFilter
    assert sent[1]["diffFilter"] == "scope_files"
    assert "diff_filter" not in sent[1]
    # behavioral entries pass through untouched
    assert sent[2]["type"] == "behavioral"
    assert "cmd" not in sent[2]
    assert "diffFilter" not in sent[2]


# ── Sprint 3 / F-N4: fl_create passes cmd_template='schema-drift' verbatim ──


def test_fl_create_accepts_cmd_template_schema_drift():
    """validation_criteria entries with cmd_template='schema-drift' must arrive
    on the backend body unchanged so fl_validate can dispatch the F-N4
    built-in template (the snake_case → camelCase rewrite must only touch
    `diff_filter`; `cmd_template` is preserved verbatim)."""
    text, captured = _run_fl_create(
        validation_criteria=[
            {
                "id": "vc-schema-drift",
                "description": "no schema drift between init.sql and runtime ALTER",
                "type": "automated",
                "cmd_template": "schema-drift",
            },
        ],
    )
    assert "Error" not in text
    body = captured.get("body") or {}
    sent = body.get("validationCriteria")
    assert isinstance(sent, list) and len(sent) == 1
    assert sent[0]["cmd_template"] == "schema-drift"
    assert sent[0]["id"] == "vc-schema-drift"
    assert sent[0]["type"] == "automated"


def _run_fl_validate(server_data=None, server_status=200, **kwargs):
    """Invoke fl_validate with a mocked /feature-lists/<id>/validate POST and capture the body."""
    tools = make_tools()
    body = (
        {"data": server_data}
        if server_data is not None
        else {"data": {"results": [], "summary": {"pass": 0, "fail": 0, "skip": 0, "total": 0}}}
    )
    fake_resp = FakeResponse(server_status, body)
    captured = {}

    async def _run():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value

            async def _post(url, json=None, headers=None, timeout=None):
                captured["url"] = url
                captured["body"] = json
                captured["timeout"] = timeout
                return fake_resp

            instance.post = AsyncMock(side_effect=_post)
            base_kwargs = {"feature_list_id": "fl-test"}
            base_kwargs.update(kwargs)
            return await tools["fl_validate"](**base_kwargs)

    text = asyncio.run(_run())
    return text, captured


def test_fl_validate_cmd_only_renders_pass_fail_per_criterion():
    """A pure-cmd run: backend returns one pass + one fail; tool surfaces both verbatim."""
    server_data = {
        "projectPath": "/tmp/fl-fixture",
        "results": [
            {
                "criterionId": "vc-quality-check",
                "type": "automated",
                "status": "pass",
                "evidence": "exit=0\ncmd: npm run check\n--- stdout ---\nAll checks passed",
                "durationMs": 1234,
            },
            {
                "criterionId": "vc-broken-cmd",
                "type": "automated",
                "status": "fail",
                "evidence": "exit=1\ncmd: false\n--- stderr ---\n(no output)",
                "durationMs": 12,
            },
        ],
        "summary": {"pass": 1, "fail": 1, "skip": 0, "total": 2},
    }
    text, captured = _run_fl_validate(server_data=server_data)
    assert "fl-test/validate" in captured["url"]
    # body must be {} (no project_path override) — present but empty
    assert captured["body"] == {}
    # Per-criterion lines surface IDs, status, and evidence excerpts
    assert "vc-quality-check" in text
    assert "vc-broken-cmd" in text
    assert "pass" in text and "fail" in text
    assert "All checks passed" in text
    # Summary line
    assert "1 pass" in text and "1 fail" in text and "total 2" in text


def test_fl_validate_diff_filter_only_renders_pass_and_out_of_scope_fail():
    """diff_filter=scope_files: one pass (in-scope) and one fail (out-of-scope)."""
    server_data = {
        "projectPath": "/tmp/fl-fixture",
        "results": [
            {
                "criterionId": "vc-no-scope-creep",
                "type": "automated",
                "status": "pass",
                "evidence": "merge_base=abc1234\nchanged files: 1\n  + scope/file.ts",
                "durationMs": 88,
            },
            {
                "criterionId": "vc-scope-creep-detected",
                "type": "automated",
                "status": "fail",
                "evidence": (
                    "merge_base=abc1234\nchanged files: 2\n"
                    "out-of-scope files: 1\n  ✗ docs/UNRELATED.md"
                ),
                "durationMs": 92,
            },
        ],
        "summary": {"pass": 1, "fail": 1, "skip": 0, "total": 2},
    }
    text, _ = _run_fl_validate(server_data=server_data)
    assert "vc-no-scope-creep" in text
    assert "vc-scope-creep-detected" in text
    assert "docs/UNRELATED.md" in text
    assert "out-of-scope files: 1" in text
    assert "1 pass" in text and "1 fail" in text


def test_fl_validate_mixed_with_behavioral_skip():
    """Mixed cmd + diff_filter + behavioral; behavioral entries must surface as skip."""
    server_data = {
        "projectPath": "/tmp/fl-fixture",
        "results": [
            {
                "criterionId": "vc-quality-check",
                "type": "automated",
                "status": "pass",
                "evidence": "exit=0",
                "durationMs": 1000,
            },
            {
                "criterionId": "vc-no-scope-creep",
                "type": "automated",
                "status": "pass",
                "evidence": "merge_base=abc1234\nchanged files: 0",
                "durationMs": 50,
            },
            {
                "criterionId": "vc-ux-judgement",
                "type": "behavioral",
                "status": "skip",
                "evidence": "behavioral criterion — human / Planner review required",
                "durationMs": 0,
            },
        ],
        "summary": {"pass": 2, "fail": 0, "skip": 1, "total": 3},
    }
    text, captured = _run_fl_validate(
        server_data=server_data, project_path="/override/path"
    )
    # project_path override surfaces in the request body
    assert captured["body"] == {"projectPath": "/override/path"}
    assert "vc-ux-judgement" in text
    assert "behavioral" in text
    assert "skip" in text
    assert "2 pass" in text and "1 skip" in text and "total 3" in text


def test_fl_validate_handles_404_feature_list_not_found():
    """Backend 404 must surface a clear 'not found' error, not a stack trace."""
    text, _ = _run_fl_validate(server_data={}, server_status=404)
    assert "Error" in text
    assert "not found" in text


def test_fl_validate_empty_results_message():
    """Empty results (no validation_criteria) must produce a friendly message, not an empty render."""
    text, _ = _run_fl_validate(
        server_data={
            "projectPath": "/tmp/empty",
            "results": [],
            "summary": {"pass": 0, "fail": 0, "skip": 0, "total": 0},
        },
    )
    assert "No validation_criteria defined" in text
    assert "fl-test" in text


# ── Sprint 2 / F-I3-2: session_id → role-specific renames + deprecation ──
# Every renamed tool must:
#   (1) accept the new role-specific parameter without emitting any warning;
#   (2) accept the legacy `session_id` (or `related_session_id`) for back-compat
#       but emit a single-line deprecation warning on the harness_tools logger;
#   (3) when BOTH names are passed, the new name wins and no warning fires.
# Sprint 3 will physically remove the legacy parameters — until then the
# behaviour matrix below is the wire contract.


def _swallow_post(captured):
    """Build an httpx mock that swallows POSTs and surfaces empty GETs.

    Used by the deprecation cases below to drive each MCP tool just far
    enough that `_resolve_session_alias` runs (and emits or suppresses the
    deprecation warning) without depending on real backend state.
    """

    async def _get(url, params=None, headers=None, timeout=None):
        return FakeResponse(404, {"error": "not found"})

    async def _post(url, json=None, headers=None, timeout=None):
        captured.setdefault("posts", []).append({"url": url, "body": json})
        return FakeResponse(201, {"data": {"id": (json or {}).get("id", "rpt-x")}})

    return _get, _post


def _run_with_mocks(coro_factory):
    """Run an async closure inside a patched httpx.AsyncClient + return its result."""
    captured = {}
    _get, _post = _swallow_post(captured)

    async def _runner():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.get = AsyncMock(side_effect=_get)
            instance.post = AsyncMock(side_effect=_post)
            instance.put = AsyncMock(return_value=FakeResponse(200, {"data": {}}))
            instance.patch = AsyncMock(return_value=FakeResponse(200, {"data": {}}))
            instance.delete = AsyncMock(return_value=FakeResponse(200, {"data": {}}))
            return await coro_factory(instance)

    result = asyncio.run(_runner())
    return result, captured


# A table of (tool_key, new_kwarg, builder) — `builder` returns the kwargs dict
# for a call to `tools[tool_key]` given the session value to use.
# Each builder accepts a value-source argument (`legacy_only` | `new_only`
# | `both`) and the value(s) to thread through. Tools whose call shape needs
# extra args (e.g. report_eval has two ID params) are handled with bespoke
# helpers below.

ALIAS_TOOLS_SINGLE = [
    # (tool_key, new_name, extra_kwargs_builder)
    # safe_commit is intentionally excluded here — it shells out to git
    # which makes the per-iteration warning sweep brittle. It has its own
    # dedicated alias coverage via the existing _run_safe_commit helper
    # (now on the new caller_session_id name) plus a deprecation-only case
    # below using a real tmp_path.
    ("fl_create", "owner_session_id", lambda sid_kwarg: {
        "name": "test-fl",
        "features": [{"name": "f1"}],
        **sid_kwarg,
    }),
    ("fl_update", "caller_session_id", lambda sid_kwarg: {
        "feature_id": "fl-test-1",
        "status": "in_progress",
        **sid_kwarg,
    }),
    ("fl_get", "owner_session_id", lambda sid_kwarg: {
        **sid_kwarg,
    }),
    ("fl_stats", "owner_session_id", lambda sid_kwarg: {
        **sid_kwarg,
    }),
    ("report_gen", "generator_session_id", lambda sid_kwarg: {
        "payload": {"status": "completed"},
        **sid_kwarg,
    }),
    ("get_report", "target_session_id", lambda sid_kwarg: {
        **sid_kwarg,
    }),
    ("del_harness_session", "target_session_id", lambda sid_kwarg: {
        **sid_kwarg,
    }),
    ("report_validation", "validator_session_id", lambda sid_kwarg: {
        "payload": {"testResults": [], "summary": "ok"},
        **sid_kwarg,
    }),
]


def _invoke_alias_tool(tool_key, builder, sid_kwarg):
    """Drive `tools[tool_key]` once, returning whatever the tool returned (string)."""
    tools = make_tools()

    async def _runner(_instance):
        return await tools[tool_key](**builder(sid_kwarg))

    result, _captured = _run_with_mocks(_runner)
    return result


# --- (1) Legacy `session_id` emits a single deprecation warning per call ---

def test_session_id_alias_legacy_emits_deprecation_warning(caplog):
    """Each tool, when called with the legacy `session_id=...`, must log one
    deprecation warning naming both the tool and the new parameter name."""
    sample_id = "app-alias-test-1234"
    for tool_key, new_name, builder in ALIAS_TOOLS_SINGLE:
        caplog.clear()
        with caplog.at_level("WARNING", logger="harness_tools"):
            _invoke_alias_tool(tool_key, builder, {"session_id": sample_id})
        warnings = [
            rec for rec in caplog.records
            if rec.levelname == "WARNING" and "Deprecated" in rec.message
        ]
        assert warnings, (
            f"{tool_key}: expected a deprecation warning when called with legacy "
            f"`session_id=`, got none. Records: {caplog.records!r}"
        )
        msg = warnings[0].getMessage()
        # The warning must surface both the old and the new name so a
        # search through logs makes the migration step obvious.
        assert "session_id" in msg, f"{tool_key}: missing 'session_id' in {msg!r}"
        assert new_name in msg, f"{tool_key}: missing new name {new_name!r} in {msg!r}"


# --- (2) New role-specific name passes through silently ---

def test_session_id_alias_new_name_emits_no_warning(caplog):
    """Calling each tool with the new role-specific parameter must produce
    zero deprecation warnings — the migration sentinel for Sprint 3."""
    sample_id = "app-alias-test-newname"
    for tool_key, new_name, builder in ALIAS_TOOLS_SINGLE:
        caplog.clear()
        with caplog.at_level("WARNING", logger="harness_tools"):
            _invoke_alias_tool(tool_key, builder, {new_name: sample_id})
        bad = [
            rec for rec in caplog.records
            if rec.levelname == "WARNING" and "Deprecated" in rec.message
        ]
        assert not bad, (
            f"{tool_key}: unexpected deprecation warning when called with the "
            f"new name {new_name!r}: {[r.getMessage() for r in bad]}"
        )


# --- (3) Passing BOTH new and legacy: new wins, no warning ---

def test_session_id_alias_both_names_new_wins_silently(caplog):
    """When the caller passes BOTH the new and the legacy name on the same call,
    the new value wins and no deprecation warning is emitted."""
    for tool_key, new_name, builder in ALIAS_TOOLS_SINGLE:
        caplog.clear()
        with caplog.at_level("WARNING", logger="harness_tools"):
            _invoke_alias_tool(
                tool_key,
                builder,
                {new_name: "app-new-wins", "session_id": "app-legacy-loses"},
            )
        bad = [
            rec for rec in caplog.records
            if rec.levelname == "WARNING" and "Deprecated" in rec.message
        ]
        assert not bad, (
            f"{tool_key}: passing both names should be silent (new wins), "
            f"got warnings: {[r.getMessage() for r in bad]}"
        )


# --- (4) report_eval: two session params (evaluator + generator) ---

def _invoke_report_eval(eval_kwargs):
    """Drive submit_evaluation with whatever subset of session-name kwargs is passed."""
    tools = make_tools()
    base = {
        "payload": {"phase2": {"issues": []}},
        "recommendation": "approve",
        "feature_list_id": "fl-test",
    }
    base.update(eval_kwargs)

    async def _runner(_instance):
        return await tools["report_eval"](**base)

    result, _captured = _run_with_mocks(_runner)
    return result


def test_report_eval_legacy_session_id_warns(caplog):
    """Legacy `session_id=` on report_eval emits a deprecation warning naming evaluator_session_id."""
    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        _invoke_report_eval(
            {"session_id": "app-eval-legacy", "generator_session_id": "app-gen-1"}
        )
    warnings = [
        rec for rec in caplog.records
        if "Deprecated" in rec.message and "evaluator_session_id" in rec.getMessage()
    ]
    assert warnings, f"expected evaluator deprecation warning, got: {caplog.records!r}"


def test_report_eval_legacy_related_session_id_warns(caplog):
    """Legacy `related_session_id=` on report_eval emits a deprecation warning naming generator_session_id."""
    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        _invoke_report_eval(
            {"evaluator_session_id": "app-eval-1", "related_session_id": "app-gen-legacy"}
        )
    warnings = [
        rec for rec in caplog.records
        if "Deprecated" in rec.message and "generator_session_id" in rec.getMessage()
    ]
    assert warnings, f"expected generator deprecation warning, got: {caplog.records!r}"


def test_report_eval_new_names_silent(caplog):
    """Both new names — zero warnings; this is the migrated call shape."""
    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        _invoke_report_eval(
            {"evaluator_session_id": "app-eval-1", "generator_session_id": "app-gen-1"}
        )
    bad = [r for r in caplog.records if "Deprecated" in r.message]
    assert not bad, f"new-name-only call should be silent, got: {[r.getMessage() for r in bad]}"


# --- (5) add_criteria: introduced as new Sprint-2 alias (no legacy) ---

def test_add_criteria_accepts_caller_session_id(caplog):
    """add_criteria gained `caller_session_id` in Sprint 2 — it must be accepted silently."""
    tools = make_tools()

    async def _runner(instance):
        # /feature-lists/<id> GET (validator) → return 200 so add_criteria proceeds.
        async def _get(url, params=None, headers=None, timeout=None):
            return FakeResponse(200, {"data": {"id": "fl-test"}})
        instance.get = AsyncMock(side_effect=_get)
        return await tools["fl_add_criteria"](
            feature_list_id="fl-test",
            criteria=[{"id": "vc-x", "description": "X"}],
            caller_session_id="app-planner-1",
        )

    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        _run_with_mocks(_runner)
    bad = [r for r in caplog.records if "Deprecated" in r.message]
    assert not bad, f"new-name-only call should be silent, got: {[r.getMessage() for r in bad]}"


def test_add_criteria_legacy_session_id_warns(caplog):
    """Even though add_criteria never historically took `session_id`, the
    Sprint 2 contract accepts it as a legacy alias and emits a deprecation
    warning so callers migrating from the global rename are guided correctly."""
    tools = make_tools()

    async def _runner(instance):
        async def _get(url, params=None, headers=None, timeout=None):
            return FakeResponse(200, {"data": {"id": "fl-test"}})
        instance.get = AsyncMock(side_effect=_get)
        return await tools["fl_add_criteria"](
            feature_list_id="fl-test",
            criteria=[{"id": "vc-x", "description": "X"}],
            session_id="app-planner-legacy",
        )

    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        _run_with_mocks(_runner)
    warnings = [
        rec for rec in caplog.records
        if "Deprecated" in rec.message and "caller_session_id" in rec.getMessage()
    ]
    assert warnings, f"expected add_criteria caller deprecation warning, got: {caplog.records!r}"


# --- (6) Internal interop: the deprecation warning must use the harness_tools
# module logger so log filtering / level overrides keep working uniformly ---

def test_deprecation_warning_emits_on_harness_tools_logger(caplog):
    """The warning must be filed on the `harness_tools` logger so operators
    can suppress it project-wide via a single LOG_LEVEL override."""
    tools = make_tools()

    async def _runner(_instance):
        return await tools["get_report"](session_id="app-target-legacy")

    caplog.clear()
    with caplog.at_level("WARNING"):
        _run_with_mocks(_runner)
    relevant = [r for r in caplog.records if "Deprecated" in r.message]
    assert relevant, f"expected a deprecation record, got: {caplog.records!r}"
    assert any(r.name == "harness_tools" for r in relevant), (
        f"expected logger name 'harness_tools', got: {[r.name for r in relevant]}"
    )


# --- (7) safe_commit alias coverage with a real git fixture ---
# safe_commit shells out to git, so its alias-warning behaviour is verified
# against a real tmp_path repo rather than the in-memory ALIAS_TOOLS_SINGLE
# sweep above.


def test_safe_commit_legacy_session_id_warns_and_commits(tmp_path, caplog):
    """Legacy `session_id=` on safe_commit must:
       (1) emit a deprecation warning naming caller_session_id;
       (2) still commit the file (back-compat path is fully functional)."""
    _init_git_repo(tmp_path)
    (tmp_path / "legacy.py").write_text("legacy = 1\n")

    tools = make_tools()

    async def _run():
        return await tools["safe_commit"](
            session_id="app-gen-legacyalias",
            files=["legacy.py"],
            message="feat: legacy alias path [F-LEGACY]",
            project_path=str(tmp_path),
        )

    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        result = asyncio.run(_run())

    assert "Error" not in result, result
    assert _files_in_last_commit(tmp_path) == {"legacy.py"}
    warnings = [
        rec for rec in caplog.records
        if "Deprecated" in rec.message and "caller_session_id" in rec.getMessage()
    ]
    assert warnings, (
        f"expected safe_commit deprecation warning, got: {caplog.records!r}"
    )


def test_safe_commit_caller_session_id_silent(tmp_path, caplog):
    """New `caller_session_id=` on safe_commit produces zero deprecation warnings."""
    _init_git_repo(tmp_path)
    (tmp_path / "new.py").write_text("new = 1\n")

    caplog.clear()
    with caplog.at_level("WARNING", logger="harness_tools"):
        result = _run_safe_commit(
            tmp_path,
            session_id="app-gen-newalias",  # threaded into caller_session_id by the helper
            files=["new.py"],
            message="feat: new alias path [F-NEW]",
        )

    assert "Error" not in result, result
    bad = [r for r in caplog.records if "Deprecated" in r.message]
    assert not bad, (
        f"new-name-only safe_commit should be silent, got: "
        f"{[r.getMessage() for r in bad]}"
    )


# --- (8) F-I8-2: add_dep on_resolve parameter ---


def test_add_dep_passes_on_resolve_auto_dispatch_to_body():
    """`add_dep(on_resolve='auto_dispatch')` must transmit `onResolve: 'auto_dispatch'`
    in the HTTP POST body so the server can persist it on the dependency row.

    Sprint 3 F-I8-2 — this is the user-facing knob that opts a dep into the
    auto-dispatch path; without it the body would always reach the server with
    the default 'notify' and on_resolve would silently regress to Sprint 2.
    """
    captured = {}
    tools = make_tools()
    fake_resp = FakeResponse(201, {"id": "dep-test"})

    async def fake_post(self, url, json=None, **kw):
        captured["url"] = url
        captured["body"] = json
        return fake_resp

    async def _run():
        with patch("httpx.AsyncClient.post", fake_post):
            return await tools["add_dep"](
                source_type="feature_item",
                source_id="fl-x-2",
                depends_on_type="feature_item",
                depends_on_id="fl-x-1",
                on_resolve="auto_dispatch",
            )

    result = asyncio.run(_run())
    assert "Error" not in result, result
    assert captured["body"]["onResolve"] == "auto_dispatch", captured
    assert "on_resolve: auto_dispatch" in result, result


def test_add_dep_rejects_invalid_on_resolve():
    """Invalid `on_resolve` values (anything outside {'notify', 'auto_dispatch'})
    must return an Error string before any HTTP call goes out — keeps the
    server's enum invariant intact from the MCP boundary in."""
    called = {"n": 0}
    tools = make_tools()

    async def fake_post(self, url, json=None, **kw):
        called["n"] += 1
        return FakeResponse(201, {})

    async def _run():
        with patch("httpx.AsyncClient.post", fake_post):
            return await tools["add_dep"](
                source_type="feature_item",
                source_id="fl-x-2",
                depends_on_type="feature_item",
                depends_on_id="fl-x-1",
                on_resolve="garbage",
            )

    result = asyncio.run(_run())
    assert "Error" in result, result
    assert "on_resolve" in result, result
    assert "invalid" in result.lower(), result
    assert called["n"] == 0, "must short-circuit before HTTP"


# ── Sprint 4 / F-N1-fix: tighten specDrift keyword gate ──
# The Sprint 3 F-N1 gate triggered on ANY mention of "drift" or "spec" in
# discoveredIssues prose, which produced too many false positives (e.g.
# "wrote a unit test" or "the spec example JSON"). Sprint 4 tightens the
# keyword set to a small list of explicit drift phrases.


def test_submit_completion_allows_plain_test_word_in_discovered_issues():
    """A bare 'test' word in discoveredIssues must NOT trigger the specDrift gate."""
    payload = {
        "taskDescription": (
            "Wrote a unit test for the new validator that exercises the happy path and one failure mode"
        ),
        "acceptanceCriteria": ["pytest pass"],
        "status": "completed",
        "selfEvaluation": {"pytest": "pass"},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["wrote test"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["the test fixture is awkward"],
        },
    }
    text, captured = _run_report_gen(payload)
    assert "Error" not in text, text
    assert "Completion submitted" in text
    # POST must have happened (gate did NOT reject).
    assert "report_body" in captured


def test_submit_completion_allows_plain_spec_word_in_discovered_issues():
    """A bare 'spec' word in discoveredIssues must NOT trigger the specDrift gate."""
    payload = {
        "taskDescription": (
            "Implemented the validator according to the spec section 4b and verified the integration end to end"
        ),
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["implemented"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["the spec example JSON is missing a field"],
        },
    }
    text, captured = _run_report_gen(payload)
    assert "Error" not in text, text
    assert "Completion submitted" in text
    assert "report_body" in captured


def test_submit_completion_rejects_explicit_spec_drift_phrase():
    """An explicit 'spec drift' phrase WITHOUT structured specDrift must still reject."""
    payload = {
        "taskDescription": (
            "Refactored the validator and discovered the implementation diverges from the spec in subtle ways"
        ),
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "handoff": {
            "completedWork": ["refactored"],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["found a spec drift in §3c but did not file specDrift"],
        },
    }
    text, captured = _run_report_gen(payload)
    assert "Error" in text, text
    assert ("specDriftDeclared" in text) or ("specDrift" in text)
    # Must reject BEFORE any /reports POST.
    assert "report_body" not in captured


def test_submit_completion_allows_spec_drift_phrase_when_specDrift_provided():
    """An explicit drift phrase with structured payload.specDrift filled must pass."""
    payload = {
        "taskDescription": (
            "Refactored the validator and discovered the implementation diverges from the spec in subtle ways"
        ),
        "acceptanceCriteria": ["x"],
        "status": "completed",
        "selfEvaluation": {},
        "outputs": ["src/foo.ts"],
        "knownIssues": [],
        "specDrift": [
            {"specRef": "spec.md#3c", "impl": "X", "suggestion": "update spec"},
        ],
        "handoff": {
            "completedWork": [],
            "undoneWork": [],
            "commandsRun": [],
            "discoveredIssues": ["found spec drift in §3c — filed in specDrift"],
        },
    }
    text, captured = _run_report_gen(payload)
    assert "Error" not in text, text
    assert "Completion submitted" in text
    assert "report_body" in captured


# ─────────────────────────────────────────────────────────────────────────────
# Sprint 4 F-D1 — dispatch_brief write path through update_feature +
# create_feature_list. Without these, F-I8-2 auto-dispatch silently no-ops
# because feature_items.dispatch_brief is never written. The MCP layer must:
#   (a) accept `dispatch_brief=...` on update_feature and forward as JSON
#       body field `dispatchBrief` to the harness PUT route.
#   (b) reject briefs shorter than 50 chars before any HTTP call.
#   (c) propagate per-feature `dispatch_brief` (or camelCase alias) into the
#       POST body for /harness/feature-lists so the DB-layer INSERT can
#       persist into feature_items.dispatch_brief.
# ─────────────────────────────────────────────────────────────────────────────


def _run_update_feature(**kwargs):
    """Drive `update_feature` with mocked httpx and return (text, captured_put_body)."""
    tools = make_tools()
    captured = {}

    async def _put(url, json=None, headers=None, timeout=None):
        captured["url"] = url
        captured["body"] = json
        return FakeResponse(200, {"data": {}})

    async def _runner():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.put = AsyncMock(side_effect=_put)
            return await tools["fl_update"](**kwargs)

    text = asyncio.run(_runner())
    return text, captured


def _run_create_feature_list(**kwargs):
    """Drive `create_feature_list` with mocked httpx and return (text, captured_post_body)."""
    tools = make_tools()
    captured = {}

    async def _post(url, json=None, headers=None, timeout=None):
        captured["url"] = url
        captured["body"] = json
        return FakeResponse(200, {"data": {"id": (json or {}).get("id", "fl-x")}})

    async def _runner():
        with patch("httpx.AsyncClient") as MockClient:
            instance = MockClient.return_value.__aenter__.return_value
            instance.post = AsyncMock(side_effect=_post)
            return await tools["fl_create"](**kwargs)

    text = asyncio.run(_runner())
    return text, captured


def test_update_feature_writes_dispatch_brief():
    """update_feature(dispatch_brief=...) must forward as PUT body `dispatchBrief`."""
    brief = (
        "Auto-dispatch brief for F-D1 verification; long enough to clear the 50-char gate."
    )
    text, captured = _run_update_feature(
        feature_id="fl-test-1",
        status="pending",
        notes="set dispatch brief",
        caller_session_id="app-planner",
        dispatch_brief=brief,
    )
    assert "updated" in text.lower(), text
    assert captured["body"]["dispatchBrief"] == brief


def test_update_feature_rejects_short_dispatch_brief():
    """A dispatch brief shorter than 50 chars must be rejected before any HTTP call."""
    text, _ = _run_update_feature(
        feature_id="fl-test-1",
        status="pending",
        caller_session_id="app-planner",
        dispatch_brief="too short",
    )
    assert "dispatch_brief" in text, text
    assert ("too short" in text.lower()) or (">=" in text), text


def test_create_feature_list_propagates_dispatch_brief():
    """Per-feature `dispatch_brief` must surface as `dispatchBrief` in the POST body."""
    brief = (
        "Auto-dispatch brief that survives FL creation and lands on the feature "
        "item row for later auto-dispatch reads."
    )
    text, captured = _run_create_feature_list(
        name="d1-test",
        features=[
            {
                "name": "f1",
                "description": "x",
                "dispatch_brief": brief,
            }
        ],
        owner_session_id="app-planner",
    )
    assert ("created" in text.lower()) or ("fl-" in text.lower()), text
    feat_in_body = captured["body"]["features"][0]
    assert feat_in_body.get("dispatchBrief") == brief


def test_generator_brief_parity_keywords_exist():
    """
    F-D2 parity: TS dispatchAutoGenerator envelope and Python create_generator
    must share the same set of role-priming keywords so an auto-dispatched
    Generator behaves like a human-dispatched one. This pins the names that
    both sides must reference.
    """
    # Read Python create_generator implementation source — it is the human-dispatch baseline.
    py_path = Path(__file__).parent / "harness_tools.py"
    src = py_path.read_text()
    assert "create_generator" in src
    # Read TS dispatchAutoGenerator constants — assert symmetry.
    ts_path = (
        Path(__file__).parent.parent
        / "server"
        / "harness"
        / "routes"
        / "harness.ts"
    )
    ts_src = ts_path.read_text()
    for keyword in ("Mandatory Discipline", "safe_commit", "scope_files"):
        assert keyword in ts_src, f"TS envelope missing parity keyword: {keyword}"
