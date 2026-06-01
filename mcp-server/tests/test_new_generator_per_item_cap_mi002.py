"""Regression: MI-002 — new_generator max_iterations was an FL-global cap.

22-item FL with default max_iterations=3 hit the cap after 3 generators
even though each generator targeted a different item. This pins cap
behavior to per-item counting plus a top-level safety net.
"""

import sys
from pathlib import Path

# Ensure mcp-server root is on sys.path so `import harness_tools` works
# regardless of pytest's rootdir resolution.
ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from harness_tools import _evaluate_generator_cap  # noqa: E402


def _gen(item_id: str | None = None) -> dict:
    return {
        "role": "generator",
        "assigned_items": [item_id] if item_id else [],
    }


def test_legacy_path_caps_at_max_iterations():
    """When no target item is supplied, cap acts like the legacy FL-global cap."""
    sessions = [_gen() for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id=None,
        max_iterations=3,
        item_count=1,
        sessions=sessions,
    )
    assert status == "rejected"
    assert "max_iterations" in reason


def test_per_item_admits_when_other_items_consumed_cap():
    """22-item FL, max_iterations=3: item-1 used up cap; item-2 should still be admitted."""
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-2",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "ok", reason


def test_per_item_rejects_when_target_item_at_cap():
    """4th generator on item-1 with max_iterations=3 must be rejected."""
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-1",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "rejected"
    assert "item-1" in reason


def test_safety_net_triggers_at_max_iterations_x_item_count_plus_10():
    """22-item FL, max_iterations=3 → safety_cap = 3*22+10 = 76.

    Even spread evenly across items, the 76th generator is rejected by the
    safety net to bound runaway dispatch.
    """
    sessions = [_gen(f"item-{i % 22}") for i in range(76)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-3",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "rejected"
    assert "safety net" in reason


def test_single_item_fl_backward_compat():
    """1-item FL max_iterations=3: 4th generator on item-1 is rejected."""
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-1",
        max_iterations=3,
        item_count=1,
        sessions=sessions,
    )
    assert status == "rejected"


def test_single_item_fl_third_generator_ok():
    """1-item FL max_iterations=3: 3rd generator should still be admitted."""
    sessions = [_gen("item-1") for _ in range(2)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-1",
        max_iterations=3,
        item_count=1,
        sessions=sessions,
    )
    assert status == "ok", reason


def test_per_item_first_generator_on_new_item_ok():
    """22-item FL, max_iterations=3: 1st generator on item-2 is always ok."""
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-2",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "ok", reason
