import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  CLAUDE_SETTINGS_KEY,
  buildClaudeToolPermissionEntry,
  formatToolInputForDisplay,
  getClaudePermissionSuggestion,
  getClaudeSettings,
  grantClaudeToolPermission,
} from '@/utils/claudePermissions';

describe('buildClaudeToolPermissionEntry', () => {
  it('returns null when toolName is undefined', () => {
    expect(buildClaudeToolPermissionEntry(undefined)).toBeNull();
  });

  it('returns null when toolName is empty string', () => {
    expect(buildClaudeToolPermissionEntry('')).toBeNull();
  });

  it('returns toolName directly for Read', () => {
    expect(buildClaudeToolPermissionEntry('Read')).toBe('Read');
  });

  it('returns toolName directly for Write', () => {
    expect(buildClaudeToolPermissionEntry('Write')).toBe('Write');
  });

  it('returns toolName directly for Edit', () => {
    expect(buildClaudeToolPermissionEntry('Edit')).toBe('Edit');
  });

  it('returns "Bash" for Bash with no input', () => {
    expect(buildClaudeToolPermissionEntry('Bash')).toBe('Bash');
  });

  it('returns "Bash" for Bash with undefined input', () => {
    expect(buildClaudeToolPermissionEntry('Bash', undefined)).toBe('Bash');
  });

  it('returns "Bash" for Bash with empty command', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: '' })).toBe('Bash');
  });

  it('returns "Bash" for Bash with whitespace-only command', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: '   ' })).toBe('Bash');
  });

  it('returns command family entry for simple command', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: 'npm install' })).toBe('Bash(npm:*)');
  });

  it('returns command family for single-word command', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: 'ls' })).toBe('Bash(ls:*)');
  });

  it('returns git+subcommand family for git commands', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: 'git commit -m "test"' })).toBe(
      'Bash(git commit:*)'
    );
  });

  it('returns git+subcommand for git push', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: 'git push origin main' })).toBe(
      'Bash(git push:*)'
    );
  });

  it('returns git+subcommand for git status', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: 'git status' })).toBe(
      'Bash(git status:*)'
    );
  });

  it('returns "Bash" for bare "git" without subcommand', () => {
    expect(buildClaudeToolPermissionEntry('Bash', { command: 'git' })).toBe('Bash(git:*)');
  });

  it('parses JSON string input to extract command', () => {
    expect(buildClaudeToolPermissionEntry('Bash', '{"command":"ls -la"}')).toBe('Bash(ls:*)');
  });

  it('returns "Bash" for invalid JSON string (no command extractable)', () => {
    expect(buildClaudeToolPermissionEntry('Bash', 'invalid json')).toBe('Bash');
  });

  it('returns "Bash" for valid JSON without command field', () => {
    expect(buildClaudeToolPermissionEntry('Bash', '{"other":"field"}')).toBe('Bash');
  });
});

describe('formatToolInputForDisplay', () => {
  it('returns empty string for undefined', () => {
    expect(formatToolInputForDisplay(undefined)).toBe('');
  });

  it('returns empty string for null', () => {
    expect(formatToolInputForDisplay(null)).toBe('');
  });

  it('returns string as-is', () => {
    expect(formatToolInputForDisplay('hello world')).toBe('hello world');
  });

  it('JSON.stringify objects with 2-space indent', () => {
    const result = formatToolInputForDisplay({ key: 'value' });
    expect(result).toBe(JSON.stringify({ key: 'value' }, null, 2));
  });

  it('JSON.stringify arrays', () => {
    const result = formatToolInputForDisplay([1, 2, 3]);
    expect(result).toBe(JSON.stringify([1, 2, 3], null, 2));
  });

  it('handles numbers via JSON.stringify', () => {
    // numbers are not strings, so they go through JSON.stringify
    expect(formatToolInputForDisplay(42)).toBe('42');
  });
});

