/**
 * Permission Evaluator Module
 *
 * Provides automatic permission evaluation for AI Master created sessions.
 * Automatically allows safe read-only operations, denies dangerous operations,
 * and prompts users for everything else.
 *
 * Permission modes:
 * - 'manual': All permissions require user approval (default)
 * - 'auto_safe': Auto-allow read-only tools, auto-deny dangerous patterns, ask for write ops
 * - 'bypass_all': Skip all permission checks (dangerous, use with caution)
 */

// Types for permission evaluation
export interface PermissionPolicy {
  mode?: 'manual' | 'auto_safe' | 'bypass_all';
  allowList?: string[];
  denyList?: string[];
}

export interface ToolInput {
  command?: string;
  [key: string]: unknown;
}

export interface PermissionDecision {
  decision: 'allow' | 'deny' | 'ask_user';
  reason: string;
}

// Safe tools that only read data (never modify state)
const SAFE_TOOLS: readonly string[] = [
  'Read',
  'Glob',
  'Grep',
  'Task',
  'TaskGet',
  'TaskList',
  'TaskOutput',
  'WebFetch',
  'WebSearch',
  'ListMcpResourcesTool',
  'ReadMcpResourceTool',
  'mcp__ide__getDiagnostics'
] as const;

// Safe Bash command prefixes (read-only operations)
const SAFE_BASH_PREFIXES: readonly string[] = [
  // Git read operations
  'git log',
  'git status',
  'git diff',
  'git branch',
  'git show',
  'git tag',
  'git remote',
  'git stash list',
  'git rev-parse',
  'git describe',
  'git shortlog',
  'git blame',
  'git ls-files',
  'git ls-tree',
  'git cat-file',
  'git config --get',
  'git config --list',
  'git fetch',  // Safe: only downloads, doesn't modify working tree
  // File system read operations
  'ls',
  'pwd',
  'cat',
  'head',
  'tail',
  'find',
  'which',
  'whereis',
  'file',
  'stat',
  'wc',
  'du',
  'df',
  'tree',
  'realpath',
  'dirname',
  'basename',
  // Version checks and package info
  'node --version',
  'node -v',
  'npm --version',
  'npm -v',
  'npm list',
  'npm ls',
  'npm view',
  'npm info',
  'npm outdated',
  'npm audit',  // Safe: only reports vulnerabilities
  'npm whoami',
  'npm config list',
  'npm config get',
  'npx --version',
  'yarn --version',
  'yarn -v',
  'yarn list',
  'yarn info',
  'yarn why',
  'pnpm --version',
  'pnpm list',
  'pnpm why',
  'python --version',
  'python -V',
  'python3 --version',
  'python3 -V',
  'pip --version',
  'pip list',
  'pip show',
  'pip freeze',
  'pip check',
  'uv --version',
  'uv pip list',
  'uv pip show',
  'cargo --version',
  'cargo check',  // Safe: only checks, doesn't build
  'cargo test --no-run',  // Safe: only compiles tests
  'rustc --version',
  'go version',
  'go list',
  'go mod graph',
  'go mod why',
  'java --version',
  'java -version',
  'ruby --version',
  'ruby -v',
  'php --version',
  'php -v',
  // Environment info
  'echo',
  'env',
  'printenv',
  'hostname',
  'uname',
  'whoami',
  'id',
  'date',
  'uptime',
  // Process info (read-only)
  'ps',
  'top -l 1',
  'htop',
  // Network diagnostics (read-only)
  'ping -c',
  'curl -I',
  'curl --head',
  'wget --spider',
  'dig',
  'nslookup',
  'host',
  // Search tools
  'grep',
  'rg',
  'ag',
  'ack',
  // JSON/YAML processing (typically read-only)
  'jq',
  'yq',
  // Container info (read-only)
  'docker ps',
  'docker images',
  'docker inspect',
  'docker logs',
  'docker version',
  'docker info',
  // Make dry-run
  'make -n',
  'make --dry-run',
  // Test commands (dry-run / check only)
  'npm run lint',  // Safe: only checks code style
  'npm run typecheck',  // Safe: only checks types
  'npm run check',  // Safe: typically just checking
  'eslint --',
  'tsc --noEmit',  // Safe: type check without output
  'prettier --check',  // Safe: only checks formatting
] as const;

