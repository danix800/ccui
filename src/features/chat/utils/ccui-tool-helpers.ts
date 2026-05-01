/**
 * Helpers for extracting session-related information from CCUI MCP tool calls.
 * Used by MessageComponent for jump-to-session navigation icons.
 */

/**
 * Extract the effective action name and params from a tool call.
 * Supports both legacy individual tools (mcp__claude-code-ui__<action>)
 * and the new facade tool (mcp__claude-code-ui__ccui_action with input.action).
 */
export function extractCcuiAction(
  toolName: unknown,
  toolInput: unknown
): { action: string; params: Record<string, unknown> } | null {
  if (typeof toolName !== 'string') return null;

  // Facade pattern: single tool with action in input
  if (toolName === 'mcp__claude-code-ui__ccui_action') {
    let parsed: Record<string, unknown> | null = null;
    if (typeof toolInput === 'string') {
      try {
        parsed = JSON.parse(toolInput) as Record<string, unknown>;
      } catch {
        return null;
      }
    } else if (toolInput && typeof toolInput === 'object') {
      parsed = toolInput as Record<string, unknown>;
    }
    if (!parsed || typeof parsed.action !== 'string') return null;
    const params = (parsed.params as Record<string, unknown>) ?? parsed;
    return { action: parsed.action, params };
  }

  // Legacy individual tools: mcp__claude-code-ui__<action_name>
  if (toolName.startsWith('mcp__claude-code-ui__')) {
    const action = toolName.slice('mcp__claude-code-ui__'.length);
    let params: Record<string, unknown> = {};
    if (typeof toolInput === 'string') {
      try {
        params = JSON.parse(toolInput) as Record<string, unknown>;
      } catch {
        /* empty */
      }
    } else if (toolInput && typeof toolInput === 'object') {
      params = toolInput as Record<string, unknown>;
    }
    return { action, params };
  }

  return null;
}

/** Actions that create a new session (facade short names + legacy long names) */
const SESSION_CREATE_ACTIONS = new Set([
  'new_session',
  'new_generator',
  'new_evaluator',
  'create_session',
  'create_generator',
  'create_evaluator',
]);

/** Actions that send a message to another session */
const SEND_MSG_ACTIONS = new Set(['send_msg', 'send_message']);

/**
 * Extract a session ID for jump navigation from a CCUI tool call.
 * Returns the target session ID if the tool is a session-create or send_msg action.
 */
export function extractJumpSessionId(
  toolName: unknown,
  toolResult: unknown,
  toolInput: unknown
): string | null {
  const ccui = extractCcuiAction(toolName, toolInput);

  // Handle create_session / create_generator / create_evaluator
  if (ccui && SESSION_CREATE_ACTIONS.has(ccui.action)) {
    const result = toolResult as { isError?: boolean; content?: string } | undefined;
    if (!result || result.isError === true || !result.content) return null;

    const content = result.content;

    // Try JSON with direct sessionId/appSessionId fields
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const directId = parsed.appSessionId ?? parsed.sessionId;
      if (typeof directId === 'string') return directId;

      // Handle {"result": "Session created successfully!\n\nSession ID: app-xxx\n..."}
      if (typeof parsed.result === 'string') {
        const match = parsed.result.match(/Session ID:\s*(app-[a-f0-9-]+)/);
        if (match) return match[1];
      }
    } catch {
      // Not JSON — fall through to text extraction
    }

    // Extract from plain text: "Session ID: app-xxx"
    const match = content.match(/Session ID:\s*(app-[a-f0-9-]+)/);
    return match ? match[1] : null;
  }

  // Handle send_message: extract target session ID from input
  if (ccui && SEND_MSG_ACTIONS.has(ccui.action)) {
    const result = toolResult as { isError?: boolean } | undefined;
    if (!result || result.isError === true) return null;

    const sessionId = ccui.params.app_session_id ?? ccui.params.session_id;
    return typeof sessionId === 'string' ? sessionId : null;
  }

  return null;
}
