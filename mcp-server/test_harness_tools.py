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
    """phase2.issues with a well-formed issue object must succeed."""
    payload = {
        "phase2": {
            "issues": [
                {
                    "severity": "high",
                    "category": "security",
                    "description": "SQL injection risk in user lookup",
                }
            ]
        }
    }
    result = _run_report_eval(payload)
    assert "Evaluation submitted" in result
    assert "Error" not in result