// Dangerous patterns that should always be denied
const DANGEROUS_PATTERNS: readonly RegExp[] = [
  // Destructive file operations from root or home
  /^rm\s+-rf\s+[\/~]/,
  /^rm\s+-fr\s+[\/~]/,
  /^rm\s+-r\s+-f\s+[\/~]/,
  /^rm\s+-f\s+-r\s+[\/~]/,
  // Privilege escalation
  /^sudo\s/,
  /^su\s/,
  /^doas\s/,
  // Remote code execution
  /curl.*\|\s*(bash|sh|zsh|fish)/,
  /wget.*\|\s*(bash|sh|zsh|fish)/,
  /curl.*>\s*[^|]*\s*&&\s*(bash|sh|zsh|fish)/,
  // Bulk process killing (can kill other worktrees)
  /^pkill\s/,
  /^killall\s/,
  /^kill\s+-9\s+\$\(/,  // kill -9 $(...)
  /^kill\s+\$\(/,        // kill $(...)
  // Git destructive operations
  /^git\s+push\s+.*--force/,
  /^git\s+push\s+-f\s/,
  /^git\s+reset\s+--hard/,
  /^git\s+clean\s+-fd/,
  /^git\s+clean\s+-f/,
  /^git\s+checkout\s+\./,
  /^git\s+restore\s+\./,
  // System modification
  /^chmod\s+-R\s+777/,
  /^chown\s+-R/,
  // Disk operations
  /^dd\s+if=/,
  /^mkfs\./,
  /^fdisk\s/,
  // Network attacks
  /nmap\s/,
  /masscan\s/,
  // Credential harvesting (security concern)
  /\.ssh\/.*private/i,
  /\.aws\/credentials/i,
  /\.env\s/,
  // Shell history
  /\.bash_history/,
  /\.zsh_history/
] as const;

/**
 * Permission Evaluator class
 * Evaluates tool usage requests and returns decisions
 */
export class PermissionEvaluator {
  /**
   * Evaluate a tool usage request
   * @param toolName - The name of the tool being requested
   * @param toolInput - The input/parameters for the tool
   * @param policy - The permission policy configuration
   * @returns The permission decision with reason
   */
  evaluate(
    toolName: string,
    toolInput: ToolInput | string,
    policy: PermissionPolicy = {}
  ): PermissionDecision {
    const mode = policy.mode || 'manual';

    // Manual mode: always ask user
    if (mode === 'manual') {
      return {
        decision: 'ask_user',
        reason: 'Manual permission mode - user approval required'
      };
    }

    // Bypass mode: always allow (dangerous!)
    if (mode === 'bypass_all') {
      return {
        decision: 'allow',
        reason: 'Bypass mode - all permissions auto-allowed'
      };
    }

    // Auto-safe mode: evaluate based on rules
    if (mode === 'auto_safe') {
      return this._evaluateAutoSafe(toolName, toolInput, policy);
    }

    // Unknown mode, fall back to manual
    return {
      decision: 'ask_user',
      reason: `Unknown permission mode: ${mode}`
    };
  }

  /**
   * Evaluate in auto_safe mode
   * @private
   */
  private _evaluateAutoSafe(
    toolName: string,
    toolInput: ToolInput | string,
    policy: PermissionPolicy
  ): PermissionDecision {
    // Check explicit deny list first
    if (policy.denyList && Array.isArray(policy.denyList)) {
      if (policy.denyList.includes(toolName)) {
        return {
          decision: 'deny',
          reason: `Tool ${toolName} is in explicit deny list`
        };
      }
    }

    // Check explicit allow list
    if (policy.allowList && Array.isArray(policy.allowList)) {
      if (policy.allowList.includes(toolName)) {
        return {
          decision: 'allow',
          reason: `Tool ${toolName} is in explicit allow list`
        };
      }
    }

    // For Bash commands, check dangerous patterns and safe prefixes
    if (toolName === 'Bash') {
      return this._evaluateBashCommand(toolInput);
    }

    // Check if it's a safe read-only tool
    if (SAFE_TOOLS.includes(toolName)) {
      return {
        decision: 'allow',
        reason: `Tool ${toolName} is a safe read-only operation`
      };
    }

    // MCP tools that start with 'mcp__' need individual evaluation
    if (toolName.startsWith('mcp__')) {
      return this._evaluateMcpTool(toolName, toolInput);
    }

    // Write operations and unknown tools require user approval
    return {
      decision: 'ask_user',
      reason: `Tool ${toolName} may modify state - user approval required`
    };
  }

  /**
   * Evaluate a Bash command
   * @private
   */
  private _evaluateBashCommand(toolInput: ToolInput | string): PermissionDecision {
    let command = '';

    // Extract command from input
    if (typeof toolInput === 'string') {
      command = toolInput.trim();
    } else if (toolInput && typeof toolInput === 'object') {
      command = (toolInput.command || '').toString().trim();
    }

    if (!command) {
      return {
        decision: 'ask_user',
        reason: 'Empty Bash command - user approval required'
      };
    }

    // Check dangerous patterns first (highest priority)
    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(command)) {
        return {
          decision: 'deny',
          reason: `Bash command matches dangerous pattern: ${pattern.toString()}`
        };
      }
    }

    // Check if command starts with a safe prefix
    for (const prefix of SAFE_BASH_PREFIXES) {
      if (command.startsWith(prefix)) {
        return {
          decision: 'allow',
          reason: `Bash command '${prefix}...' is a safe read-only operation`
        };
      }
    }

    // Unknown Bash command - ask user
    return {
      decision: 'ask_user',
      reason: 'Bash command may modify state - user approval required'
    };
  }

  /**
   * Evaluate MCP tool usage
   * @private
   */
  private _evaluateMcpTool(toolName: string, toolInput: ToolInput | string): PermissionDecision {
    // Cross-session coordination tools - safe for all sessions
    // These only send messages/status to AI Master, don't modify system state
    const coordinationTools = [
      'mcp__claude-code-ui__report_to_master',
      'mcp__claude-code-ui__set_session_summary',
    ];

    // Check coordination tools first (highest priority for child sessions)
    if (coordinationTools.some(tool => toolName.startsWith(tool))) {
      return {
        decision: 'allow',
        reason: `Coordination tool ${toolName} auto-allowed for cross-session communication`
      };
    }

    // Playwright browser tools - generally safe for reading
    const safeMcpPrefixes = [
      'mcp__playwright__browser_snapshot',
      'mcp__playwright__browser_console_messages',
      'mcp__playwright__browser_network_requests',
      'mcp__playwright__browser_tabs',
      'mcp__ide__getDiagnostics'
    ];

    // MCP tools that modify browser state (navigation, clicking, etc.)
    const interactiveMcpPrefixes = [
      'mcp__playwright__browser_click',
      'mcp__playwright__browser_type',
      'mcp__playwright__browser_navigate',
      'mcp__playwright__browser_fill_form',
      'mcp__playwright__browser_select_option',
      'mcp__playwright__browser_press_key',
      'mcp__playwright__browser_drag',
      'mcp__playwright__browser_hover',
      'mcp__playwright__browser_file_upload',
      'mcp__playwright__browser_handle_dialog',
      'mcp__playwright__browser_evaluate',
      'mcp__playwright__browser_run_code',
      'mcp__playwright__browser_take_screenshot'
    ];

    // Check safe MCP tools
    for (const prefix of safeMcpPrefixes) {
      if (toolName.startsWith(prefix)) {
        return {
          decision: 'allow',
          reason: `MCP tool ${toolName} is a safe read-only operation`
        };
      }
    }

    // Interactive browser tools require approval
    for (const prefix of interactiveMcpPrefixes) {
      if (toolName.startsWith(prefix)) {
        return {
          decision: 'ask_user',
          reason: `MCP tool ${toolName} modifies browser state - user approval required`
        };
      }
    }

    // Unknown MCP tool - ask user
    return {
      decision: 'ask_user',
      reason: `Unknown MCP tool ${toolName} - user approval required`
    };
  }
}

// Export singleton instance and class
const evaluator = new PermissionEvaluator();

export {
  evaluator,
  SAFE_TOOLS,
  SAFE_BASH_PREFIXES,
  DANGEROUS_PATTERNS
};

export default evaluator;