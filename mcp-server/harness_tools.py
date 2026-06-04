"""Harness Engineering MCP tools — feature list management and report storage.

============================================================================
SESSION/ID PARAMETER GLOSSARY (Sprint 2 I3-2 — role-specific aliases live;
                               legacy `session_id` deprecated, kept for back-
                               compat until Sprint 3 removal)
============================================================================

`session_id` was historically overloaded across MCP tools. Sprint 1 documented
the per-tool role; Sprint 2 (I3-2) introduces role-specific parameter names
on every tool. Both names are accepted in this sprint; passing the legacy
`session_id` (or `related_session_id` on submit_evaluation) emits a
deprecation warning via the module logger. Sprint 3 will remove the legacy
names entirely. New code MUST use the role-specific names below. When both
the new and legacy name are passed on the same call, the new name wins and
no warning is emitted.

Rename map (Sprint 2 I3-2):

  fl_create(session_id)              → owner_session_id      (Planner / FL owner)
  add_criteria(session_id)           → caller_session_id     (caller — Planner)
  fl_update(session_id)              → caller_session_id     (Generator/Planner)
  fl_get(session_id)                 → owner_session_id      (Planner / FL owner)
  fl_stats(session_id)               → owner_session_id      (Planner / FL owner)
  report_gen(session_id)             → generator_session_id  (caller / author)
  report_eval(session_id)            → evaluator_session_id  (caller / author)
  report_eval(related_session_id)    → generator_session_id  (target — reviewed)
  get_report(session_id)             → target_session_id     (reports owner)
  safe_commit(session_id)            → caller_session_id     (commit caller)
  del_harness_session(session_id)    → target_session_id     (record to drop)
  report_validation(session_id)      → validator_session_id  (caller / author)

Convention used in this glossary:

Convention used in this glossary:
  - "Planner"   = the orchestrator session that creates feature lists and
                  dispatches Generator/Evaluator/Validator children.
  - "Generator" = a child session that implements assigned feature items.
  - "Evaluator" = a child session that reviews Generator output.
  - "Validator" = a child session spawned by Evaluator to run E2E checks.
  - "caller"    = whichever session is invoking the tool right now.
  - "target"    = the session whose data you want to look up.

  All values are *app session IDs* (the `app-<uuid>` from <session-context>),
  not `harness_sessions.id`, unless the parameter name explicitly says
  `harness_session_id`.

Tool / parameter mapping (Sprint 2 I3-2; legacy `session_id` still accepted
with a deprecation warning until Sprint 3 removal):

  fl_create(owner_session_id)        -> Planner (FL owner; caller).
    (legacy: session_id)
  add_criteria(caller_session_id)    -> caller (typically Planner / FL owner).
    (legacy: session_id  — N/A historically; introduced in Sprint 2 I3-2)
  fl_update(caller_session_id)       -> caller (Generator or Planner — used
                                       for lock-conflict detection on the
                                       feature item).
    (legacy: session_id)
  fl_get(owner_session_id)           -> Planner (FL owner). Optional when
                                       feature_list_id is supplied.
    (legacy: session_id)
  fl_stats(owner_session_id)         -> Planner (FL owner). Optional when
                                       feature_list_id is supplied.
    (legacy: session_id)
  report_gen(generator_session_id)   -> Generator (caller / report author).
    (legacy: session_id)
  report_eval(evaluator_session_id)  -> Evaluator (caller / report author).
    (legacy: session_id)
  report_eval(generator_session_id)  -> Generator (the session being
                                       evaluated; target).
    (legacy: related_session_id)
  get_report(target_session_id)      -> target — any role whose reports you
                                       want to fetch (Generator, Evaluator,
                                       Validator, …).
    (legacy: session_id)
  report_validation(validator_session_id)
                                     -> Validator (caller / report author).
    (legacy: session_id)
  safe_commit(caller_session_id)     -> caller (Generator running the commit;
                                       used only to label the stash entry so
                                       concurrent Generators can tell their
                                       stashes apart).
    (legacy: session_id)
  new_generator(parent_app_session_id)  -> caller (typically Planner) — used
                                       so the spawned Generator can
                                       send_msg back.
  new_generator(previous_evaluation_session_id)
                                     -> Evaluator (the prior-iteration
                                       Evaluator whose failures seed the
                                       auto-heal fix-context).
  new_evaluator(generator_session_id)
                                     -> Generator (the target session being
                                       reviewed).
  new_evaluator(parent_app_session_id)  -> caller (typically Planner).
  new_validator(evaluator_session_id)
                                     -> Evaluator (the dispatcher of this
                                       Validator).
  new_validator(parent_app_session_id)  -> caller (typically Evaluator).
  del_harness_session(target_session_id)
                                     -> target harness session to soft-delete.
    (legacy: session_id)
  add_dep(source_id, depends_on_id)  -> entity IDs (FL `fl-…` or feature
                                       item `fl-…-N`); *not* session IDs.
  get_deps(source_id)                -> entity ID (FL or feature item);
                                       *not* a session ID.
  fl_create(features[].assigned_session_id)
                                     -> Generator (pre-assigned owner of a
                                       feature item).

Anything not listed here either takes no session/ID parameter or takes an
entity ID (`fl-…`, `fl-…-N`, `rpt-…`, `dep-…`) rather than a session ID.

This glossary is the source of truth for Sprint 2; updates here MUST be
mirrored into the per-function docstrings below.
============================================================================
"""

import asyncio
import json
import logging
import os
import re
import subprocess
import uuid
from pathlib import Path
from typing import Optional

import httpx

logger = logging.getLogger(__name__)


def _resolve_session_alias(
    tool_name: str,
    new_name: str,
    new_value: Optional[str],
    legacy_value: Optional[str],
) -> Optional[str]:
    """Pick the role-specific value over the legacy `session_id` value.

    Sprint 2 I3-2 deprecation helper. Returns whichever of the two values
    should be used downstream:

      * if `new_value` is provided, it wins (no warning — caller is already
        on the new name even if they also passed the legacy one);
      * else if `legacy_value` is provided, log a one-line deprecation
        warning naming the tool, the old name, the new name, and the
        Sprint 3 removal plan, then return `legacy_value`;
      * else return None (caller may then fall back to APP_SESSION_ID env).
    """
    if new_value is not None:
        return new_value
    if legacy_value is not None:
        logger.warning(
            "Deprecated: %s 'session_id' parameter is deprecated — use '%s' instead. "
            "Will be removed in Sprint 3.",
            tool_name,
            new_name,
        )
        return legacy_value
    return None


def _evaluate_generator_cap(
    *,
    feature_list_id: str,
    target_item_id: Optional[str],
    max_iterations: int,
    item_count: int,
    sessions: list[dict],
) -> tuple[str, str]:
    """Decide whether to admit a new generator session (MI-002 per-item cap).

    Pure function — no I/O. Called from ``new_generator`` after fetching the
    FL and existing harness sessions; isolated here so it can be unit-tested
    without HTTP / DB stubs.

    Args:
        feature_list_id: FL id, only used in rejection messages.
        target_item_id: The feature_item id this new generator would target
            (i.e. ``assigned_items[0]``) — or ``None`` for the legacy
            unscoped path (back-compat with the FL-global cap).
        max_iterations: FL ``maxIterations`` — now interpreted as
            retries-per-item, not FL-global total.
        item_count: Total items in the FL (used by the safety net only).
        sessions: Raw list of existing harness sessions for this FL, as
            returned from ``/api/internal/harness/sessions/by-feature-list``.
            Only entries with ``role == 'generator'`` are counted.

    Returns:
        ``('ok', '')`` when the new generator may proceed, or
        ``('rejected', <reason>)`` when it must be refused.

    Semantics (MI-002):
        * Safety net first: if total generator count is already
          ``max_iterations * max(item_count, 1) + 10`` or more, reject —
          even if per-item counts look fine. Defends against per-item logic
          bugs that could allow unbounded dispatch.
        * If ``target_item_id is None``: legacy FL-global cap — reject when
          total generator count >= ``max_iterations``.
        * If ``target_item_id`` is supplied: count generators whose
          ``assigned_items[0]`` equals ``target_item_id``; reject when
          per-item count >= ``max_iterations``.
    """
    generators = [s for s in sessions if s.get("role") == "generator"]
    total_count = len(generators)

    # Safety net first — defends against per-item logic bugs.
    safety_cap = max_iterations * max(item_count, 1) + 10
    if total_count >= safety_cap:
        return (
            "rejected",
            f"safety net: total generators ({total_count}) >= "
            f"max_iterations*item_count+10 ({safety_cap}) for FL {feature_list_id}",
        )

    if target_item_id is None:
        # Legacy / unscoped path: behave like the FL-global cap.
        if total_count >= max_iterations:
            return (
                "rejected",
                f"max_iterations reached ({total_count}/{max_iterations}) "
                f"for FL {feature_list_id}",
            )
        return ("ok", "")

    # Per-item path.
    def _first_assigned(s: dict) -> Optional[str]:
        items = s.get("assigned_items") or []
        if isinstance(items, list) and items:
            first = items[0]
            return first if isinstance(first, str) else None
        return None

    per_item = sum(1 for s in generators if _first_assigned(s) == target_item_id)
    if per_item >= max_iterations:
        return (
            "rejected",
            f"per-item max_iterations reached ({per_item}/{max_iterations}) "
            f"for item {target_item_id} (FL {feature_list_id})",
        )
    return ("ok", "")


# Role mapping for every MCP tool parameter that names a session or entity ID.
# Sprint 2 (I3-2) introduces role-specific parameter names alongside the
# legacy `session_id`. Entries below name BOTH the new (preferred) parameter
# and the legacy alias still accepted for back-compat until Sprint 3 removal.
#
# Key format: "<tool_name>.<parameter_name>" -> human-readable role label.
SESSION_ID_GLOSSARY: dict[str, str] = {
    # Feature-list lifecycle
    "fl_create.owner_session_id": "Planner (FL owner / caller's app session ID)",
    "fl_create.session_id (deprecated)": "Planner — legacy alias; use owner_session_id (removed in Sprint 3)",
    "fl_create.features[].assigned_session_id": "Generator (pre-assigned owner of the feature item)",
    "add_criteria.caller_session_id": "caller (typically Planner / FL owner adding criteria)",
    "fl_update.caller_session_id": "caller (Generator or Planner — used for lock-conflict detection)",
    "fl_update.session_id (deprecated)": "caller — legacy alias; use caller_session_id (removed in Sprint 3)",
    "fl_get.owner_session_id": "Planner (FL owner; optional when feature_list_id is supplied)",
    "fl_get.session_id (deprecated)": "Planner — legacy alias; use owner_session_id (removed in Sprint 3)",
    "fl_stats.owner_session_id": "Planner (FL owner; optional when feature_list_id is supplied)",
    "fl_stats.session_id (deprecated)": "Planner — legacy alias; use owner_session_id (removed in Sprint 3)",
    # Reporting
    "report_gen.generator_session_id": "Generator (caller / report author's app session ID)",
    "report_gen.session_id (deprecated)": "Generator — legacy alias; use generator_session_id (removed in Sprint 3)",
    "report_eval.evaluator_session_id": "Evaluator (caller / report author's app session ID)",
    "report_eval.session_id (deprecated)": "Evaluator — legacy alias; use evaluator_session_id (removed in Sprint 3)",
    "report_eval.generator_session_id": "Generator (target — the session being evaluated)",
    "report_eval.related_session_id (deprecated)": "Generator — legacy alias; use generator_session_id (removed in Sprint 3)",
    "report_validation.validator_session_id": "Validator (caller / report author's app session ID)",
    "report_validation.session_id (deprecated)": "Validator — legacy alias; use validator_session_id (removed in Sprint 3)",
    "get_report.target_session_id": "target — any role whose reports you want (Generator/Evaluator/Validator/…)",
    "get_report.session_id (deprecated)": "target — legacy alias; use target_session_id (removed in Sprint 3)",
    "safe_commit.caller_session_id": "caller (Generator running the commit; used only to label the stash entry)",
    "safe_commit.session_id (deprecated)": "caller — legacy alias; use caller_session_id (removed in Sprint 3)",
    # Session lifecycle
    "del_harness_session.target_session_id": "target harness session to soft-delete",
    "del_harness_session.session_id (deprecated)": "target — legacy alias; use target_session_id (removed in Sprint 3)",
    "new_generator.parent_app_session_id": "caller (typically Planner) — used for send_msg callback",
    "new_generator.previous_evaluation_session_id": "Evaluator (prior-iteration Evaluator; seeds auto-heal fix-context)",
    "new_evaluator.generator_session_id": "Generator (target — the session being reviewed)",
    "new_evaluator.parent_app_session_id": "caller (typically Planner) — used for send_msg callback",
    "new_validator.evaluator_session_id": "Evaluator (the dispatcher of this Validator)",
    "new_validator.parent_app_session_id": "caller (typically Evaluator) — used for send_msg callback",
    # Dependency graph — entity IDs, not session IDs
    "add_dep.source_id": "entity ID (FL `fl-…` or feature item `fl-…-N`); NOT a session ID",
    "add_dep.depends_on_id": "entity ID (FL `fl-…` or feature item `fl-…-N`); NOT a session ID",
    "get_deps.source_id": "entity ID (FL `fl-…` or feature item `fl-…-N`); NOT a session ID",
}


