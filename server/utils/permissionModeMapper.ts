/**
 * Permission Mode Mapper Utility
 * ===============================
 *
 * Maps permission modes to Codex SDK options.
 * Extracted from openai-codex.js to separate concerns.
 */

// Type definitions
type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions';
type SandboxMode = 'workspace-write' | 'danger-full-access';
type ApprovalPolicy = 'never' | 'untrusted';

interface CodexOptions {
  sandboxMode: SandboxMode;
  approvalPolicy: ApprovalPolicy;
}

/**
 * Map permission mode to Codex SDK options
 * @param permissionMode - 'default', 'acceptEdits', or 'bypassPermissions'
 * @returns { sandboxMode, approvalPolicy }
 */
export function mapPermissionModeToCodexOptions(permissionMode: PermissionMode): CodexOptions {
  switch (permissionMode) {
    case 'acceptEdits':
      return {
        sandboxMode: 'workspace-write',
        approvalPolicy: 'never',
      };
    case 'bypassPermissions':
      return {
        sandboxMode: 'danger-full-access',
        approvalPolicy: 'never',
      };
    case 'default':
    default:
      return {
        sandboxMode: 'workspace-write',
        approvalPolicy: 'untrusted',
      };
  }
}
