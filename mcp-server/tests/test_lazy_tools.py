"""Tests for Track A P1 — Facade tool + dynamic tool loading."""

import asyncio
import os
import sys

import pytest

# Set up environment before importing server
os.environ.setdefault("CLAUDE_CODE_UI_URL", "http://localhost:3000")
os.environ.pop("CCUI_SESSION_ROLE", None)  # Ensure lazy mode

# Add mcp-server dir to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.fixture(autouse=True)
def reset_server_state():
    """Reset server module state between tests."""
    import importlib
    os.environ.pop("CCUI_SESSION_ROLE", None)
    import server
    importlib.reload(server)
    yield
    # Clean up after test
    server._EXPANDED_GROUPS.clear()


class TestLazyModeStartup:
    """Verify lazy mode starts with correct minimal tool set."""

    def test_lazy_mode_enabled_without_role(self):
        import server
        assert server._LAZY_MODE is True

    def test_startup_registers_only_11_tools(self):
        import server
        registered = [t.name for t in server.mcp._tool_manager.list_tools()]
        assert len(registered) == 11

    def test_startup_includes_core_tools(self):
        import server
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        for tool in server._CORE_TOOLS:
            assert tool in registered, f"CORE tool '{tool}' not registered at startup"

    def test_startup_includes_dev_tools(self):
        import server
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        for tool in server._DEV_TOOLS:
            assert tool in registered, f"DEV tool '{tool}' not registered at startup"

    def test_startup_includes_facade_tool(self):
        import server
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        assert "ccui_action" in registered

    def test_startup_does_not_include_planner_tools(self):
        import server
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        for tool in server._PLANNER_TOOLS:
            assert tool not in registered, f"PLANNER tool '{tool}' should not be registered at startup"

    def test_startup_does_not_include_admin_tools(self):
        import server
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        for tool in server._ADMIN_TOOLS:
            assert tool not in registered, f"ADMIN tool '{tool}' should not be registered at startup"

    def test_deferred_tools_populated(self):
        import server
        # All PLANNER + ADMIN tools should be deferred
        expected = server._PLANNER_TOOLS | server._ADMIN_TOOLS
        for tool_name in expected:
            assert tool_name in server._DEFERRED_TOOLS, f"Tool '{tool_name}' not in deferred registry"


class TestGroupExpansion:
    """Verify dynamic group expansion via _expand_group."""

    def test_expand_planner_group(self):
        import server

        async def run():
            count = await server._expand_group("planner")
            assert count > 0
            registered = {t.name for t in server.mcp._tool_manager.list_tools()}
            for tool in server._PLANNER_TOOLS:
                assert tool in registered, f"PLANNER tool '{tool}' not registered after expansion"

        asyncio.run(run())

    def test_expand_admin_group(self):
        import server

        async def run():
            count = await server._expand_group("admin")
            assert count > 0
            registered = {t.name for t in server.mcp._tool_manager.list_tools()}
            for tool in server._ADMIN_TOOLS:
                assert tool in registered, f"ADMIN tool '{tool}' not registered after expansion"

        asyncio.run(run())

    def test_second_expansion_is_noop(self):
        import server

        async def run():
            await server._expand_group("planner")
            count = await server._expand_group("planner")
            assert count == 0

        asyncio.run(run())

    def test_expansion_preserves_existing_tools(self):
        import server

        async def run():
            before = {t.name for t in server.mcp._tool_manager.list_tools()}
            await server._expand_group("planner")
            after = {t.name for t in server.mcp._tool_manager.list_tools()}
            # All original tools still present
            assert before.issubset(after)

        asyncio.run(run())


class TestFacadeTool:
    """Verify ccui_action facade tool behavior."""

    def test_unknown_action_returns_error(self):
        import server

        async def run():
            result = await server.ccui_action("nonexistent_tool", {})
            assert "Unknown action" in result

        asyncio.run(run())

    def test_action_to_group_mapping(self):
        import server
        # Spot-check some mappings
        assert server._ACTION_TO_GROUP["create_session"] == "planner"
        assert server._ACTION_TO_GROUP["cleanup_knowledge"] == "admin"
        assert server._ACTION_TO_GROUP["delete_session"] == "admin"
        assert server._ACTION_TO_GROUP["create_feature_list"] == "planner"


class TestRoleModesUnaffected:
    """Verify P0 role-based modes (generator/evaluator) still work."""

    def test_generator_role_bypasses_lazy_mode(self):
        import importlib
        os.environ["CCUI_SESSION_ROLE"] = "generator"
        import server
        importlib.reload(server)

        assert server._LAZY_MODE is False
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        # Generator should have its specific set
        assert "update_feature" in registered
        assert "submit_completion" in registered
        # But not planner tools
        assert "create_session" not in registered
        assert "ccui_action" not in registered

        os.environ.pop("CCUI_SESSION_ROLE", None)

    def test_evaluator_role_bypasses_lazy_mode(self):
        import importlib
        os.environ["CCUI_SESSION_ROLE"] = "evaluator"
        import server
        importlib.reload(server)

        assert server._LAZY_MODE is False
        registered = {t.name for t in server.mcp._tool_manager.list_tools()}
        assert "submit_evaluation" in registered
        assert "get_report" in registered
        assert "ccui_action" not in registered

        os.environ.pop("CCUI_SESSION_ROLE", None)
