"""Regression tests for harness_tools.py fl_get criteria rendering.

Bug 1: item.acceptanceCriteria stored as JSON string was iterated as a
       string, producing "Acceptance criteria (210):" (=str length) and
       one bullet per character.
Bug 2: FL.validationCriteria of Criterion objects was rendered via the
       wrong field (c.get("text")), producing "- None" for every entry.
"""

import json
import asyncio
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