describe('getClaudeSettings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('returns defaults when nothing is stored', () => {
    const settings = getClaudeSettings();
    expect(settings.allowedTools).toEqual([]);
    expect(settings.disallowedTools).toEqual([]);
    expect(settings.skipPermissions).toBe(false);
    expect(settings.projectSortOrder).toBe('name');
  });

  it('reads allowedTools from localStorage', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: ['Read', 'Write'],
        disallowedTools: [],
        skipPermissions: false,
        projectSortOrder: 'name',
      })
    );
    const settings = getClaudeSettings();
    expect(settings.allowedTools).toEqual(['Read', 'Write']);
  });

  it('reads skipPermissions from localStorage', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: [],
        disallowedTools: [],
        skipPermissions: true,
        projectSortOrder: 'recent',
      })
    );
    const settings = getClaudeSettings();
    expect(settings.skipPermissions).toBe(true);
    expect(settings.projectSortOrder).toBe('recent');
  });

  it('defaults allowedTools/disallowedTools to [] if not arrays in stored data', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: 'not-array',
        disallowedTools: null,
        skipPermissions: false,
        projectSortOrder: 'name',
      })
    );
    const settings = getClaudeSettings();
    expect(settings.allowedTools).toEqual([]);
    expect(settings.disallowedTools).toEqual([]);
  });

  it('returns defaults when stored JSON is invalid', () => {
    localStorage.setItem(CLAUDE_SETTINGS_KEY, 'not valid json');
    const settings = getClaudeSettings();
    expect(settings.allowedTools).toEqual([]);
    expect(settings.skipPermissions).toBe(false);
  });

  it('defaults projectSortOrder to "name" when missing', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({ allowedTools: [], disallowedTools: [], skipPermissions: false })
    );
    const settings = getClaudeSettings();
    expect(settings.projectSortOrder).toBe('name');
  });
});

describe('grantClaudeToolPermission', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('returns failure for empty entry string', () => {
    const result = grantClaudeToolPermission('');
    expect(result.success).toBe(false);
  });

  it('adds entry to allowedTools', () => {
    const result = grantClaudeToolPermission('Read');
    expect(result.success).toBe(true);
    expect(result.alreadyAllowed).toBe(false);
    expect(result.updatedSettings?.allowedTools).toContain('Read');
  });

  it('reports alreadyAllowed=true when entry is already in allowedTools', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: ['Read'],
        disallowedTools: [],
        skipPermissions: false,
        projectSortOrder: 'name',
      })
    );
    const result = grantClaudeToolPermission('Read');
    expect(result.alreadyAllowed).toBe(true);
    expect(result.updatedSettings?.allowedTools).toContain('Read');
  });

  it('does not duplicate entry when already allowed', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: ['Read'],
        disallowedTools: [],
        skipPermissions: false,
        projectSortOrder: 'name',
      })
    );
    const result = grantClaudeToolPermission('Read');
    expect(result.updatedSettings?.allowedTools.filter((t) => t === 'Read')).toHaveLength(1);
  });

  it('removes entry from disallowedTools', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: [],
        disallowedTools: ['Bash(git:*)'],
        skipPermissions: false,
        projectSortOrder: 'name',
      })
    );
    const result = grantClaudeToolPermission('Bash(git:*)');
    expect(result.success).toBe(true);
    expect(result.updatedSettings?.disallowedTools).not.toContain('Bash(git:*)');
  });

  it('persists updated settings to localStorage', () => {
    grantClaudeToolPermission('Write');
    const raw = localStorage.getItem(CLAUDE_SETTINGS_KEY);
    expect(raw).not.toBeNull();
    const stored = JSON.parse(raw!);
    expect(stored.allowedTools).toContain('Write');
  });

  it('sets lastUpdated timestamp', () => {
    const result = grantClaudeToolPermission('Edit');
    expect(result.updatedSettings?.lastUpdated).toBeDefined();
  });
});