def get_tools(claude_code_ui_url: str, get_headers, log) -> dict:
    """Return {name: async_fn} without MCP registration."""

    async def _send_with_retry(
        client: httpx.AsyncClient,
        url: str,
        json_body: dict,
        headers: dict,
        max_attempts: int = 3,
        base_delay: float = 2.0,
    ) -> tuple[bool, str | None]:
        """
        POST with exponential backoff retry.
        Returns (success: bool, error_message: str | None).
        Retries only on 5xx and network errors (TimeoutException, ConnectError).
        2xx/3xx/4xx are not retried.
        """
        last_error: str | None = None
        for attempt in range(max_attempts):
            try:
                resp = await client.post(url, json=json_body, headers=headers, timeout=30.0)
                if resp.status_code < 500:  # 2xx/3xx/4xx — don't retry
                    return True, None
                last_error = f"HTTP {resp.status_code}"
            except (httpx.TimeoutException, httpx.ConnectError) as e:
                last_error = f"{type(e).__name__}: {e}"
            if attempt < max_attempts - 1:
                delay = base_delay * (2**attempt)
                log(f"Callback attempt {attempt + 1} failed ({last_error}), retrying in {delay}s...")
                await asyncio.sleep(delay)
        return False, f"failed after {max_attempts} attempts (last: {last_error})"

    async def _callback_planner(
        client: httpx.AsyncClient,
        feature_list_id: str,
        message: str,
    ) -> str:
        """Attempt to callback Planner via send_msg. Returns a status note string."""
        try:
            fl_resp = await client.get(
                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                headers=get_headers(),
                timeout=10.0,
            )
            if fl_resp.status_code != 200:
                return (
                    f"\nWarning: could not look up Planner info (HTTP {fl_resp.status_code}). "
                    "Planner can use get_report() to check status."
                )

            fl_data = fl_resp.json().get("data", {})
            planner_session_id = fl_data.get("sessionId")
            planner_project_path = fl_data.get("projectPath")

            if not planner_session_id or not planner_project_path:
                return (
                    "\nWarning: Planner session info not found in feature list. "
                    "Planner can use get_report() to check status."
                )

            success, err = await _send_with_retry(
                client,
                f"{claude_code_ui_url}/api/internal/sessions/{planner_session_id}/message",
                {
                    "projectPath": planner_project_path,
                    "message": message,
                    "fromProjectPath": os.getcwd(),
                    "fromSessionId": os.environ.get("APP_SESSION_ID", ""),
                },
                get_headers(),
            )
            if success:
                return "\nCallback sent to Planner."
            else:
                return (
                    f"\nWarning: callback to Planner failed ({err}). "
                    "Planner can use get_report() to check status."
                )
        except Exception as e:
            return (
                f"\nWarning: callback to Planner failed ({e}). "
                "Planner can use get_report() to check status."
            )

    async def _validate_feature_list(feature_list_id: str) -> str | None:
        """Validate that a feature list exists. Returns error message or None."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code == 404:
                    return f"Error: feature list '{feature_list_id}' not found."
                if resp.status_code != 200:
                    return f"Error: failed to validate feature list (HTTP {resp.status_code})."
                return None
        except Exception as e:
            return f"Error: failed to validate feature list ({e})."

    async def _get_feature_list_data(feature_list_id: str) -> dict | None:
        """Fetch full feature list data. Returns dict or None on failure."""
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code == 200:
                    return resp.json().get("data")
                return None
        except Exception:
            return None

    async def _get_feature_item_data(feature_item_id: str) -> dict | None:
        """Fetch feature item data by finding its parent FL. Returns item dict or None."""
        parts = feature_item_id.rsplit("-", 1)
        if len(parts) < 2:
            return None
        feature_list_id = parts[0]
        fl_data = await _get_feature_list_data(feature_list_id)
        if not fl_data:
            return None
        for item in fl_data.get("items", []):
            if item.get("id") == feature_item_id:
                return item
        return None

    def _estimate_tokens_from_files(
        file_paths: list[str], project_path: str | None = None
    ) -> dict:
        """Estimate token count from a list of file paths (supports glob patterns)."""
        base_dir = Path(project_path) if project_path else Path.cwd()
        resolved_files: list[dict] = []
        total_bytes = 0

        for pattern in file_paths:
            p = Path(pattern)
            if p.is_absolute():
                if "*" in pattern or "?" in pattern or "[" in pattern:
                    for match in Path(p.anchor).glob(str(p.relative_to(p.anchor))):
                        if match.is_file():
                            size = match.stat().st_size
                            resolved_files.append({"path": str(match), "bytes": size})
                            total_bytes += size
                elif p.is_file():
                    size = p.stat().st_size
                    resolved_files.append({"path": str(p), "bytes": size})
                    total_bytes += size
            else:
                if "*" in pattern or "?" in pattern or "[" in pattern:
                    for match in base_dir.glob(pattern):
                        if match.is_file():
                            size = match.stat().st_size
                            resolved_files.append({"path": str(match), "bytes": size})
                            total_bytes += size
                else:
                    resolved = base_dir / pattern
                    if resolved.is_file():
                        size = resolved.stat().st_size
                        resolved_files.append({"path": str(resolved), "bytes": size})
                        total_bytes += size

        estimated_tokens = int(total_bytes / 3.5) + 30_000

        if estimated_tokens < 40_000:
            budget_class = "XS"
            suggestion = "Fits comfortably in a single context window."
        elif estimated_tokens < 80_000:
            budget_class = "S"
            suggestion = "Fits in a single context window with room for reasoning."
        elif estimated_tokens < 150_000:
            budget_class = "M"
            suggestion = "Fills most of a context window. Consider splitting if possible."
        else:
            budget_class = "L"
            suggestion = "Exceeds safe context budget. Must be split into smaller sub-tasks."

        return {
            "files": resolved_files,
            "fileCount": len(resolved_files),
            "totalBytes": total_bytes,
            "estimatedTokens": estimated_tokens,
            "budgetClass": budget_class,
            "suggestion": suggestion,
        }

    async def _poll_session_id(
        client: httpx.AsyncClient, request_id: str, max_wait: int = 90, interval: int = 2
    ) -> str | None:
        """Poll for sessionId after session creation. Returns session_id or None."""
        waited = 0
        while waited < max_wait:
            await asyncio.sleep(interval)
            waited += interval
            try:
                status_response = await client.get(
                    f"{claude_code_ui_url}/api/internal/sessions/request/{request_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if status_response.status_code == 200:
                    status_data = status_response.json()
                    session_id = status_data.get("sessionId")
                    if session_id:
                        return session_id
            except Exception:
                pass  # Keep polling
        return None

    # -------------------------------------------------------------------------
    # Public tool functions
    # -------------------------------------------------------------------------

    async def create_feature_list(
        name: str,
        features: list[dict],
        owner_session_id: Optional[str] = None,
        session_id: Optional[str] = None,
        description: Optional[str] = None,
        brief: Optional[str] = None,
        scope_files: Optional[list[str]] = None,
        project_path: Optional[str] = None,
        validation_criteria: Optional[list[dict]] = None,
        max_iterations: Optional[int] = None,
        auto_dispatch_notify: Optional[bool] = None,
        spec_ref: Optional[str] = None,
    ) -> str:
        """
        Create a feature list to track implementation progress.

        **Deprecated 字段**: session_id → owner_session_id, will be removed in Sprint 3.

        **Role mapping**: `owner_session_id` here is the **Planner**'s app
        session ID (the FL owner / caller). Each `features[].assigned_session_id`
        is the **Generator**'s app session ID for that pre-assigned feature
        item. See module-level `SESSION_ID_GLOSSARY` for the full table.

        Each feature becomes a trackable item (pending -> in_progress -> completed).

        Args:
            name: A short name for this feature list (required).
            features: List of dicts with 'name' (required), 'description', 'acceptance_criteria', 'brief', 'scope_files', 'assigned_session_id'.
                'assigned_session_id' on each feature is the **Generator's app session ID** pre-assigned to that item.
            owner_session_id: **Planner's app session ID** (FL owner / caller). Defaults to APP_SESSION_ID env var.
            session_id: **Deprecated** alias for `owner_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
            description: Optional longer description of the feature list's purpose.
            brief: Optional FL-level task brief (goal, context, constraints).
            scope_files: Optional FL-level list of relevant file paths.
            project_path: Optional project path for context
            validation_criteria: Optional list of validation criteria dicts with 'id', 'description', and optional 'type' ('automated'|'behavioral')
            max_iterations: Optional per-item generator retry cap (default 3).
                Interpreted as the maximum number of Generator dispatches
                targeting a *single* feature item before the safety valve
                trips. A top-level safety net additionally caps the total
                generator count for the FL at ``max_iterations * item_count
                + 10`` to prevent runaway dispatch. MI-002 changed this from
                the legacy FL-global total cap.
            auto_dispatch_notify: When True (default), Planner is automatically
                notified via send_msg the moment a dependent feature item
                becomes dispatchable after this FL's evaluation is approved.
                Set False to opt out (useful for degenerate test cases).
            spec_ref: Optional path (relative to project root) to a spec
                document this FL implements (e.g.
                'docs/superpowers/specs/2026-05-30-foo.md#section-3'). When
                set, `fl_validate` can dispatch the `cmd_template='spec-drift'`
                built-in detector against it (Sprint 3 F-I6+I7).
        """
        try:
            resolved_session = _resolve_session_alias(
                "fl_create", "owner_session_id", owner_session_id, session_id
            )
            if not resolved_session or not resolved_session.strip():
                resolved_session = os.environ.get("APP_SESSION_ID", "")
            if not resolved_session or not resolved_session.strip():
                return "Error: owner_session_id is required. Pass it explicitly or ensure APP_SESSION_ID is set."
            resolved_session = resolved_session.strip()
            list_id = f"fl-{uuid.uuid4().hex[:12]}"
            converted_features = []
            for f in features:
                cf = {"name": f.get("name", "")}
                if f.get("description"):
                    cf["description"] = f["description"]
                if f.get("acceptance_criteria"):
                    cf["acceptanceCriteria"] = f["acceptance_criteria"]
                elif f.get("acceptanceCriteria"):
                    cf["acceptanceCriteria"] = f["acceptanceCriteria"]
                if f.get("brief"):
                    cf["brief"] = f["brief"]
                if f.get("scope_files"):
                    cf["scopeFiles"] = f["scope_files"]
                elif f.get("scopeFiles"):
                    cf["scopeFiles"] = f["scopeFiles"]
                if f.get("assigned_session_id"):
                    cf["assignedSessionId"] = f["assigned_session_id"]
                elif f.get("assignedSessionId"):
                    cf["assignedSessionId"] = f["assignedSessionId"]
                # F-D1 (Sprint 4): preserve per-feature dispatch_brief through to
                # the HTTP body so the harness route persists it into
                # feature_items.dispatch_brief, where F-I8-2 auto-dispatch reads.
                raw_brief = f.get("dispatch_brief") or f.get("dispatchBrief")
                if raw_brief is not None:
                    if not isinstance(raw_brief, str) or len(raw_brief.strip()) < 50:
                        return (
                            f"Error: features[{features.index(f)}].dispatch_brief is too short "
                            "(need >= 50 chars)."
                        )
                    if f.get("description") and raw_brief.strip() == str(f["description"]).strip():
                        return (
                            f"Error: features[{features.index(f)}].dispatch_brief must differ from "
                            "description (copy/paste is not a real auto-dispatch brief)."
                        )
                    cf["dispatchBrief"] = raw_brief
                converted_features.append(cf)

            body = {
                "id": list_id,
                "sessionId": resolved_session,
                "name": name,
                "description": description,
                "projectPath": project_path,
                "features": converted_features,
            }
            if brief is not None:
                body["brief"] = brief
            if scope_files is not None:
                body["scopeFiles"] = scope_files
            if validation_criteria is not None:
                # PGE F-I7: accept optional cmd / diff_filter on each criterion.
                # Convert snake_case to camelCase so the TypeScript backend can
                # read it back via the same Criterion shape that fl_validate
                # dispatches on.
                converted_criteria: list[dict] = []
                for raw in validation_criteria:
                    if not isinstance(raw, dict):
                        converted_criteria.append(raw)
                        continue
                    cc: dict = {}
                    for key, value in raw.items():
                        if key == "diff_filter":
                            cc["diffFilter"] = value
                        else:
                            cc[key] = value
                    converted_criteria.append(cc)
                body["validationCriteria"] = converted_criteria
            if max_iterations is not None:
                body["maxIterations"] = max_iterations
            else:
                # F-N2: auto-derive max_iterations from feature count when caller omits.
                # Formula: max(3, feature_count + 2). Single feature → 3 (back-compat).
                body["maxIterations"] = max(3, len(features) + 2)
            if auto_dispatch_notify is not None:
                body["autoDispatchNotify"] = auto_dispatch_notify
            if spec_ref is not None:
                # F-I6+I7: pass through to feature_lists.spec_ref column.
                body["specRef"] = spec_ref
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists",
                    json=body,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    data = response.json().get("data", {})
                    item_count = len(data.get("items", []))
                    return f"Feature list created!\n\nList ID: {list_id}\nName: {name}\nSession: {resolved_session}\nFeatures: {item_count} items\n\nUse get_feature_list or get_feature_stats to check progress."
                else:
                    return f"Error creating feature list: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def add_criteria(
        feature_list_id: str,
        criteria: list[dict],
        feature_id: Optional[str] = None,
        caller_session_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Add validation criteria to a feature list or a specific feature item.

        **Deprecated 字段**: session_id → caller_session_id, will be removed in Sprint 3.

        Each criterion has an 'id' and 'description', and an optional 'type' ('automated'|'behavioral').
        Criteria are used by the Evaluator to verify Generator work.

        **Role mapping**: `caller_session_id` is the **caller**'s app session
        ID (typically the Planner / FL owner). It is accepted for symmetry
        with the rest of the Sprint 2 I3-2 rename — the backend treats it
        purely as audit metadata and does not enforce a CAS check on it.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            feature_list_id: The feature list ID (e.g. 'fl-abc123').
            criteria: List of criterion dicts: [{id, description, type?}, ...]
            feature_id: Optional feature item ID. When provided, criteria are added to that
                        specific item's acceptance_criteria instead of the FL-level validation_criteria.
            caller_session_id: **Caller's app session ID** (typically Planner). Optional audit metadata.
            session_id: **Deprecated** alias for `caller_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        # Resolve the alias purely for deprecation-warning side effect; the
        # value itself is not forwarded to the backend on this route today
        # (the criteria-add endpoint doesn't gate on caller identity).
        _resolve_session_alias(
            "add_criteria", "caller_session_id", caller_session_id, session_id
        )

        try:
            body: dict = {"criteria": criteria}
            if feature_id is not None:
                body["featureId"] = feature_id
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/criteria",
                    json=body,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    count = response.json().get("criteriaCount", len(criteria))
                    return f"Validation criteria updated for {feature_list_id}.\nCriteria count: {count}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def update_feature(
        feature_id: str,
        status: str,
        notes: Optional[str] = None,
        caller_session_id: Optional[str] = None,
        session_id: Optional[str] = None,
        dispatch_brief: Optional[str] = None,
    ) -> str:
        """
        Update feature item status. Don't declare task complete while features are 'pending'.

        **Deprecated 字段**: session_id → caller_session_id, will be removed in Sprint 3.

        **Role mapping**: `caller_session_id` here is the **caller**'s app
        session ID (usually the Generator currently working on the item, or
        the Planner when reassigning) — used for lock-conflict detection.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            feature_id: Feature item ID (e.g. 'fl-abc123-1')
            status: pending | in_progress | completed | blocked | skipped
            notes: Optional status change explanation
            caller_session_id: **Caller's app session ID** (Generator or Planner) — required so the
                lock CAS check can detect concurrent writes. Without it, another
                session can clobber your update.
            session_id: **Deprecated** alias for `caller_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
            dispatch_brief: Sprint 4 F-D1 — auto-dispatch brief persisted to
                ``feature_items.dispatch_brief`` so F-I8-2 auto-dispatch can
                re-spawn this item without manual brief composition. Must be a
                string >= 50 characters (a notify-only stub is rejected).
        """
        try:
            resolved_session = _resolve_session_alias(
                "fl_update", "caller_session_id", caller_session_id, session_id
            )
            # F-D1 (Sprint 4): validate dispatch_brief shape before hitting HTTP.
            if dispatch_brief is not None:
                if not isinstance(dispatch_brief, str) or len(dispatch_brief.strip()) < 50:
                    return (
                        "Error: dispatch_brief is too short (need >= 50 chars). "
                        "Provide a self-contained brief that an auto-dispatched Generator could act on."
                    )
            body: dict = {"status": status, "notes": notes}
            if resolved_session:
                body["sessionId"] = resolved_session
            if dispatch_brief is not None:
                body["dispatchBrief"] = dispatch_brief
            async with httpx.AsyncClient() as client:
                response = await client.put(
                    f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_id}",
                    json=body,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return f"Feature {feature_id} updated to '{status}'."
                elif response.status_code == 404:
                    return f"Feature {feature_id} not found."
                elif response.status_code == 409:
                    return f"Conflict: feature {feature_id} is locked by another session. Use get_feature_list to check lock status."
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_feature_list(
        owner_session_id: Optional[str] = None,
        status: Optional[str] = None,
        feature_list_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Get a feature list, optionally filtered by status.

        **Deprecated 字段**: session_id → owner_session_id, will be removed in Sprint 3.

        **Role mapping**: `owner_session_id` here is the **Planner**'s app
        session ID (the FL owner). Prefer `feature_list_id` when you already
        know it — `owner_session_id` is the FL-by-owner lookup path.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            owner_session_id: The **Planner's app session ID** that owns the feature list (use this OR feature_list_id)
            status: Optional: pending | in_progress | completed | blocked | skipped
            feature_list_id: Direct feature list ID (e.g. fl-abc123). Prefer this when available.
            session_id: **Deprecated** alias for `owner_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_session = _resolve_session_alias(
            "fl_get", "owner_session_id", owner_session_id, session_id
        )
        if not resolved_session and not feature_list_id:
            return "Error: provide either owner_session_id (Planner's session ID) or feature_list_id"
        try:
            async with httpx.AsyncClient() as client:
                if feature_list_id:
                    req_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}"
                else:
                    req_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{resolved_session}"
                response = await client.get(req_url, headers=get_headers(), timeout=30.0)
                if response.status_code == 404:
                    lookup = feature_list_id or resolved_session
                    return f"No feature list found for {lookup}."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})
                items = data.get("items", [])
                if status:
                    items = [i for i in items if i.get("status") == status]

                lines = [f"Feature List: {data.get('id', 'unknown')} ({len(items)} items)"]

                def _normalize_criteria(raw):
                    """Coerce stored criteria (str JSON | list | None) into a list."""
                    if raw is None:
                        return []
                    if isinstance(raw, str):
                        try:
                            parsed = json.loads(raw)
                        except (ValueError, TypeError):
                            return [raw]
                        return parsed if isinstance(parsed, list) else [parsed]
                    if isinstance(raw, list):
                        return raw
                    return [raw]

                def _format_criterion(c):
                    """Render one criterion as 'id: description' / 'description' / str."""
                    if isinstance(c, dict):
                        desc = c.get("description") or c.get("text") or c.get("name")
                        cid = c.get("id")
                        if desc and cid:
                            return f"{cid}: {desc}"
                        return desc or cid or json.dumps(c, ensure_ascii=False)
                    return str(c)

                fl_vc = _normalize_criteria(data.get("validationCriteria"))
                if fl_vc:
                    lines.append(f"  Validation criteria ({len(fl_vc)}):")
                    for c in fl_vc:
                        lines.append(f"    - {_format_criterion(c)}")
                for item in items:
                    marker = {"completed": "\u2713", "in_progress": "\u2192", "blocked": "\u2717", "skipped": "\u2212"}.get(
                        item["status"], "\u25cb"
                    )
                    lines.append(f"  {marker} [{item['id']}] {item['name']} ({item['status']})")
                    if item.get("notes"):
                        lines.append(f"    Note: {item['notes']}")
                    ac = _normalize_criteria(item.get("acceptanceCriteria"))
                    if ac:
                        lines.append(f"    Acceptance criteria ({len(ac)}):")
                        for c in ac:
                            lines.append(f"      - {_format_criterion(c)}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_feature_stats(
        owner_session_id: Optional[str] = None,
        feature_list_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Get feature list stats (counts by status). Check before declaring task complete.

        **Deprecated 字段**: session_id → owner_session_id, will be removed in Sprint 3.

        **Role mapping**: `owner_session_id` here is the **Planner**'s app
        session ID (the FL owner). Prefer `feature_list_id` when you already
        know it. See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            owner_session_id: The **Planner's app session ID** that owns the feature list (use this OR feature_list_id)
            feature_list_id: Direct feature list ID (e.g. fl-abc123). Prefer this when available.
            session_id: **Deprecated** alias for `owner_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_session = _resolve_session_alias(
            "fl_stats", "owner_session_id", owner_session_id, session_id
        )
        if not resolved_session and not feature_list_id:
            return "Error: provide either owner_session_id (Planner's session ID) or feature_list_id"
        try:
            async with httpx.AsyncClient() as client:
                list_id = feature_list_id
                if not list_id:
                    list_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/by-session/{resolved_session}"
                    list_resp = await client.get(list_url, headers=get_headers(), timeout=30.0)
                    if list_resp.status_code == 404:
                        return f"No feature list found for session {resolved_session}."
                    if list_resp.status_code != 200:
                        return f"Error: HTTP {list_resp.status_code}"
                    list_id = list_resp.json().get("data", {}).get("id")
                    if not list_id:
                        return "Error: could not determine feature list ID"

                stats_url = f"{claude_code_ui_url}/api/internal/harness/feature-lists/{list_id}/stats"
                stats_resp = await client.get(stats_url, headers=get_headers(), timeout=30.0)
                if stats_resp.status_code != 200:
                    return f"Error: HTTP {stats_resp.status_code}"

                s = stats_resp.json().get("data", {})
                return (
                    f"Feature Stats:\n"
                    f"  Total: {s.get('total', 0)}\n"
                    f"  Completed: {s.get('completed', 0)}\n"
                    f"  In Progress: {s.get('inProgress', 0)}\n"
                    f"  Pending: {s.get('pending', 0)}\n"
                    f"  Blocked: {s.get('blocked', 0)}\n"
                    f"  Skipped: {s.get('skipped', 0)}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    async def submit_completion(
        generator_session_id: Optional[str] = None,
        payload: Optional[dict] = None,
        feature_list_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Submit Generator completion report.

        **Deprecated 字段**: session_id → generator_session_id, will be removed in Sprint 3.

        **Role mapping**: `generator_session_id` here is the **Generator**'s
        own app session ID (the caller / report author).
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        **Optional `payload.specDrift` (Sprint 2 / I6)**: when the Generator
        notices the spec and the implementation diverged, it must self-declare
        the drift here. Schema (validated when present):

            specDrift: list[
                {
                    "specRef": str,    # e.g. 'docs/.../spec.md#section'
                    "impl": str,       # what I actually did
                    "suggestion": str, # what the spec should say instead
                }
            ]

        Omitting the field (or passing an empty list) is fine — the Evaluator's
        phase2 spec-drift check will look for *undeclared* drift and only file
        a `medium` / `spec_drift` issue against that.

        Args:
            generator_session_id: **Generator's own app session ID** (caller / report author).
            payload: {taskDescription, acceptanceCriteria, status, selfEvaluation, outputs, knownIssues, specDrift?}
            feature_list_id: Optional associated feature list ID
            session_id: **Deprecated** alias for `generator_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_session = _resolve_session_alias(
            "report_gen", "generator_session_id", generator_session_id, session_id
        )
        if not resolved_session:
            return "Error: generator_session_id is required."
        if payload is None:
            return "Error: payload is required."
        try:
            # Validate optional specDrift field (Sprint 2 / I6).
            # Accepts: missing, None, or a list of {specRef, impl, suggestion}.
            spec_drift = payload.get("specDrift") if isinstance(payload, dict) else None
            if spec_drift is not None:
                if not isinstance(spec_drift, list):
                    return (
                        "Error: payload.specDrift must be a list of "
                        "{specRef, impl, suggestion} objects (or omitted)."
                    )
                for i, entry in enumerate(spec_drift):
                    if not isinstance(entry, dict):
                        return (
                            f"Error: payload.specDrift[{i}] must be an object with "
                            f"specRef/impl/suggestion, got {type(entry).__name__}."
                        )
                    missing = []
                    for field in ("specRef", "impl", "suggestion"):
                        value = entry.get(field)
                        if not isinstance(value, str) or not value.strip():
                            missing.append(field)
                    if missing:
                        return (
                            f"Error: payload.specDrift[{i}] missing or empty fields: "
                            f"{', '.join(missing)}. Each entry needs non-empty string "
                            f"specRef ('path/to/spec.md#section'), impl, and suggestion."
                        )

            # Sprint 3 F-N1: specDriftDeclared gate.
            # When discoveredIssues prose mentions 'drift' / 'spec' but the
            # structured payload.specDrift is empty AND the Generator has not
            # explicitly set payload.specDriftDeclared=true to acknowledge the
            # Rule 8 commit-gate sweep, reject before POST. Forces drifts into
            # the structured channel where the Evaluator can read them.
            spec_drift_declared = (
                bool(payload.get("specDriftDeclared"))
                if isinstance(payload, dict)
                else False
            )
            discovered_issues_text = ""
            handoff_obj = payload.get("handoff") if isinstance(payload, dict) else None
            if isinstance(handoff_obj, dict):
                di = handoff_obj.get("discoveredIssues") or []
                if isinstance(di, list):
                    discovered_issues_text = " ".join(str(x) for x in di).lower()
            # F-N1-fix (Sprint 4): tightened keyword set — only explicit "spec drift" phrases trigger the gate.
            # Bare "spec" or "test" matches generated too many false positives.
            _DRIFT_PHRASES = (
                "spec drift",
                "drift from spec",
                "does not match spec",
                "spec mismatch",
                "inconsistent with spec",
                "diverges from spec",
            )
            drift_mention = any(p in discovered_issues_text for p in _DRIFT_PHRASES)
            if drift_mention and not spec_drift and not spec_drift_declared:
                return (
                    "Error: discoveredIssues mentions 'drift' or 'spec' but payload.specDrift "
                    "is empty and specDriftDeclared is not true. If there is no drift, set "
                    "payload.specDriftDeclared=true to acknowledge. Otherwise fill payload.specDrift "
                    "with structured entries (specRef, impl, suggestion)."
                )

            # Sprint 3 F-N1/F-N5: placeholder taskDescription rejection.
            # Reject obvious placeholder values: too short, contains
            # 'placeholder'/'todo' tokens, or is literally 'test'.
            task_desc = (
                (payload.get("taskDescription") if isinstance(payload, dict) else "") or ""
            )
            if len(task_desc.strip()) < 50:
                return (
                    "Error: payload.taskDescription is too short "
                    f"(got {len(task_desc.strip())} chars, need >= 50)."
                )
            lowered = task_desc.lower()
            for placeholder in ("placeholder", "todo"):
                if placeholder in lowered:
                    return (
                        f"Error: payload.taskDescription contains placeholder token "
                        f"'{placeholder}'."
                    )
            if lowered.strip() == "test" or lowered.startswith("test "):
                return (
                    "Error: payload.taskDescription appears to be a placeholder ('test')."
                )

            # Sprint 3 F-N5: outputs (changedFiles) must be non-empty unless the
            # Generator explicitly declares noChangesIntended=true.
            outputs_val = (
                payload.get("outputs") if isinstance(payload, dict) else None
            )
            no_changes_intended = (
                bool(payload.get("noChangesIntended"))
                if isinstance(payload, dict)
                else False
            )
            if not no_changes_intended and (
                not isinstance(outputs_val, list) or len(outputs_val) == 0
            ):
                return (
                    "Error: payload.outputs is empty. Either list the files you changed, "
                    "or set payload.noChangesIntended=true to declare an investigation-only task."
                )

            feature_verification = None
            assigned_items: list[str] | None = None

            # Fetch session once to get both featureListId and assignedItems
            try:
                async with httpx.AsyncClient() as client:
                    session_resp = await client.get(
                        f"{claude_code_ui_url}/api/internal/harness/sessions/{resolved_session}",
                        headers=get_headers(),
                        timeout=30.0,
                    )
                    if session_resp.status_code == 200:
                        session_data = session_resp.json().get("data", {})
                        if not feature_list_id:
                            feature_list_id = session_data.get("featureListId")
                        assigned_items = session_data.get("assignedItems")
            except Exception:
                pass

            if feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        if assigned_items:
                            # Scoped validation: only check assigned items
                            fl_resp = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                                headers=get_headers(),
                                timeout=30.0,
                            )
                            if fl_resp.status_code == 200:
                                items = fl_resp.json().get("data", {}).get("items", [])
                                assigned_set = set(assigned_items)
                                my_items = [i for i in items if i["id"] in assigned_set]
                                pending = sum(1 for i in my_items if i["status"] == "pending")
                                in_progress = sum(1 for i in my_items if i["status"] == "in_progress")
                                if pending > 0 or in_progress > 0:
                                    return (
                                        f"Cannot submit completion: {pending} assigned feature(s) still pending, "
                                        f"{in_progress} still in progress.\n"
                                        f"Use update_feature() to mark each assigned item as completed/blocked/skipped "
                                        f"before calling submit_completion."
                                    )
                                feature_verification = "passed"
                            else:
                                feature_verification = f"failed:http_{fl_resp.status_code}"
                        else:
                            # Full validation: check all items (original behavior)
                            stats_resp = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                                headers=get_headers(),
                                timeout=30.0,
                            )
                            if stats_resp.status_code == 200:
                                s = stats_resp.json().get("data", {})
                                pending = s.get("pending", 0)
                                in_progress = s.get("inProgress", 0)
                                if pending > 0 or in_progress > 0:
                                    return (
                                        f"Cannot submit completion: {pending} feature(s) still pending, "
                                        f"{in_progress} still in progress.\n"
                                        f"Use update_feature() to mark each item as completed/blocked/skipped "
                                        f"before calling submit_completion."
                                    )
                                feature_verification = "passed"
                            else:
                                feature_verification = f"failed:http_{stats_resp.status_code}"
                except Exception as verify_err:
                    feature_verification = f"failed:{type(verify_err).__name__}"

            submission_payload = dict(payload)
            if feature_verification and feature_verification != "passed":
                submission_payload["_featureVerification"] = feature_verification

            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": resolved_session,
                        "type": "completion",
                        "payload": submission_payload,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    result_msg = f"Completion submitted!\n\nReport ID: {report_id}\nSession: {resolved_session}"

                    # Emit partial_completion_submitted if scoped completion
                    event_type = "completion_submitted"
                    if assigned_items and feature_list_id:
                        # Check if FL still has other pending/in_progress items
                        try:
                            stats_check = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if stats_check.status_code == 200:
                                full_stats = stats_check.json().get("data", {})
                                remaining = full_stats.get("pending", 0) + full_stats.get("inProgress", 0)
                                if remaining > 0:
                                    event_type = "partial_completion_submitted"
                        except Exception:
                            pass

                    # Record partial_completion_submitted event explicitly.
                    # Skip completion_submitted — the POST /harness/reports route already emits it.
                    if feature_list_id and event_type == "partial_completion_submitted":
                        try:
                            await client.post(
                                f"{claude_code_ui_url}/api/internal/harness/events",
                                json={
                                    "featureListId": feature_list_id,
                                    "eventType": event_type,
                                    "sessionId": resolved_session,
                                    "payload": {
                                        "reportId": report_id,
                                        "assignedItems": assigned_items,
                                    },
                                },
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception:
                            pass

                    # Collect metrics for this generator session
                    try:
                        metrics_id = f"met-{uuid.uuid4().hex[:12]}"
                        assigned_count = len(assigned_items) if assigned_items else 0
                        completed_count = 0
                        if assigned_items and feature_list_id:
                            fl_check = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if fl_check.status_code == 200:
                                fl_items = fl_check.json().get("data", {}).get("items", [])
                                assigned_set = set(assigned_items)
                                completed_count = sum(
                                    1 for i in fl_items
                                    if i["id"] in assigned_set and i["status"] == "completed"
                                )
                        elif feature_list_id:
                            stats_check = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/stats",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if stats_check.status_code == 200:
                                s = stats_check.json().get("data", {})
                                assigned_count = s.get("total", 0)
                                completed_count = s.get("completed", 0)

                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/metrics",
                            json={
                                "id": metrics_id,
                                "sessionId": resolved_session,
                                "featureListId": feature_list_id,
                                "role": "generator",
                                "itemsAssigned": assigned_count,
                                "itemsCompleted": completed_count,
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception as e:
                        logger.warning(f"Failed to collect generator metrics: {e}")

                    callback_note = ""
                    if feature_list_id:
                        completed_info = ""
                        if assigned_items:
                            completed_info = f" Completed assigned items: {', '.join(assigned_items)}."
                        callback_note = await _callback_planner(
                            client,
                            feature_list_id,
                            f"Generator completed work.{completed_info} Report ID: {report_id}. "
                            f"Use get_report(target_session_id='{resolved_session}', type='completion') to review.",
                        )

                    return result_msg + callback_note
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def submit_evaluation(
        evaluator_session_id: Optional[str] = None,
        generator_session_id: Optional[str] = None,
        payload: Optional[dict] = None,
        recommendation: Optional[str] = None,
        feature_list_id: Optional[str] = None,
        session_id: Optional[str] = None,
        related_session_id: Optional[str] = None,
    ) -> str:
        """
        Submit evaluation report after reviewing Generator's work.

        **Deprecated 字段**: session_id → evaluator_session_id; related_session_id → generator_session_id. Both will be removed in Sprint 3.

        **Role mapping**: `evaluator_session_id` is the **Evaluator**'s own
        app session ID (caller / report author); `generator_session_id` is
        the **Generator**'s app session ID (the target being evaluated).
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            evaluator_session_id: **Evaluator's own app session ID** (caller / report author).
            generator_session_id: **Generator's app session ID** (target — the session being evaluated).
            payload: Evaluation data (phases 1-3, issues, summary)
            recommendation: approve | require_fix | human_review
            feature_list_id: Optional feature list ID verified
            session_id: **Deprecated** alias for `evaluator_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
            related_session_id: **Deprecated** alias for `generator_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_evaluator = _resolve_session_alias(
            "report_eval", "evaluator_session_id", evaluator_session_id, session_id
        )
        resolved_generator = _resolve_session_alias(
            "report_eval", "generator_session_id", generator_session_id, related_session_id
        )
        if not resolved_evaluator:
            return "Error: evaluator_session_id is required."
        if not resolved_generator:
            return "Error: generator_session_id is required."
        if payload is None:
            return "Error: payload is required."
        if recommendation is None:
            return "Error: recommendation is required."
        try:
            if not feature_list_id:
                try:
                    async with httpx.AsyncClient() as client:
                        session_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{resolved_evaluator}",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if session_resp.status_code == 200:
                            session_data = session_resp.json().get("data", {})
                            feature_list_id = session_data.get("featureListId")
                except Exception:
                    pass

            # Validate structured issues in phase2 (spec §3b: issues key required, may be [])
            phase2 = payload.get("phase2", {})
            if isinstance(phase2, dict) and "issues" not in phase2:
                return (
                    "Error: payload.phase2.issues is required (may be []). "
                    "The 'issues' key must always be present per the evaluator schema."
                )
            issues = phase2.get("issues") if isinstance(phase2, dict) else None
            if issues is not None:
                if not isinstance(issues, list):
                    return "Error: payload.phase2.issues must be an array of issue objects."
                valid_severities = {"high", "medium", "low"}
                for i, issue in enumerate(issues):
                    if not isinstance(issue, dict):
                        return f"Error: payload.phase2.issues[{i}] must be an object, got {type(issue).__name__}."
                    required_fields = (
                        "severity",
                        "category",
                        "description",
                        "file",
                        "line",
                        "suggestion",
                    )
                    missing = []
                    for field in required_fields:
                        value = issue.get(field)
                        if value is None or (isinstance(value, str) and value.strip() == ""):
                            missing.append(field)
                    if missing:
                        return (
                            f"Error: payload.phase2.issues[{i}] missing required fields: {', '.join(missing)}. "
                            f"Each issue must have all six fields: severity ('high'|'medium'|'low'), "
                            f"category (string), description (string), file (string), line (number), suggestion (string)."
                        )
                    if issue["severity"] not in valid_severities:
                        return (
                            f"Error: payload.phase2.issues[{i}].severity must be 'high', 'medium', or 'low', "
                            f"got '{issue['severity']}'."
                        )

            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": resolved_evaluator,
                        "type": "evaluation",
                        "relatedSessionId": resolved_generator,
                        "payload": payload,
                        "recommendation": recommendation,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    result_msg = (
                        f"Evaluation submitted!\n\nReport ID: {report_id}\n"
                        f"Recommendation: {recommendation}\n"
                        f"Generator Session: {resolved_generator}"
                    )

                    # Collect metrics for this evaluator session
                    try:
                        metrics_id = f"met-{uuid.uuid4().hex[:12]}"
                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/metrics",
                            json={
                                "id": metrics_id,
                                "sessionId": resolved_evaluator,
                                "featureListId": feature_list_id,
                                "role": "evaluator",
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception as e:
                        logger.warning(f"Failed to collect evaluator metrics: {e}")

                    callback_note = ""
                    if feature_list_id:
                        # Build iteration context for auto-heal
                        iteration_context = ""
                        if recommendation == "require_fix":
                            try:
                                # Get current iteration from harness session
                                session_resp = await client.get(
                                    f"{claude_code_ui_url}/api/internal/harness/sessions/{resolved_generator}",
                                    headers=get_headers(),
                                    timeout=10.0,
                                )
                                current_iteration = 1
                                if session_resp.status_code == 200:
                                    current_iteration = session_resp.json().get("data", {}).get("iteration", 1)

                                # Get max_iterations and criteria from FL
                                fl_data = await _get_feature_list_data(feature_list_id)
                                max_iterations = 3
                                failed_criteria_summary = ""
                                if fl_data:
                                    max_iterations = fl_data.get("maxIterations", 3)
                                    criteria_results = payload.get("criteriaResults", [])
                                    failed = [r for r in criteria_results if r.get("verdict") == "fail"]
                                    if failed:
                                        failed_ids = ", ".join(r.get("criterionId", "?") for r in failed)
                                        failed_criteria_summary = f" Failed criteria: [{failed_ids}]."

                                can_retry = current_iteration < max_iterations
                                iteration_context = (
                                    f"\n\nIteration context: {current_iteration}/{max_iterations}."
                                    f"{failed_criteria_summary}"
                                    f" {'Auto-heal eligible — dispatch new Generator with fix context.' if can_retry else 'Max iterations reached — requires human_review.'}"
                                )
                            except Exception as e:
                                log(f"Warning: failed to build iteration context: {e}")

                        callback_note = await _callback_planner(
                            client,
                            feature_list_id,
                            f"Evaluator completed review. Report ID: {report_id}. "
                            f"Recommendation: {recommendation}. "
                            f"Use get_report(target_session_id='{resolved_evaluator}', type='evaluation') to review."
                            f"{iteration_context}",
                        )

                    return result_msg + callback_note
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_report(
        target_session_id: Optional[str] = None,
        type: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Get harness reports for a session.

        **Deprecated 字段**: session_id → target_session_id, will be removed in Sprint 3.

        **Role mapping**: `target_session_id` here is the **target** app
        session ID — i.e. *whose* reports you want to read (Generator,
        Evaluator, Validator, or any role that has filed a report). It is
        *not* the caller's session ID.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        **Multi-key fallback (Sprint 1 / I1)**: the server-side
        `getReportsBySession` query first looks `target_session_id` up as the
        report author (the `session_id` column) and, only if nothing is
        returned, falls back to matching it against `related_session_id`. So
        if you hold the Generator's app session ID, you can still retrieve
        the Evaluator's evaluation report that points back at that Generator
        without a second round-trip — existing callers that already pass the
        author's ID remain unaffected. When you only know the
        feature_list_id, prefer `list_reports(feature_list_id=...)` instead
        of guessing a session.

        Args:
            target_session_id: **Target's app session ID** (the role whose reports you want).
            type: Optional: 'completion' or 'evaluation'
            session_id: **Deprecated** alias for `target_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_session = _resolve_session_alias(
            "get_report", "target_session_id", target_session_id, session_id
        )
        if not resolved_session:
            return "Error: target_session_id is required."
        try:
            async with httpx.AsyncClient() as client:
                req_url = f"{claude_code_ui_url}/api/internal/harness/reports/by-session/{resolved_session}"
                params = {}
                if type:
                    params["type"] = type
                response = await client.get(
                    req_url, headers=get_headers(), params=params, timeout=30.0
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                reports = response.json().get("data", [])
                if not reports:
                    return f"No reports found for session {resolved_session}."

                lines = []
                for rpt in reports:
                    lines.append(f"Report: {rpt['id']} (type={rpt['type']})")
                    if rpt.get("recommendation"):
                        lines.append(f"  Recommendation: {rpt['recommendation']}")
                    lines.append(f"  Created: {rpt.get('createdAt', 'unknown')}")
                    payload_str = json.dumps(rpt.get('payload', {}), ensure_ascii=False)
                    if len(payload_str) > 4096:
                        payload_str = payload_str[:4096] + "... [truncated]"
                    lines.append(f"  Payload: {payload_str}")
                    lines.append("")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    async def list_reports(
        feature_list_id: str,
        type: Optional[str] = None,
    ) -> str:
        """
        List all harness reports filed under a feature list.

        **Role mapping**: this tool keys off `feature_list_id` (not
        `session_id`), so no role disambiguation is required. Use it as the
        Sprint 1 / I1 fallback when you only know the FL ID and would
        otherwise have to guess between the Generator's, Evaluator's, or
        Planner's app session ID. Returns every report (id / type /
        recommendation / timestamp) under the FL across roles, most recent
        first.

        Args:
            feature_list_id: The feature list ID (e.g. 'fl-abc123def456').
            type: Optional: 'completion' | 'evaluation' | 'validation' to filter.
        """
        try:
            async with httpx.AsyncClient() as client:
                req_url = (
                    f"{claude_code_ui_url}/api/internal/harness/reports/"
                    f"by-feature-list/{feature_list_id}"
                )
                params = {}
                if type:
                    params["type"] = type
                response = await client.get(
                    req_url, headers=get_headers(), params=params, timeout=30.0
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                reports = response.json().get("data", [])
                if not reports:
                    return f"No reports found for feature list {feature_list_id}."

                lines = [
                    f"Reports for feature list {feature_list_id} ({len(reports)} total):",
                    "",
                ]
                for rpt in reports:
                    lines.append(
                        f"Report: {rpt['id']} (type={rpt['type']}, "
                        f"session={rpt.get('sessionId', '?')})"
                    )
                    if rpt.get("recommendation"):
                        lines.append(f"  Recommendation: {rpt['recommendation']}")
                    if rpt.get("relatedSessionId"):
                        lines.append(f"  Related session: {rpt['relatedSessionId']}")
                    lines.append(f"  Created: {rpt.get('createdAt', 'unknown')}")
                    lines.append("")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    async def validate_feature_list_criteria(
        feature_list_id: str,
        project_path: Optional[str] = None,
    ) -> str:
        """
        PGE F-I7: execute the FL's validation_criteria (vc-*) and return per-criterion results.

        Each criterion is dispatched by type:
          - automated + cmd: run as `bash -c <cmd>` inside the FL's projectPath
            with a 5-minute timeout. Exit code 0 → pass; anything else → fail.
          - automated + diff_filter='scope_files': expand to
            `git diff <merge-base main HEAD>..HEAD --name-only` and assert
            every changed file ∈ FL.scope_files. Any file outside that set →
            fail; if no scope_files are defined → skip.
          - behavioral: skip (Planner / human reviewer must judge).
          - automated without cmd or diff_filter: skip.

        Args:
            feature_list_id: The FL whose validation criteria should be run.
            project_path: Optional override for the worktree to run criteria
                in. Defaults to the FL's stored projectPath.

        Returns:
            A human-readable table with per-criterion status and a summary
            line (pass / fail / skip / total).
        """
        try:
            body: dict = {}
            if project_path:
                body["projectPath"] = project_path
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/validate",
                    json=body,
                    headers=get_headers(),
                    timeout=10 * 60.0,  # generous — sandboxed cmd caps at 5min each
                )
                if resp.status_code == 404:
                    return f"Error: feature list '{feature_list_id}' not found."
                if resp.status_code != 200:
                    return f"Error: HTTP {resp.status_code} - {resp.text}"

                data = resp.json().get("data", {})
                results = data.get("results", []) or []
                summary = data.get("summary", {}) or {}
                resolved_path = data.get("projectPath", "?")

                if not results:
                    return (
                        f"Validation report for {feature_list_id} (worktree: {resolved_path})\n"
                        "No validation_criteria defined — nothing to execute."
                    )

                lines = [
                    f"Validation report for {feature_list_id} (worktree: {resolved_path})",
                    "",
                ]
                for r in results:
                    cid = r.get("criterionId", "?")
                    status = r.get("status", "?")
                    duration = r.get("durationMs", 0)
                    rtype = r.get("type", "unknown")
                    marker = {"pass": "✓", "fail": "✗", "skip": "−"}.get(
                        status, "?"
                    )
                    lines.append(f"  {marker} [{cid}] type={rtype} status={status} ({duration} ms)")
                    evidence = (r.get("evidence") or "").strip()
                    if evidence:
                        for ev_line in evidence.splitlines()[:8]:
                            lines.append(f"      {ev_line}")
                        if len(evidence.splitlines()) > 8:
                            lines.append(
                                f"      … (+{len(evidence.splitlines()) - 8} more evidence lines)"
                            )
                    lines.append("")

                lines.append(
                    f"Summary: {summary.get('pass', 0)} pass, "
                    f"{summary.get('fail', 0)} fail, "
                    f"{summary.get('skip', 0)} skip "
                    f"(total {summary.get('total', len(results))})"
                )
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    async def query_observability(
        query_type: str,
        query: str,
        source: Optional[str] = None,
        time_range: Optional[str] = None,
    ) -> str:
        """
        Query external observability data.

        Args:
            query_type: 'logs' | 'metrics' | 'events'
            query: Free-form query string
            source: Optional adapter (e.g. 'stripe', 'sentry')
            time_range: Optional range (e.g. '1h', '24h', '7d')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/observability/query",
                    json={
                        "source": source,
                        "queryType": query_type,
                        "query": query,
                        "timeRange": time_range,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json().get("data", {})
                    return f"Observability Result:\n{json.dumps(data, indent=2)}"
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def safe_commit(
        caller_session_id: Optional[str] = None,
        files: Optional[list[str]] = None,
        message: Optional[str] = None,
        project_path: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Safely commit a set of files in a worktree shared by multiple Generators.

        **Deprecated 字段**: session_id → caller_session_id, will be removed in Sprint 3.

        **Role mapping**: `caller_session_id` here is the **caller**'s own
        app session ID (the Generator running this commit). It is used only
        to label the stash entry so concurrent Generators can tell their
        stashes apart.

        Behavior:
          1. Validate that `files` is non-empty and every entry is a relative
             path (absolute paths and `.` / `-A` / `--all` style tokens are
             rejected to keep the commit set explicit).
          2. Detect any *other* unstaged or untracked files in the worktree
             that are NOT in `files`. If present, stash them (explicit paths
             only) under `safe-commit-<caller_session_id[:8]>` so the commit
             does not pick them up.
          3. `git add` the explicit `files` list and `git commit -m <message>`
             (hooks remain enabled -- no `--no-verify`).
          4. Whether the commit succeeded or failed, attempt to `git stash
             pop` any stash we created so the other Generators' WIP is
             restored. Pop errors (e.g. conflicts) are reported in the result.

        Args:
            caller_session_id: **Caller's own app session ID** -- used to label the stash.
            files: Explicit list of relative paths to commit. Required, non-empty.
            message: Commit message.
            project_path: Optional project root. Defaults to the current working directory.
            session_id: **Deprecated** alias for `caller_session_id` (Sprint 3 removal). Emits a deprecation warning when used.

        Returns:
            A human-readable summary line on success (commit sha, stash counts,
            pop status) or an error description on failure (rollback attempted).
        """
        resolved_session = _resolve_session_alias(
            "safe_commit", "caller_session_id", caller_session_id, session_id
        )
        if not resolved_session:
            return "Error: caller_session_id is required."
        if message is None:
            return "Error: message is required."
        resolved_path = project_path or os.getcwd()

        if not isinstance(files, list):
            return "Error: safe_commit 'files' must be a list of relative paths."
        if not files:
            return "Error: safe_commit requires a non-empty 'files' list."

        bad_tokens = {".", "-A", "--all", "-a", "*"}
        normalized: list[str] = []
        for f in files:
            if not isinstance(f, str) or not f.strip():
                return f"Error: safe_commit got an invalid file entry: {f!r}."
            f = f.strip()
            if f in bad_tokens:
                return (
                    f"Error: safe_commit refuses wildcard / catch-all tokens like '{f}'. "
                    "Pass explicit relative file paths only."
                )
            if os.path.isabs(f):
                return (
                    f"Error: safe_commit refuses absolute path '{f}'. "
                    "Use relative paths inside the worktree."
                )
            if f.startswith("-"):
                return (
                    f"Error: safe_commit refuses argument-like entry '{f}'. "
                    "Pass explicit relative file paths only."
                )
            normalized.append(f)

        files = normalized

        def _run_git(args: list[str]) -> subprocess.CompletedProcess:
            return subprocess.run(
                ["git"] + args,
                cwd=resolved_path,
                capture_output=True,
                text=True,
                check=False,
            )

        # 1. Discover "others" -- modified or untracked files NOT in `files`.
        files_set = {os.path.normpath(f) for f in files}

        modified = _run_git(["diff", "--name-only"])
        if modified.returncode != 0:
            return f"Error: 'git diff --name-only' failed: {modified.stderr.strip() or modified.stdout.strip()}"

        staged = _run_git(["diff", "--name-only", "--cached"])
        if staged.returncode != 0:
            return f"Error: 'git diff --name-only --cached' failed: {staged.stderr.strip() or staged.stdout.strip()}"

        untracked = _run_git(["ls-files", "--others", "--exclude-standard"])
        if untracked.returncode != 0:
            return f"Error: 'git ls-files --others' failed: {untracked.stderr.strip() or untracked.stdout.strip()}"

        candidate_paths: set[str] = set()
        for src in (modified.stdout, staged.stdout, untracked.stdout):
            for line in src.splitlines():
                line = line.strip()
                if line:
                    candidate_paths.add(os.path.normpath(line))

        others = sorted(candidate_paths - files_set)

        stash_label = f"safe-commit-{resolved_session[:8] if resolved_session else 'anon'}"
        stash_created = False
        our_stash_sha: Optional[str] = None

        def _list_stash_shas() -> list[str]:
            r = _run_git(["stash", "list", "--format=%H"])
            if r.returncode != 0:
                return []
            return [line.strip() for line in r.stdout.splitlines() if line.strip()]

        # 2. Stash "others" with explicit paths so our commit can't pick them up.
        if others:
            # Snapshot the stash list BEFORE pushing so we can detect whether
            # our push actually created a new entry. `git stash push -- <paths>`
            # exits 0 even when nothing was stashed ("No local changes to
            # save"); we must NOT subsequently pop whatever happens to sit at
            # stash@{0}, because the stash list is REPO-WIDE and may contain
            # foreign entries from other worktrees / unrelated branches.
            # (2026-06-04 incident: a 3-day-old stash from feature/v2-release-blockers
            # was applied onto an active sub-worktree, leaving conflict markers
            # in the Generator's source files.)
            before_shas = set(_list_stash_shas())

            stash_args = [
                "stash",
                "push",
                "-u",
                "-m",
                stash_label,
                "--",
            ] + others
            stash_result = _run_git(stash_args)
            if stash_result.returncode != 0:
                err = stash_result.stderr.strip() or stash_result.stdout.strip()
                return (
                    f"Error: failed to stash other files before commit: {err}. "
                    "No commit attempted."
                )

            after_shas = _list_stash_shas()
            new_shas = [s for s in after_shas if s not in before_shas]
            if new_shas:
                # Newest stash is at index 0 of the stash list. If multiple new
                # SHAs appeared (would require another process pushing a stash
                # to this same repo in the tiny window between before_shas and
                # after_shas), prefer the one whose label matches ours.
                our_stash_sha = new_shas[0]
                if len(new_shas) > 1:
                    list_with_msg = _run_git(["stash", "list", "--format=%H %gs"])
                    if list_with_msg.returncode == 0:
                        for line in list_with_msg.stdout.splitlines():
                            parts = line.split(" ", 1)
                            if len(parts) == 2 and stash_label in parts[1]:
                                our_stash_sha = parts[0]
                                break
                stash_created = True
            # else: push exited 0 but created no stash entry (paths became
            # clean between snapshot and push). Do NOT pop — there is nothing
            # of ours to restore, and popping would eat a foreign stash.

        # 3. Add + commit our explicit files.
        commit_sha: Optional[str] = None
        commit_error: Optional[str] = None

        try:
            add_result = _run_git(["add", "--"] + files)
            if add_result.returncode != 0:
                commit_error = (
                    f"git add failed: {add_result.stderr.strip() or add_result.stdout.strip()}"
                )
            else:
                commit_result = _run_git(["commit", "-m", message])
                if commit_result.returncode != 0:
                    commit_error = (
                        f"git commit failed: {commit_result.stderr.strip() or commit_result.stdout.strip()}"
                    )
                else:
                    sha_result = _run_git(["rev-parse", "HEAD"])
                    if sha_result.returncode == 0:
                        commit_sha = sha_result.stdout.strip()[:12]
        except Exception as e:
            commit_error = f"unexpected error during commit: {e}"

        # 4. Always try to restore OUR stash if we created one. Target by SHA
        #    via `apply <ref>` + `drop <ref>` so a concurrent stash push from
        #    a sibling worktree cannot trick us into popping THEIR stash.
        pop_status = "no stash"
        if stash_created and our_stash_sha:
            list_with_ref = _run_git(["stash", "list", "--format=%H %gd"])
            target_ref: Optional[str] = None
            if list_with_ref.returncode == 0:
                for line in list_with_ref.stdout.splitlines():
                    parts = line.split(" ", 1)
                    if len(parts) == 2 and parts[0] == our_stash_sha:
                        target_ref = parts[1].strip()
                        break
            if not target_ref:
                pop_status = (
                    f"ERROR: our stash {our_stash_sha[:12]} vanished from "
                    f"the stash list before pop — left in place"
                )
            else:
                apply_result = _run_git(["stash", "apply", target_ref])
                if apply_result.returncode != 0:
                    apply_err = apply_result.stderr.strip() or apply_result.stdout.strip()
                    pop_status = (
                        f"apply {target_ref} FAILED ({apply_err}); stash retained, "
                        f"drop manually after resolving conflicts"
                    )
                else:
                    drop_result = _run_git(["stash", "drop", target_ref])
                    if drop_result.returncode != 0:
                        drop_err = drop_result.stderr.strip() or drop_result.stdout.strip()
                        pop_status = (
                            f"popped OK from {target_ref} but drop failed "
                            f"({drop_err}); drop manually"
                        )
                    else:
                        pop_status = f"popped OK ({target_ref})"

        if commit_error:
            return (
                f"Error: {commit_error}; stashed {len(others)} other file(s); {pop_status}."
            )

        return (
            f"commit {commit_sha or 'unknown'}; "
            f"committed {len(files)} file(s); "
            f"stashed {len(others)} other(s); {pop_status}."
        )

    async def get_harness_timeline(
        feature_list_id: str,
    ) -> str:
        """
        Get PGE workflow timeline for a feature list.

        Shows all orchestration events (generator_started, completion_submitted, etc.)
        with timestamps, useful for understanding workflow progress and duration.

        Args:
            feature_list_id: The feature list ID (e.g. 'fl-abc123def456')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/events/{feature_list_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                events = response.json().get("data", [])
                if not events:
                    return f"No events found for feature list {feature_list_id}."

                lines = [f"PGE Timeline for {feature_list_id} ({len(events)} events):", ""]
                for evt in events:
                    ts = evt.get("createdAt", "unknown")
                    etype = evt.get("eventType", "unknown")
                    sid = evt.get("sessionId", "\u2014")
                    evt_payload = evt.get("payload")
                    payload_str = ""
                    if evt_payload:
                        raw = json.dumps(evt_payload, ensure_ascii=False)
                        if len(raw) > 200:
                            raw = raw[:200] + "..."
                        payload_str = f" | {raw}"
                    lines.append(f"  [{ts}] {etype} (session: {sid}){payload_str}")
                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    async def delete_feature_list(
        feature_list_id: str,
    ) -> str:
        """
        Soft-delete a feature list and all associated data (items, reports, events, sessions).

        Data is not permanently removed -- it is marked as deleted and excluded from queries.

        Args:
            feature_list_id: The feature list ID to delete (e.g. 'fl-abc123def456')
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Feature list {feature_list_id} not found or already deleted."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})
                deleted = data.get("deleted", 0)
                return f"Feature list {feature_list_id} soft-deleted ({deleted} records affected)."
        except Exception as e:
            return f"Error: {str(e)}"

    async def delete_harness_report(
        report_id: str,
    ) -> str:
        """
        Delete a harness report.

        Data is not permanently removed -- it is marked as deleted and excluded from queries.

        Args:
            report_id: The report ID to delete
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/reports/{report_id}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Report {report_id} not found or already deleted."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                return f"Report {report_id} soft-deleted."
        except Exception as e:
            return f"Error: {str(e)}"

    async def delete_harness_session(
        target_session_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Delete a harness session record.

        **Deprecated 字段**: session_id → target_session_id, will be removed in Sprint 3.

        **Role mapping**: `target_session_id` here is the **target** harness
        session to soft-delete (typically a Generator/Evaluator/Validator app
        session whose records should be hidden from queries).
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Data is not permanently removed -- it is marked as deleted and excluded from queries.

        Args:
            target_session_id: **Target's app session ID** (the harness session record to soft-delete).
            session_id: **Deprecated** alias for `target_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_session = _resolve_session_alias(
            "del_harness_session", "target_session_id", target_session_id, session_id
        )
        if not resolved_session:
            return "Error: target_session_id is required."
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{claude_code_ui_url}/api/internal/harness/sessions/{resolved_session}",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Harness session {resolved_session} not found or already deleted."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                return f"Harness session {resolved_session} soft-deleted."
        except Exception as e:
            return f"Error: {str(e)}"

    async def estimate_scope(
        file_paths: Optional[list[str]] = None,
        feature_list_id: Optional[str] = None,
        feature_item_id: Optional[str] = None,
        project_path: Optional[str] = None,
    ) -> str:
        """
        Estimate context budget for a set of files, a feature list, or a feature item.

        Helps Planners verify that sub-tasks fit within the target model's context window.

        Args:
            file_paths: Direct list of file paths (supports glob patterns like 'src/**/*.ts').
            feature_list_id: Get scope files from a feature list's scopeFiles field.
            feature_item_id: Get scope files from a feature item's scopeFiles field.
            project_path: Base directory for resolving relative paths. Defaults to cwd.
        """
        resolved_paths: list[str] = []

        if file_paths:
            resolved_paths = file_paths
        elif feature_list_id:
            fl_data = await _get_feature_list_data(feature_list_id)
            if not fl_data:
                return f"Error: feature list '{feature_list_id}' not found."
            scope = fl_data.get("scopeFiles")
            if not scope:
                return f"Feature list '{feature_list_id}' has no scopeFiles defined."
            resolved_paths = scope
        elif feature_item_id:
            item_data = await _get_feature_item_data(feature_item_id)
            if not item_data:
                return f"Error: feature item '{feature_item_id}' not found."
            scope = item_data.get("scopeFiles")
            if not scope:
                return f"Feature item '{feature_item_id}' has no scopeFiles defined."
            resolved_paths = scope
        else:
            return "Error: provide file_paths, feature_list_id, or feature_item_id."

        result = _estimate_tokens_from_files(resolved_paths, project_path)

        lines = [
            f"Scope Estimate ({result['fileCount']} files):",
            f"  Total size: {result['totalBytes']:,} bytes",
            f"  Estimated tokens: {result['estimatedTokens']:,} (incl. 30K system overhead)",
            f"  Budget class: {result['budgetClass']}",
            f"  Suggestion: {result['suggestion']}",
            "",
            "Files:",
        ]
        for f in result["files"][:20]:
            lines.append(f"  {f['path']} ({f['bytes']:,} bytes)")
        if result["fileCount"] > 20:
            lines.append(f"  ... and {result['fileCount'] - 20} more")

        return "\n".join(lines)

    async def set_budget_class(
        budget_class: str,
        feature_list_id: Optional[str] = None,
        feature_item_id: Optional[str] = None,
    ) -> str:
        """
        Set the budget class (context size category) for a feature list or feature item.

        Args:
            budget_class: XS | S | M | L
            feature_list_id: Set on a feature list.
            feature_item_id: Set on a feature item.
        """
        valid = {"XS", "S", "M", "L"}
        if budget_class not in valid:
            return f"Error: budget_class must be one of: {', '.join(sorted(valid))}. Got: '{budget_class}'"

        if not feature_list_id and not feature_item_id:
            return "Error: provide either feature_list_id or feature_item_id."

        try:
            async with httpx.AsyncClient() as client:
                if feature_list_id:
                    resp = await client.patch(
                        f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/budget-class",
                        json={"budgetClass": budget_class},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if resp.status_code == 404:
                        return f"Error: feature list '{feature_list_id}' not found."
                    if resp.status_code != 200:
                        return f"Error: HTTP {resp.status_code} - {resp.text}"
                    return f"Budget class set to '{budget_class}' for feature list '{feature_list_id}'."

                if feature_item_id:
                    resp = await client.patch(
                        f"{claude_code_ui_url}/api/internal/harness/feature-items/{feature_item_id}/budget-class",
                        json={"budgetClass": budget_class},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if resp.status_code == 404:
                        return f"Error: feature item '{feature_item_id}' not found."
                    if resp.status_code != 200:
                        return f"Error: HTTP {resp.status_code} - {resp.text}"
                    return f"Budget class set to '{budget_class}' for feature item '{feature_item_id}'."

                return "Error: provide either feature_list_id or feature_item_id."
        except Exception as e:
            return f"Error: {str(e)}"

    async def add_dependency(
        source_type: str,
        source_id: str,
        depends_on_type: str,
        depends_on_id: str,
        on_resolve: str = "notify",
    ) -> str:
        """
        Declare a dependency between two entities (feature lists or feature items).

        **Role mapping**: Neither `source_id` nor `depends_on_id` is a session
        ID — they are **entity IDs** (FL `fl-…` or feature item `fl-…-N`).
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        The source entity depends on the target entity -- it should not start until the target is done.

        Args:
            source_type: 'feature_list' or 'feature_item' -- the entity that has the dependency.
            source_id: **Entity ID** (e.g. 'fl-abc123' or 'fl-abc123-1') — NOT a session ID.
            depends_on_type: 'feature_list' or 'feature_item' -- the entity being depended upon.
            depends_on_id: **Entity ID** (e.g. 'fl-abc123' or 'fl-abc123-1') — NOT a session ID.
            on_resolve: 'notify' (default; Sprint 2 F-I8 behavior — notify Planner)
                or 'auto_dispatch' (F-I8-2 — automatically spawn a Generator for
                the source feature when all its dependencies resolve, falls back
                to notify-only on dispatch failure).
        """
        valid_types = {"feature_list", "feature_item"}
        if source_type not in valid_types:
            return f"Error: source_type must be one of: {', '.join(sorted(valid_types))}. Got: '{source_type}'"
        if depends_on_type not in valid_types:
            return f"Error: depends_on_type must be one of: {', '.join(sorted(valid_types))}. Got: '{depends_on_type}'"
        if source_id == depends_on_id:
            return "Error: an entity cannot depend on itself."
        if on_resolve not in {"notify", "auto_dispatch"}:
            return (
                f"Error: on_resolve must be 'notify' or 'auto_dispatch', "
                f"got: {on_resolve!r} (invalid)"
            )

        dep_id = f"dep-{uuid.uuid4().hex[:12]}"
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/dependencies",
                    json={
                        "id": dep_id,
                        "sourceType": source_type,
                        "sourceId": source_id,
                        "dependsOnType": depends_on_type,
                        "dependsOnId": depends_on_id,
                        "onResolve": on_resolve,
                    },
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code == 201:
                    return (
                        f"Dependency created!\n\n"
                        f"ID: {dep_id}\n"
                        f"{source_type} '{source_id}' depends on {depends_on_type} '{depends_on_id}'\n"
                        f"on_resolve: {on_resolve}\n"
                        f"Status: pending (auto-resolves when target completes)"
                    )
                else:
                    return f"Error: HTTP {resp.status_code} - {resp.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_dependencies(
        source_type: str,
        source_id: str,
    ) -> str:
        """
        Query dependencies for an entity. Shows what it depends on and whether each is resolved.

        **Role mapping**: `source_id` is an **entity ID** (FL `fl-…` or feature
        item `fl-…-N`) — NOT a session ID.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            source_type: 'feature_list' or 'feature_item'
            source_id: **Entity ID** of the entity to check dependencies for — NOT a session ID.
        """
        valid_types = {"feature_list", "feature_item"}
        if source_type not in valid_types:
            return f"Error: source_type must be one of: {', '.join(sorted(valid_types))}. Got: '{source_type}'"

        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/dependencies",
                    params={"sourceType": source_type, "sourceId": source_id},
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code != 200:
                    return f"Error: HTTP {resp.status_code} - {resp.text}"

                deps = resp.json().get("data", [])
                if not deps:
                    return f"No dependencies found for {source_type} '{source_id}'."

                pending = [d for d in deps if d.get("status") == "pending"]
                resolved = [d for d in deps if d.get("status") == "resolved"]

                lines = [f"Dependencies for {source_type} '{source_id}' ({len(deps)} total):"]
                for d in deps:
                    marker = "\u2713" if d["status"] == "resolved" else "\u25cb"
                    lines.append(
                        f"  {marker} depends on {d['dependsOnType']} '{d['dependsOnId']}' ({d['status']})"
                    )
                lines.append(f"\nSummary: {len(resolved)} resolved, {len(pending)} pending")
                if pending:
                    lines.append("\u26a0 Unresolved dependencies exist \u2014 blocked from starting.")
                else:
                    lines.append("\u2713 All dependencies resolved \u2014 ready to proceed.")

                return "\n".join(lines)
        except Exception as e:
            return f"Error: {str(e)}"

    async def validate_decomposition(
        feature_list_id: str,
        project_path: Optional[str] = None,
    ) -> str:
        """
        Validate task decomposition quality before dispatching Generators.

        Checks file conflicts, interface contracts, budget fitness, and assignment coverage.

        Args:
            feature_list_id: The feature list ID to validate.
            project_path: Optional project path for context.
        """
        fl_data = await _get_feature_list_data(feature_list_id)
        if not fl_data:
            return f"Error: feature list '{feature_list_id}' not found."

        items = fl_data.get("items", [])
        if not items:
            return f"Feature list '{feature_list_id}' has no items to validate."

        errors: list[str] = []
        warnings: list[str] = []
        infos: list[str] = []

        dep_map: dict[str, set[str]] = {}
        try:
            async with httpx.AsyncClient() as client:

                async def _fetch_item_deps(item_id: str) -> tuple[str, set[str]]:
                    resp = await client.get(
                        f"{claude_code_ui_url}/api/internal/harness/dependencies",
                        params={"sourceType": "feature_item", "sourceId": item_id},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if resp.status_code == 200:
                        deps = resp.json().get("data", [])
                        return item_id, {
                            d["dependsOnId"]
                            for d in deps
                            if d.get("dependsOnType") == "feature_item"
                        }
                    return item_id, set()

                results = await asyncio.gather(
                    *[_fetch_item_deps(item["id"]) for item in items]
                )
                dep_map = dict(results)
        except Exception:
            dep_map = {item["id"]: set() for item in items}

        def has_dependency_relation(a_id: str, b_id: str) -> bool:
            return b_id in dep_map.get(a_id, set()) or a_id in dep_map.get(b_id, set())

        # 1. File conflict check
        items_with_scope = [
            (item["id"], item["name"], set(item.get("scopeFiles") or []))
            for item in items
            if item.get("scopeFiles")
        ]
        for i in range(len(items_with_scope)):
            for j in range(i + 1, len(items_with_scope)):
                a_id, a_name, a_files = items_with_scope[i]
                b_id, b_name, b_files = items_with_scope[j]
                if not has_dependency_relation(a_id, b_id):
                    overlap = a_files & b_files
                    if overlap:
                        overlap_str = ", ".join(sorted(overlap)[:5])
                        if len(overlap) > 5:
                            overlap_str += f" (+{len(overlap) - 5} more)"
                        warnings.append(
                            f"File conflict: parallel items '{a_name}' ({a_id}) and '{b_name}' ({b_id}) "
                            f"share scope files: {overlap_str}"
                        )

        # 2. Interface contract completeness
        for item in items:
            item_deps = dep_map.get(item["id"], set())
            if item_deps:
                brief = (item.get("brief") or "").lower()
                if "interface contract" not in brief and "\u63a5\u53e3\u5951\u7ea6" not in brief:
                    dep_names = []
                    for dep_id in item_deps:
                        dep_item = next((it for it in items if it["id"] == dep_id), None)
                        dep_names.append(dep_item["name"] if dep_item else dep_id)
                    warnings.append(
                        f"Missing interface contract: '{item['name']}' ({item['id']}) depends on "
                        f"{', '.join(dep_names)} but its brief doesn't mention 'Interface Contract'"
                    )

        # 3. Budget fitness
        for item in items:
            bc = item.get("budgetClass")
            if bc == "L":
                errors.append(
                    f"Budget oversize: '{item['name']}' ({item['id']}) has budget_class=L \u2014 "
                    f"must be split into smaller sub-tasks"
                )
            elif bc == "M":
                warnings.append(
                    f"Budget caution: '{item['name']}' ({item['id']}) has budget_class=M \u2014 "
                    f"consider splitting if context gets tight"
                )

        # 4. Assignment coverage
        assigned = [it for it in items if it.get("assignedSessionId")]
        unassigned = [it for it in items if not it.get("assignedSessionId")]
        if assigned and unassigned:
            unassigned_names = ", ".join(
                f"'{it['name']}' ({it['id']})" for it in unassigned[:5]
            )
            if len(unassigned) > 5:
                unassigned_names += f" (+{len(unassigned) - 5} more)"
            infos.append(
                f"Partial assignment: {len(assigned)} items assigned, "
                f"{len(unassigned)} unassigned: {unassigned_names}"
            )

        # Build result
        lines = [f"Decomposition Validation for '{fl_data.get('name', feature_list_id)}' ({len(items)} items):", ""]

        if errors:
            lines.append(f"ERRORS ({len(errors)}):")
            for e in errors:
                lines.append(f"  \u2717 {e}")
            lines.append("")

        if warnings:
            lines.append(f"WARNINGS ({len(warnings)}):")
            for w in warnings:
                lines.append(f"  \u26a0 {w}")
            lines.append("")

        if infos:
            lines.append(f"INFO ({len(infos)}):")
            for info in infos:
                lines.append(f"  \u2139 {info}")
            lines.append("")

        if errors:
            verdict = "FAIL \u2014 fix errors before dispatching Generators"
        elif warnings:
            verdict = "WARN \u2014 review warnings; proceed with caution"
        else:
            verdict = "PASS \u2014 decomposition looks good"

        lines.append(f"Result: {verdict}")
        return "\n".join(lines)

    async def create_generator(
        feature_list_id: str,
        task: str,
        assigned_items: Optional[list[str]] = None,
        project_path: Optional[str] = None,
        model: str = "claude-opus-4-7",
        permission_mode: str = "bypass_all",
        parent_app_session_id: Optional[str] = None,
        parent_project_path: Optional[str] = None,
        previous_evaluation_session_id: Optional[str] = None,
        isolation: bool = True,
    ) -> str:
        """
        Create a Generator session with automatic role and feature-list injection.

        **Role mapping**:
          - `parent_app_session_id` is the **caller**'s app session ID
            (typically the Planner) — used so the spawned Generator can
            `send_msg` back.
          - `previous_evaluation_session_id` is the **Evaluator**'s app
            session ID from the previous iteration (seeds the auto-heal
            fix-context).
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Wraps create_session -- the Generator receives the full role template automatically.

        Cap semantics (MI-002): the FL's ``maxIterations`` is interpreted as
        a *per-item* retry cap — at most ``maxIterations`` Generator
        dispatches per individual feature item before the safety valve
        trips. A top-level safety net additionally rejects dispatch once the
        FL's total generator count reaches ``maxIterations * item_count +
        10``. When ``assigned_items`` is omitted, the legacy FL-global cap
        path is used (back-compat for 1-item FLs and untargeted callers).

        Args:
            feature_list_id: Required. The feature list ID to bind (e.g. 'fl-abc123').
            task: Required. Plain-text task description for the Generator.
            assigned_items: Optional list of feature item IDs this Generator should work on.
            project_path: Project path. Defaults to current working directory.
            model: Model to use. Default: claude-opus-4-7.
            permission_mode: Permission mode. Default: bypass_all.
            parent_app_session_id: **Caller's app session ID** (typically Planner) — for callback. From <session-context>.
            parent_project_path: Caller's project path (for callback). From <session-context>.
            previous_evaluation_session_id: Optional **Evaluator app session ID** from the previous iteration (for auto-heal fix context injection).
            isolation: F-I2-2. When True (default), harness creates an isolated git sub-worktree at <projectPath>/.subs/g-<sid8>/ for the Generator; commits land there and are cherry-picked back on submit_completion. Set False to opt out and run in the parent worktree (legacy behavior).
        """
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        resolved_project_path = project_path or os.getcwd()

        # Safety valve: MI-002 per-item cap + top-level safety net.
        try:
            fl_data = await _get_feature_list_data(feature_list_id)
            if fl_data:
                max_iterations = fl_data.get("maxIterations", 3)
                item_count = len(fl_data.get("items", []) or [])

                # Target item = first assigned_item when supplied. When not
                # supplied, fall back to the legacy FL-global cap path so the
                # 1-item-FL back-compat case is preserved.
                target_item_id: Optional[str] = None
                if assigned_items:
                    first = assigned_items[0]
                    if isinstance(first, str):
                        target_item_id = first

                # Count existing generator sessions for this FL.
                async with httpx.AsyncClient() as client:
                    sessions_resp = await client.get(
                        f"{claude_code_ui_url}/api/internal/harness/sessions/by-feature-list/{feature_list_id}",
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if sessions_resp.status_code == 200:
                        sessions = sessions_resp.json().get("data", [])
                        status, reason = _evaluate_generator_cap(
                            feature_list_id=feature_list_id,
                            target_item_id=target_item_id,
                            max_iterations=max_iterations,
                            item_count=item_count,
                            sessions=sessions,
                        )
                        if status == "rejected":
                            total_count = len(
                                [s for s in sessions if s.get("role") == "generator"]
                            )
                            # Emit max_iterations_reached event (kept for
                            # observability parity with the legacy cap).
                            try:
                                await client.post(
                                    f"{claude_code_ui_url}/api/internal/harness/events",
                                    json={
                                        "featureListId": feature_list_id,
                                        "eventType": "max_iterations_reached",
                                        "payload": {
                                            "currentIteration": total_count,
                                            "maxIterations": max_iterations,
                                            "targetItemId": target_item_id,
                                            "reason": reason,
                                        },
                                    },
                                    headers=get_headers(),
                                    timeout=10.0,
                                )
                            except Exception:
                                pass
                            return (
                                f"Safety valve triggered: {reason}.\n"
                                f"Recommendation: mark items completed via update_feature() "
                                f"and call fl_validate to finalize, pass an explicit "
                                f"assigned_items=[item-id] to target a different item, "
                                f"or increase max_iterations via fl_add_criteria."
                            )
        except Exception as e:
            log(f"Warning: safety valve check failed: {e}")

        dep_warnings: list[str] = []
        try:
            async with httpx.AsyncClient() as client:
                fl_deps_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/dependencies",
                    params={"sourceType": "feature_list", "sourceId": feature_list_id},
                    headers=get_headers(),
                    timeout=10.0,
                )
                if fl_deps_resp.status_code == 200:
                    fl_deps = fl_deps_resp.json().get("data", [])
                    pending_fl = [d for d in fl_deps if d.get("status") == "pending"]
                    if pending_fl:
                        targets = ", ".join(d["dependsOnId"] for d in pending_fl)
                        dep_warnings.append(
                            f"\u26a0 FL '{feature_list_id}' has {len(pending_fl)} unresolved FL-level dependency(ies): {targets}"
                        )

                if assigned_items:
                    for item_id in assigned_items:
                        item_deps_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/dependencies",
                            params={"sourceType": "feature_item", "sourceId": item_id},
                            headers=get_headers(),
                            timeout=10.0,
                        )
                        if item_deps_resp.status_code == 200:
                            item_deps = item_deps_resp.json().get("data", [])
                            pending_items = [d for d in item_deps if d.get("status") == "pending"]
                            if pending_items:
                                targets = ", ".join(d["dependsOnId"] for d in pending_items)
                                dep_warnings.append(
                                    f"\u26a0 Item '{item_id}' has {len(pending_items)} unresolved dependency(ies): {targets}"
                                )
        except Exception as e:
            log(f"Warning: dependency check failed: {e}")

        fl_brief = ""
        item_briefs = []
        try:
            async with httpx.AsyncClient() as client:
                fl_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if fl_resp.status_code == 200:
                    fl_data = fl_resp.json().get("data", {})
                    fl_brief = fl_data.get("brief") or ""

                    if assigned_items:
                        for item in fl_data.get("items", []):
                            if item["id"] in assigned_items and item.get("brief"):
                                item_briefs.append(f"### {item['name']}\n{item['brief']}")
        except Exception as e:
            log(f"Warning: failed to fetch FL data for brief injection: {e}")

        combined_brief = fl_brief
        if item_briefs:
            combined_brief += "\n\n## Item-Specific Context\n" + "\n\n".join(item_briefs)

        brief_text = ""
        if combined_brief.strip():
            brief_text = f"\n<task-brief>\n{combined_brief.strip()}\n</task-brief>\n"

        assigned_items_tag = ""
        if assigned_items:
            assigned_items_tag = f"\n<assigned-items>{', '.join(assigned_items)}</assigned-items>\n"

        # Fix context injection from previous evaluation
        fix_context_tag = ""
        if previous_evaluation_session_id:
            try:
                async with httpx.AsyncClient() as client:
                    eval_resp = await client.get(
                        f"{claude_code_ui_url}/api/internal/harness/reports/by-session/{previous_evaluation_session_id}",
                        params={"type": "evaluation"},
                        headers=get_headers(),
                        timeout=10.0,
                    )
                    if eval_resp.status_code == 200:
                        reports = eval_resp.json().get("data", [])
                        if reports:
                            eval_report = reports[-1]  # latest evaluation
                            eval_payload = eval_report.get("payload", {})
                            # Extract failed criteria
                            failed_criteria = [
                                r for r in eval_payload.get("criteriaResults", [])
                                if r.get("verdict") == "fail"
                            ]
                            # Extract issues
                            issues = eval_payload.get("issues", [])
                            fix_data = {
                                "previousEvaluationSessionId": previous_evaluation_session_id,
                                "recommendation": eval_report.get("recommendation"),
                                "failedCriteria": failed_criteria,
                                "issues": issues[:20],  # cap to prevent context overflow
                                "summary": eval_payload.get("summary", ""),
                            }
                            fix_json = json.dumps(fix_data, ensure_ascii=False, indent=2)
                            fix_context_tag = f"\n<fix-context>\n{fix_json}\n</fix-context>\n"

                            # Emit auto_heal_triggered event
                            try:
                                await client.post(
                                    f"{claude_code_ui_url}/api/internal/harness/events",
                                    json={
                                        "featureListId": feature_list_id,
                                        "eventType": "auto_heal_triggered",
                                        "payload": {
                                            "previousEvaluationSessionId": previous_evaluation_session_id,
                                            "failedCriteriaCount": len(failed_criteria),
                                            "issueCount": len(issues),
                                        },
                                    },
                                    headers=get_headers(),
                                    timeout=10.0,
                                )
                            except Exception:
                                pass
            except Exception as e:
                log(f"Warning: failed to inject fix context: {e}")

        # Convention injection: extract ## Conventions from FL brief
        conventions_tag = ""
        if fl_brief:
            conv_match = re.search(
                r'##\s*(?:Conventions|代码惯例)\s*\n(.*?)(?=\n##|\Z)',
                fl_brief,
                re.DOTALL,
            )
            if conv_match:
                conventions_content = conv_match.group(1).strip()
                if conventions_content:
                    conventions_tag = f"\n<codebase-conventions>\n{conventions_content}\n</codebase-conventions>\n"

        initial_message = (
            f"<role>generator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"{brief_text}"
            f"{assigned_items_tag}"
            f"{conventions_tag}"
            f"{fix_context_tag}\n"
            f"{task}"
        )

        if parent_app_session_id and parent_project_path:
            initial_message += (
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_app_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_msg(project_path=\"{parent_project_path}\", "
                f"app_session_id=\"{parent_app_session_id}\", message=<summary>).\n"
                "<!-- sender-type:session -->\n"
                "</system-reminder>"
            )

        try:
            async with httpx.AsyncClient() as client:
                create_body = {
                    "projectPath": resolved_project_path,
                    "message": initial_message,
                    "model": model,
                    "permissionPolicy": {"mode": permission_mode},
                    "fromProjectPath": os.getcwd(),
                }
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/sessions/create",
                    headers=get_headers(),
                    json=create_body,
                    timeout=30.0,
                )

                if response.status_code != 200:
                    return f"Error creating Generator session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get("requestId")
                session_id = data.get("sessionId")

                if not session_id and request_id:
                    session_id = await _poll_session_id(client, request_id)

                if session_id and assigned_items:
                    for item_id in assigned_items:
                        try:
                            await client.patch(
                                f"{claude_code_ui_url}/api/internal/harness/feature-items/{item_id}/assign",
                                json={"sessionId": session_id},
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception:
                            pass

                    # Transfer item locks from Planner to Generator
                    # so Generator can call fl_update without CAS conflict.
                    planner_session_id = parent_app_session_id or ""
                    if planner_session_id:
                        try:
                            await client.post(
                                f"{claude_code_ui_url}/api/internal/harness/feature-items/transfer-locks",
                                json={
                                    "itemIds": assigned_items,
                                    "fromSessionId": planner_session_id,
                                    "toSessionId": session_id,
                                },
                                headers=get_headers(),
                                timeout=10.0,
                            )
                        except Exception as e:
                            logger.warning(f"Lock transfer failed: {e}")

                    # Persist assigned_items on harness_sessions for scoped completion validation
                    try:
                        await client.patch(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{session_id}",
                            json={"assignedItems": assigned_items},
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception as e:
                        logger.warning(f"Failed to persist assigned_items: {e}")

                # F-I2-2: create Generator-level sub-worktree once we know the
                # appSessionId. Best-effort: failure leaves the Generator
                # running in the parent worktree (legacy behavior). Skipped
                # when caller passes isolation=False.
                sub_worktree_note = ""
                if session_id and isolation:
                    try:
                        sw_resp = await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/sub-worktree/create",
                            json={
                                "generatorSessionId": session_id,
                                "mainWorkdir": resolved_project_path,
                            },
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if sw_resp.status_code == 200:
                            sw_data = sw_resp.json().get("data", {})
                            sub_worktree_note = (
                                f"\nSub-worktree: {sw_data.get('subPath', '?')} "
                                f"(branch {sw_data.get('subBranch', '?')})"
                            )
                        else:
                            sub_worktree_note = (
                                f"\nSub-worktree: FAILED (HTTP {sw_resp.status_code}); "
                                f"Generator will run in main worktree"
                            )
                    except Exception as sw_err:
                        sub_worktree_note = (
                            f"\nSub-worktree: FAILED ({sw_err}); "
                            f"Generator will run in main worktree"
                        )

                assigned_info = ""
                if assigned_items:
                    assigned_info = f"\nAssigned Items: {', '.join(assigned_items)}"

                dep_warning_text = ""
                if dep_warnings:
                    dep_warning_text = "\n\nDependency Warnings:\n" + "\n".join(dep_warnings)

                return (
                    f"Generator session created!\n\n"
                    f"Request ID: {request_id}\n"
                    f"Session ID: {session_id or 'pending'}\n"
                    f"Feature List: {feature_list_id}"
                    f"{assigned_info}\n"
                    f"Project: {resolved_project_path}\n"
                    f"Model: {model}"
                    f"{sub_worktree_note}"
                    f"{dep_warning_text}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    async def create_evaluator(
        feature_list_id: str,
        generator_session_id: str,
        task: Optional[str] = None,
        project_path: Optional[str] = None,
        model: str = "claude-opus-4-7",
        permission_mode: str = "bypass_all",
        parent_app_session_id: Optional[str] = None,
        parent_project_path: Optional[str] = None,
    ) -> str:
        """
        Create an Evaluator session with automatic role, feature-list, and generator-session injection.

        **Role mapping**:
          - `generator_session_id` is the **Generator**'s app session ID
            (the target being reviewed).
          - `parent_app_session_id` is the **caller**'s app session ID
            (typically the Planner) — used so the spawned Evaluator can
            `send_msg` back.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Wraps create_session -- the Evaluator receives the full role template automatically.

        Args:
            feature_list_id: Required. The feature list ID to bind (e.g. 'fl-abc123').
            generator_session_id: Required. **Generator's app session ID** (target — the session to review).
            task: Optional extra review instructions. Defaults to standard review prompt.
            project_path: Project path. Defaults to current working directory.
            model: Model to use. Default: claude-opus-4-7.
            permission_mode: Permission mode. Default: bypass_all (Evaluator has full access).
            parent_app_session_id: **Caller's app session ID** (typically Planner) — for callback. From <session-context>.
            parent_project_path: Caller's project path (for callback). From <session-context>.
        """
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        resolved_project_path = project_path or os.getcwd()
        resolved_task = task or "\u8bf7\u8bc4\u5ba1 Generator \u7684\u5b9e\u73b0\u3002"

        # Fetch validation criteria from the feature list
        criteria_tag = ""
        try:
            fl_data = await _get_feature_list_data(feature_list_id)
            if fl_data:
                criteria = fl_data.get("validationCriteria")
                if criteria:
                    criteria_json = json.dumps(criteria, ensure_ascii=False, indent=2)
                    criteria_tag = f"\n<validation-criteria>\n{criteria_json}\n</validation-criteria>\n"
        except Exception as e:
            log(f"Warning: failed to fetch validation criteria: {e}")

        # Compression-aware review: check if Generator experienced context compression
        compression_tag = ""
        try:
            async with httpx.AsyncClient() as client:
                metrics_resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/metrics/{generator_session_id}",
                    headers=get_headers(),
                    timeout=10.0,
                )
                if metrics_resp.status_code == 200:
                    metrics_data = metrics_resp.json().get("data", {})
                    if metrics_data.get("contextCompressed"):
                        compression_tag = (
                            "\n<compression-warning>\n"
                            "The Generator session experienced context compression during execution.\n"
                            "Pay extra attention to:\n"
                            "1. Consistency between early-completed and late-completed items\n"
                            "2. Whether design decisions from early items are reflected in later items\n"
                            "3. Naming consistency, import patterns, and error handling across all items\n"
                            "4. Missing integration between items that should reference each other\n"
                            "</compression-warning>\n"
                        )
        except Exception as e:
            log(f"Warning: failed to check compression metrics: {e}")

        initial_message = (
            f"<role>evaluator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"<generator-session>{generator_session_id}</generator-session>\n"
            f"{criteria_tag}"
            f"{compression_tag}\n"
            f"{resolved_task}"
        )

        if parent_app_session_id and parent_project_path:
            initial_message += (
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_app_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_msg(project_path=\"{parent_project_path}\", "
                f"app_session_id=\"{parent_app_session_id}\", message=<summary>).\n"
                "<!-- sender-type:session -->\n"
                "</system-reminder>"
            )

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/sessions/create",
                    headers=get_headers(),
                    json={
                        "projectPath": resolved_project_path,
                        "message": initial_message,
                        "model": model,
                        "permissionPolicy": {"mode": permission_mode},
                        "fromProjectPath": os.getcwd(),
                    },
                    timeout=30.0,
                )

                if response.status_code != 200:
                    return f"Error creating Evaluator session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get("requestId")
                session_id = data.get("sessionId")

                if not session_id and request_id:
                    session_id = await _poll_session_id(client, request_id)

                return (
                    f"Evaluator session created!\n\n"
                    f"Request ID: {request_id}\n"
                    f"Session ID: {session_id or 'pending'}\n"
                    f"Feature List: {feature_list_id}\n"
                    f"Generator: {generator_session_id}\n"
                    f"Project: {resolved_project_path}\n"
                    f"Model: {model}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    async def create_validator(
        feature_list_id: str,
        evaluator_session_id: str,
        test_plan: list[dict],
        app_url: Optional[str] = None,
        project_path: Optional[str] = None,
        model: str = "claude-opus-4-7",
        permission_mode: str = "bypass_all",
        parent_app_session_id: Optional[str] = None,
        parent_project_path: Optional[str] = None,
    ) -> str:
        """
        Create a Validator session for browser E2E testing.

        **Role mapping**:
          - `evaluator_session_id` is the **Evaluator**'s app session ID
            (the dispatcher of this Validator).
          - `parent_app_session_id` is the **caller**'s app session ID
            (typically the Evaluator) — used so the spawned Validator can
            `send_msg` back.
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Spawned by Evaluator to validate behavioral criteria requiring browser interaction.

        Args:
            feature_list_id: Required. The feature list being validated.
            evaluator_session_id: Required. **Evaluator's app session ID** (dispatcher of this Validator).
            test_plan: Required. List of test cases derived from criteria.
                Each item: {"criterionId": "vc-3", "description": "...", "steps": ["..."], "expected": "..."}
            app_url: Optional application URL to test against.
            project_path: Project path. Defaults to current working directory.
            model: Model to use. Default: claude-opus-4-7.
            permission_mode: Default: bypass_all (browser interaction requires full access).
            parent_app_session_id: **Caller's app session ID** (typically Evaluator) — for callback.
            parent_project_path: Caller's project path (for callback).
        """
        validation_err = await _validate_feature_list(feature_list_id)
        if validation_err:
            return validation_err

        resolved_project_path = project_path or os.getcwd()

        # Build test plan tag
        test_plan_json = json.dumps(test_plan, ensure_ascii=False, indent=2)
        test_plan_tag = f"\n<validation-test-plan>\n{test_plan_json}\n</validation-test-plan>\n"

        app_url_info = ""
        if app_url:
            app_url_info = f"\nApplication URL: {app_url}\n"

        initial_message = (
            f"<role>validator</role>\n"
            f"<feature-list>{feature_list_id}</feature-list>\n"
            f"{test_plan_tag}"
            f"{app_url_info}\n"
            f"请按照测试计划逐条执行浏览器 E2E 验证。Evaluator session: {evaluator_session_id}"
        )

        if parent_app_session_id and parent_project_path:
            initial_message += (
                "\n<system-reminder>\n"
                f"<!-- session-identity:parent session={parent_app_session_id} project={parent_project_path} -->\n"
                f"When done, reply via send_msg(project_path=\"{parent_project_path}\", "
                f"app_session_id=\"{parent_app_session_id}\", message=<summary>).\n"
                "<!-- sender-type:session -->\n"
                "</system-reminder>"
            )

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/sessions/create",
                    headers=get_headers(),
                    json={
                        "projectPath": resolved_project_path,
                        "message": initial_message,
                        "model": model,
                        "permissionPolicy": {"mode": permission_mode},
                        "fromProjectPath": os.getcwd(),
                    },
                    timeout=30.0,
                )

                if response.status_code != 200:
                    return f"Error creating Validator session: HTTP {response.status_code} - {response.text}"

                data = response.json()
                request_id = data.get("requestId")
                session_id = data.get("sessionId")

                if not session_id and request_id:
                    session_id = await _poll_session_id(client, request_id)

                # Record validator_started event
                if session_id and feature_list_id:
                    try:
                        await client.post(
                            f"{claude_code_ui_url}/api/internal/harness/events",
                            json={
                                "featureListId": feature_list_id,
                                "eventType": "validator_started",
                                "sessionId": session_id,
                                "payload": {
                                    "evaluatorSessionId": evaluator_session_id,
                                    "testCaseCount": len(test_plan),
                                },
                            },
                            headers=get_headers(),
                            timeout=10.0,
                        )
                    except Exception:
                        pass

                return (
                    f"Validator session created!\n\n"
                    f"Request ID: {request_id}\n"
                    f"Session ID: {session_id or 'pending'}\n"
                    f"Feature List: {feature_list_id}\n"
                    f"Evaluator: {evaluator_session_id}\n"
                    f"Test Cases: {len(test_plan)}\n"
                    f"Project: {resolved_project_path}\n"
                    f"Model: {model}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    async def submit_validation(
        validator_session_id: Optional[str] = None,
        payload: Optional[dict] = None,
        feature_list_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> str:
        """
        Submit a validation report with browser E2E test results.

        **Deprecated 字段**: session_id → validator_session_id, will be removed in Sprint 3.

        **Role mapping**: `validator_session_id` here is the **Validator**'s
        own app session ID (the caller / report author).
        See module-level `SESSION_ID_GLOSSARY` for the full table.

        Args:
            validator_session_id: **Validator's own app session ID** (caller / report author).
            payload: ValidationPayload — must contain testResults, summary, browserSession, appUrl, evaluatorSessionId.
            feature_list_id: Optional feature list ID.
            session_id: **Deprecated** alias for `validator_session_id` (Sprint 3 removal). Emits a deprecation warning when used.
        """
        resolved_session = _resolve_session_alias(
            "report_validation", "validator_session_id", validator_session_id, session_id
        )
        if not resolved_session:
            return "Error: validator_session_id is required."
        if payload is None:
            return "Error: payload is required."
        try:
            report_id = f"rpt-{uuid.uuid4().hex[:12]}"
            async with httpx.AsyncClient() as client:
                if not feature_list_id:
                    try:
                        session_resp = await client.get(
                            f"{claude_code_ui_url}/api/internal/harness/sessions/{resolved_session}",
                            headers=get_headers(),
                            timeout=30.0,
                        )
                        if session_resp.status_code == 200:
                            session_data = session_resp.json().get("data", {})
                            feature_list_id = session_data.get("featureListId")
                    except Exception:
                        pass

                response = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/reports",
                    json={
                        "id": report_id,
                        "sessionId": resolved_session,
                        "type": "validation",
                        "payload": payload,
                        "featureListId": feature_list_id,
                    },
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 201:
                    test_results = payload.get("testResults", [])
                    passed = sum(1 for r in test_results if r.get("verdict") == "pass")
                    failed = sum(1 for r in test_results if r.get("verdict") == "fail")

                    result_msg = (
                        f"Validation report submitted!\n\n"
                        f"Report ID: {report_id}\n"
                        f"Tests: {passed} passed, {failed} failed out of {len(test_results)}\n"
                        f"Summary: {payload.get('summary', 'N/A')}"
                    )

                    # Callback to Evaluator (not Planner)
                    callback_note = ""
                    evaluator_session_id = payload.get("evaluatorSessionId")
                    if evaluator_session_id:
                        try:
                            # Look up evaluator's harness session to find project path
                            eval_resp = await client.get(
                                f"{claude_code_ui_url}/api/internal/harness/sessions/{evaluator_session_id}",
                                headers=get_headers(),
                                timeout=10.0,
                            )
                            if eval_resp.status_code == 200:
                                # Use feature list's project path for callback
                                if feature_list_id:
                                    fl_resp = await client.get(
                                        f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}",
                                        headers=get_headers(),
                                        timeout=10.0,
                                    )
                                    if fl_resp.status_code == 200:
                                        project_path = fl_resp.json().get("data", {}).get("projectPath")
                                        if project_path:
                                            success, err = await _send_with_retry(
                                                client,
                                                f"{claude_code_ui_url}/api/internal/sessions/{evaluator_session_id}/message",
                                                {
                                                    "projectPath": project_path,
                                                    "message": (
                                                        f"Validator completed browser E2E testing. Report ID: {report_id}. "
                                                        f"Results: {passed} passed, {failed} failed. "
                                                        f"Use get_report(target_session_id='{resolved_session}', type='validation') to review."
                                                    ),
                                                    "fromProjectPath": os.getcwd(),
                                                    "fromSessionId": os.environ.get("APP_SESSION_ID", ""),
                                                },
                                                get_headers(),
                                            )
                                            if success:
                                                callback_note = "\nCallback sent to Evaluator."
                                            else:
                                                callback_note = f"\nWarning: callback to Evaluator failed ({err})."
                        except Exception as e:
                            callback_note = f"\nWarning: callback to Evaluator failed ({e})."

                    return result_msg + callback_note
                else:
                    return f"Error: HTTP {response.status_code} - {response.text}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def finalize_sub_worktree(generator_session_id: str) -> str:
        """
        F-I2-2. Retry cherry-pick of a Generator's sub-worktree commits to
        the main worktree, then clean up the sub. Call this after manually
        resolving a cherry-pick conflict that was reported by submit_completion.

        Args:
            generator_session_id: The Generator's app session ID (e.g. app-abc...).
        """
        try:
            async with httpx.AsyncClient() as client:
                r = await client.post(
                    f"{claude_code_ui_url}/api/internal/harness/sub-worktree/finalize",
                    json={"generatorSessionId": generator_session_id},
                    headers=get_headers(),
                    timeout=60.0,
                )
                if r.status_code != 200:
                    return f"Error: HTTP {r.status_code} - {r.text}"
                data = r.json().get("data", {})
                return f"Finalize {data.get('status', 'unknown')}: {json.dumps(data)}"
        except Exception as e:
            return f"Error: {e!s}"

    async def get_pge_summary(
        feature_list_id: str,
    ) -> str:
        """
        Get PGE cycle summary: duration, iteration count, outcome, issue distribution.

        Call after evaluation is complete to get a full picture of the PGE cycle.

        Args:
            feature_list_id: The feature list ID (e.g. fl-abc123)
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/feature-lists/{feature_list_id}/summary",
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code == 404:
                    return f"Feature list {feature_list_id} not found."
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})

                if not data.get("cycleEndedAt"):
                    return "PGE cycle is still in progress."

                duration_ms = data.get("cycleDurationMs")
                if duration_ms is not None:
                    total_secs = int(duration_ms / 1000)
                    hours, remainder = divmod(total_secs, 3600)
                    minutes, seconds = divmod(remainder, 60)
                    if hours > 0:
                        duration_str = f"{hours}h {minutes}m"
                    elif minutes > 0:
                        duration_str = f"{minutes}m {seconds}s"
                    else:
                        duration_str = f"{seconds}s"
                else:
                    duration_str = "unknown"

                iteration_count = data.get("iterationCount", 0)
                timeout_count = data.get("timeoutCount", 0)
                rejection_count = data.get("rejectionCount", 0)
                true_iteration_count = data.get("trueIterationCount", 0)
                outcome = data.get("outcome", "unknown")
                fs = data.get("featureStats", {})
                ei = data.get("evaluatorIssues", {})

                outcome_icon = {"approve": "\u2705", "require_fix": "\u26a0\ufe0f", "human_review": "\U0001f441"}.get(
                    outcome, "\u2014"
                )

                # Build iteration breakdown line
                if timeout_count > 0 or rejection_count > 0:
                    iteration_str = (
                        f"{iteration_count} iteration{'s' if iteration_count != 1 else ''} "
                        f"({true_iteration_count} eval-driven"
                        f"{f', {timeout_count} timeout' if timeout_count > 0 else ''}"
                        f"{f', {rejection_count} rejection' if rejection_count > 0 else ''})"
                    )
                else:
                    iteration_str = f"{iteration_count} iteration{'s' if iteration_count != 1 else ''}"

                return (
                    f"PGE Cycle Summary ({feature_list_id})\n"
                    f"Duration: {duration_str} ({iteration_str})\n"
                    f"Outcome: {outcome} {outcome_icon}\n"
                    f"Features: {fs.get('completed', 0)}/{fs.get('total', 0)} completed\n"
                    f"Evaluator Issues: {ei.get('high', 0)} high, {ei.get('medium', 0)} medium, {ei.get('low', 0)} low"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_dev_server_info(
        project_path: Optional[str] = None,
        feature_list_id: Optional[str] = None,
    ) -> str:
        """
        Inspect the running dev server's commit vs the worktree's current HEAD.

        PGE F-I4: surface "dev server is behind committed source" drift so
        Planners and Evaluators can spot stale live-HTTP verifications without
        restarting the dev server. Wraps GET /harness/dev-server-info, which
        reads `.claude-code-ui/dev-server.json` for the project's `headCommit`
        and compares it to `git rev-parse --short=7 HEAD` in the worktree.

        Pass `feature_list_id` to look up the FL's stored `projectPath`
        automatically — this is the path Evaluators should use so the dev
        server checked matches the FL being reviewed. Pass `project_path`
        directly to override (useful for ad-hoc inspection).

        Args:
            project_path: Optional worktree path (overrides FL lookup).
            feature_list_id: Optional FL ID; resolves to the FL's projectPath.
        """
        try:
            async with httpx.AsyncClient() as client:
                params: dict[str, str] = {}
                if project_path:
                    params["project_path"] = project_path
                if feature_list_id:
                    params["feature_list_id"] = feature_list_id
                resp = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/dev-server-info",
                    params=params,
                    headers=get_headers(),
                    timeout=10.0,
                )
                if resp.status_code != 200:
                    return f"Error: HTTP {resp.status_code} - {resp.text}"
                data = resp.json().get("data", {})
                if not data.get("serverRunning"):
                    return (
                        f"No dev server state found for {data.get('projectPath', '?')} "
                        "(.claude-code-ui/dev-server.json absent or unreadable)."
                    )
                server_commit = data.get("serverCommit") or "unknown"
                branch_head = data.get("branchHead") or "unknown"
                commits_behind = data.get("commitsBehind")
                if commits_behind is None:
                    drift = "drift unknown (could not derive commit distance)"
                elif commits_behind == 0:
                    drift = "in sync"
                else:
                    drift = (
                        f"{commits_behind} commits behind — live HTTP verifications "
                        "may not reflect committed source"
                    )
                return (
                    f"Project: {data.get('projectPath', '?')}\n"
                    f"Dev server commit: {server_commit}\n"
                    f"Branch HEAD: {branch_head}\n"
                    f"Drift: {drift}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_pge_analytics(
        project_path: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        group_by: Optional[str] = None,
    ) -> str:
        """
        Cross-FL analytics: aggregated completion rates, iteration patterns, duration stats, and issue distribution.

        Returns structured analytics across all feature lists, optionally filtered by project and date range.

        Args:
            project_path: Filter to FLs for this project (optional)
            date_from: ISO date string, e.g. '2026-01-01' (optional)
            date_to: ISO date string, e.g. '2026-12-31' (optional)
            group_by: One of 'session' (default), 'day', or 'week'. Controls
                how cycle durations are bucketed before averaging.
        """
        try:
            params = {}
            if project_path:
                params["project_path"] = project_path
            if date_from:
                params["date_from"] = date_from
            if date_to:
                params["date_to"] = date_to
            effective_group_by = group_by or "session"
            if effective_group_by not in ("session", "day", "week"):
                return (
                    f"Error: invalid group_by '{effective_group_by}'. "
                    "must be one of: session, day, week"
                )
            params["group_by"] = effective_group_by

            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{claude_code_ui_url}/api/internal/harness/analytics",
                    params=params,
                    headers=get_headers(),
                    timeout=30.0,
                )
                if response.status_code != 200:
                    return f"Error: HTTP {response.status_code} - {response.text}"

                data = response.json().get("data", {})

                scope = data.get("scope", {})
                comp = data.get("completion", {})
                iters = data.get("iterations", {})
                dur = data.get("duration", {})
                issues = data.get("issues", {})

                # Format duration
                avg_ms = dur.get("avgCycleMs", 0)
                p50_ms = dur.get("p50CycleMs", 0)
                gen_avg_ms = dur.get("generatorAvgMs", 0)
                eval_avg_ms = dur.get("evaluatorAvgMs", 0)

                def fmt_dur(ms):
                    total_s = int(ms / 1000)
                    h, rem = divmod(total_s, 3600)
                    m, s = divmod(rem, 60)
                    if h > 0:
                        return f"{h}h {m}m"
                    elif m > 0:
                        return f"{m}m {s}s"
                    return f"{s}s"

                sev = issues.get("bySeverity", {})
                cat = issues.get("byCategory", {})
                top_cats = sorted(cat.items(), key=lambda x: x[1], reverse=True)[:5]
                cat_str = ", ".join(f"{k}: {v}" for k, v in top_cats) if top_cats else "none"

                top_reasons = issues.get("topReasons", []) or []
                if top_reasons:
                    reasons_str = ", ".join(
                        f"{r.get('reason', '?')}: {r.get('count', 0)}" for r in top_reasons[:5]
                    )
                else:
                    reasons_str = "none"

                buckets = dur.get("byBucket", {}) or {}
                bucket_str = (
                    f"{buckets.get('fast', 0)} fast (<5m), "
                    f"{buckets.get('normal', 0)} normal (5-30m), "
                    f"{buckets.get('slow', 0)} slow (>30m)"
                )

                effective_group = data.get("groupBy", effective_group_by)
                date_range = scope.get("dateRange", [None, None])
                range_str = f"{date_range[0] or '?'} → {date_range[1] or '?'}"

                return (
                    f"PGE Analytics (group_by={effective_group})\n"
                    f"{'=' * 40}\n"
                    f"Scope: {scope.get('flCount', 0)} feature lists, {scope.get('itemCount', 0)} items ({range_str})\n"
                    f"\nCompletion: {comp.get('rate', 0):.1%}\n"
                    f"\nIterations:\n"
                    f"  Avg per FL: {iters.get('avgIterationsPerFL', 0):.1f}\n"
                    f"  First-pass approval: {iters.get('firstPassApprovalRate', 0):.1%}\n"
                    f"  Timeouts: {iters.get('timeoutCount', 0)}\n"
                    f"  Rejections: {iters.get('rejectionCount', 0)}\n"
                    f"\nDuration:\n"
                    f"  Avg cycle: {fmt_dur(avg_ms)}\n"
                    f"  P50 cycle: {fmt_dur(p50_ms)}\n"
                    f"  generatorAvgMs: {fmt_dur(gen_avg_ms)} ({int(gen_avg_ms)} ms)\n"
                    f"  evaluatorAvgMs: {fmt_dur(eval_avg_ms)} ({int(eval_avg_ms)} ms)\n"
                    f"  byBucket: {bucket_str}\n"
                    f"\nIssues:\n"
                    f"  By severity: {sev.get('high', 0)} high, {sev.get('medium', 0)} medium, {sev.get('low', 0)} low\n"
                    f"  Top categories: {cat_str}\n"
                    f"  topReasons: {reasons_str}"
                )
        except Exception as e:
            return f"Error: {str(e)}"

    return {
        "fl_create": create_feature_list,
        "fl_update": update_feature,
        "fl_get": get_feature_list,
        "fl_stats": get_feature_stats,
        "fl_add_criteria": add_criteria,
        "fl_validate": validate_feature_list_criteria,
        "report_gen": submit_completion,
        "report_eval": submit_evaluation,
        "get_report": get_report,
        "list_reports": list_reports,
        "obs_query": query_observability,
        "safe_commit": safe_commit,
        "fl_timeline": get_harness_timeline,
        "fl_delete": delete_feature_list,
        "del_report": delete_harness_report,
        "del_harness_session": delete_harness_session,
        "estimate_scope": estimate_scope,
        "set_budget": set_budget_class,
        "add_dep": add_dependency,
        "get_deps": get_dependencies,
        "validate_decomp": validate_decomposition,
        "new_generator": create_generator,
        "new_evaluator": create_evaluator,
        "new_validator": create_validator,
        "finalize_sub_worktree": finalize_sub_worktree,
        "report_validation": submit_validation,
        "dev_server_info": get_dev_server_info,
        "pge_summary": get_pge_summary,
        "pge_analytics": get_pge_analytics,
    }


def register_harness_tools(mcp, claude_code_ui_url: str, get_headers, log):
    """Backward compat: register all harness tools with MCP."""
    log("Registering harness tools...")
    tools = get_tools(claude_code_ui_url, get_headers, log)
    for fn in tools.values():
        mcp.tool()(fn)
    log("Harness tools registered successfully")
