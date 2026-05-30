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
            return await tools["report_eval"](
                session_id="app-eval-1",
                related_session_id="app-gen-1",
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


def _run_get_report(session_id="app-gen-1", type=None, server_data=None):
    """Invoke get_report with a mocked /reports/by-session route and capture the URL."""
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
            kwargs = {"session_id": session_id}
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
        session_id="app-gen-1", type="evaluation", server_data=server_data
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
    tools = make_tools()

    async def _run():
        return await tools["safe_commit"](
            session_id=session_id,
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


# ── Sprint 2 / I6: report_gen.payload.specDrift schema gate ──
# Optional field. When present, must be a list of {specRef, impl, suggestion}
# objects with non-empty string values. The field, when valid, is forwarded
# unchanged in the POST body so the Evaluator's phase2 spec-drift check can
# read it back via get_report.


def _run_report_gen(payload, feature_list_id=None):
    """Invoke report_gen (submit_completion) with mocked HTTP. Capture POST body."""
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
            kwargs = {"session_id": "app-gen-1", "payload": payload}
            if feature_list_id is not None:
                kwargs["feature_list_id"] = feature_list_id
            return await tools["report_gen"](**kwargs)

    text = asyncio.run(_run())
    return text, captured


def test_report_gen_accepts_payload_without_spec_drift():
    """Omitting specDrift must succeed (backward compatibility)."""
    payload = {"taskDescription": "did stuff", "status": "completed"}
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
        "taskDescription": "I6 spec drift",
        "status": "completed",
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
            return await tools["report_gen"](session_id="app-gen-1", payload=payload)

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


# ── fl_create: auto_dispatch_notify (F-I8) ──
# When the Planner sets auto_dispatch_notify=False, the backend skips the
# post-approval send_msg that notifies the Planner about newly-dispatchable
# items. Default (omitted) must stay True (notification enabled) so existing
# Planners don't lose the feature silently.


def _run_fl_create(post_status=201, post_body=None, **kwargs):
    """Invoke fl_create with mocked HTTP. Capture POST body to /feature-lists."""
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
                "session_id": "app-planner-1",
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