describe('getClaudePermissionSuggestion', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('returns null for cursor provider', () => {
    const msg = { toolResult: { isError: true, content: 'permission denied' } };
    expect(getClaudePermissionSuggestion(msg, 'cursor')).toBeNull();
  });

  it('returns null for codex provider', () => {
    const msg = { toolResult: { isError: true, content: 'permission denied' } };
    expect(getClaudePermissionSuggestion(msg, 'codex')).toBeNull();
  });

  it('returns null when toolResult has no error', () => {
    const msg = { toolResult: { isError: false, content: 'success' } };
    expect(getClaudePermissionSuggestion(msg, 'claude')).toBeNull();
  });

  it('returns null when toolResult is missing', () => {
    const msg = {};
    expect(getClaudePermissionSuggestion(msg, 'claude')).toBeNull();
  });

  it('returns null for non-permission error content', () => {
    const msg = { toolResult: { isError: true, content: 'file not found: no such file' } };
    expect(getClaudePermissionSuggestion(msg, 'claude')).toBeNull();
  });

  it('returns suggestion for "permission" in error content', () => {
    const msg = {
      toolResult: { isError: true, content: 'permission denied' },
      toolName: 'Read',
    };
    const result = getClaudePermissionSuggestion(msg, 'claude');
    expect(result).not.toBeNull();
    expect(result?.toolName).toBe('Read');
    expect(result?.entry).toBe('Read');
  });

  it('returns suggestion for "AbortError" in error content', () => {
    const msg = {
      toolResult: { isError: true, content: 'AbortError: user cancelled the operation' },
      toolName: 'Write',
    };
    expect(getClaudePermissionSuggestion(msg, 'claude')).not.toBeNull();
  });

  it('returns suggestion for "timed out" in error content', () => {
    const msg = {
      toolResult: { isError: true, content: 'The operation timed out' },
      toolName: 'Bash',
      toolInput: { command: 'npm test' },
    };
    expect(getClaudePermissionSuggestion(msg, 'claude')).not.toBeNull();
  });

  it('returns suggestion for "rejected" in error content', () => {
    const msg = {
      toolResult: { isError: true, content: 'Action was rejected by the user' },
      toolName: 'Edit',
    };
    expect(getClaudePermissionSuggestion(msg, 'claude')).not.toBeNull();
  });

  it('returns suggestion for "denied" in error content', () => {
    const msg = {
      toolResult: { isError: true, content: 'access denied' },
      toolName: 'Read',
    };
    expect(getClaudePermissionSuggestion(msg, 'claude')).not.toBeNull();
  });

  it('returns suggestion for "not allowed" in error content', () => {
    const msg = {
      toolResult: { isError: true, content: 'This action is not allowed' },
      toolName: 'Write',
    };
    expect(getClaudePermissionSuggestion(msg, 'claude')).not.toBeNull();
  });

  it('sets isAllowed=true when entry is in allowedTools', () => {
    localStorage.setItem(
      CLAUDE_SETTINGS_KEY,
      JSON.stringify({
        allowedTools: ['Read'],
        disallowedTools: [],
        skipPermissions: false,
        projectSortOrder: 'name',
      })
    );
    const msg = {
      toolResult: { isError: true, content: 'permission denied' },
      toolName: 'Read',
    };
    const result = getClaudePermissionSuggestion(msg, 'claude');
    expect(result?.isAllowed).toBe(true);
  });

  it('sets isAllowed=false when entry is not in allowedTools', () => {
    const msg = {
      toolResult: { isError: true, content: 'permission denied' },
      toolName: 'Read',
    };
    const result = getClaudePermissionSuggestion(msg, 'claude');
    expect(result?.isAllowed).toBe(false);
  });

  it('returns null when toolName produces no entry (undefined toolName)', () => {
    const msg = {
      toolResult: { isError: true, content: 'permission denied' },
      toolName: undefined,
    };
    expect(getClaudePermissionSuggestion(msg, 'claude')).toBeNull();
  });

  it('builds correct entry for Bash with git command', () => {
    const msg = {
      toolResult: { isError: true, content: 'permission denied' },
      toolName: 'Bash',
      toolInput: { command: 'git push origin main' },
    };
    const result = getClaudePermissionSuggestion(msg, 'claude');
    expect(result?.entry).toBe('Bash(git push:*)');
  });
});
