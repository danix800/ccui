import { describe, it, expect, beforeEach } from 'vitest';

import {
  formatUsageLimitText,
  getClaudeSettings,
  buildClaudeToolPermissionEntry,
  getClaudePermissionSuggestion,
} from '@/utils/messageUtils';

import type { MessageWithToolResult } from '@/utils/messageUtils';

describe('messageUtils', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('formatUsageLimitText', () => {
    it('returns empty string for null', () => {
      expect(formatUsageLimitText(null)).toBe('');
    });

    it('returns empty string for undefined', () => {
      expect(formatUsageLimitText(undefined)).toBe('');
    });

    it('returns JSON string for plain objects', () => {
      const obj = { key: 'value' };
      expect(formatUsageLimitText(obj)).toBe(JSON.stringify(obj, null, 2));
    });

    it('returns string representation for numbers', () => {
      expect(formatUsageLimitText(42)).toBe('42');
    });

    it('returns string representation for booleans', () => {
      expect(formatUsageLimitText(true)).toBe('true');
    });

    it('returns plain strings unchanged when no pattern matches', () => {
      expect(formatUsageLimitText('hello world')).toBe('hello world');
      expect(formatUsageLimitText('Some other error')).toBe('Some other error');
    });

    it('converts epoch seconds usage limit text to readable format', () => {
      // 1718445600 seconds = ~June 15, 2024
      const input = 'Claude AI usage limit reached|1718445600';
      const result = formatUsageLimitText(input);
      expect(typeof result).toBe('string');
      expect(result as string).toContain('Claude AI usage limit reached');
      expect(result as string).toContain('Resets at');
      expect(result as string).not.toContain('|1718445600');
    });

    it('converts epoch milliseconds usage limit text to readable format', () => {
      const input = 'Claude AI usage limit reached|1718445600000';
      const result = formatUsageLimitText(input);
      expect(result as string).toContain('Resets at');
    });

    it('preserves surrounding text outside the matched pattern', () => {
      const input = 'Error: Claude AI usage limit reached|1718445600 — try again later';
      const result = formatUsageLimitText(input) as string;
      expect(result).toContain('Error:');
      expect(result).toContain('try again later');
    });
  });

  describe('getClaudeSettings', () => {
    it('returns defaults when localStorage is empty', () => {
      const settings = getClaudeSettings();
      expect(settings.allowedTools).toEqual([]);
      expect(settings.disallowedTools).toEqual([]);
      expect(settings.skipPermissions).toBe(false);
      expect(settings.projectSortOrder).toBe('name');
    });

    it('parses valid settings from localStorage', () => {
      localStorage.setItem(
        'claude-settings',
        JSON.stringify({
          allowedTools: ['Bash', 'Read'],
          disallowedTools: ['Write'],
          skipPermissions: true,
          projectSortOrder: 'recent',
        })
      );
      const settings = getClaudeSettings();
      expect(settings.allowedTools).toEqual(['Bash', 'Read']);
      expect(settings.disallowedTools).toEqual(['Write']);
      expect(settings.skipPermissions).toBe(true);
      expect(settings.projectSortOrder).toBe('recent');
    });

    it('handles malformed JSON gracefully and returns defaults', () => {
      localStorage.setItem('claude-settings', 'not-json{');
      const settings = getClaudeSettings();
      expect(settings.allowedTools).toEqual([]);
      expect(settings.disallowedTools).toEqual([]);
    });

    it('normalizes missing array fields to empty arrays', () => {
      localStorage.setItem('claude-settings', JSON.stringify({ skipPermissions: false }));
      const settings = getClaudeSettings();
      expect(settings.allowedTools).toEqual([]);
      expect(settings.disallowedTools).toEqual([]);
    });

    it('normalizes non-array allowedTools to empty array', () => {
      localStorage.setItem(
        'claude-settings',
        JSON.stringify({ allowedTools: 'Bash', disallowedTools: null })
      );
      const settings = getClaudeSettings();
      expect(settings.allowedTools).toEqual([]);
      expect(settings.disallowedTools).toEqual([]);
    });

    it('defaults projectSortOrder to name when missing', () => {
      localStorage.setItem('claude-settings', JSON.stringify({}));
      const settings = getClaudeSettings();
      expect(settings.projectSortOrder).toBe('name');
    });
  });

  describe('buildClaudeToolPermissionEntry', () => {
    it('returns null for undefined tool name', () => {
      expect(buildClaudeToolPermissionEntry(undefined)).toBeNull();
    });

    it('returns the tool name for non-Bash tools', () => {
      expect(buildClaudeToolPermissionEntry('Read')).toBe('Read');
      expect(buildClaudeToolPermissionEntry('Write')).toBe('Write');
      expect(buildClaudeToolPermissionEntry('Edit')).toBe('Edit');
    });

    it('returns Bash when no toolInput is provided', () => {
      expect(buildClaudeToolPermissionEntry('Bash')).toBe('Bash');
    });

    it('returns Bash when toolInput has no command', () => {
      expect(buildClaudeToolPermissionEntry('Bash', '{}')).toBe('Bash');
    });

    it('returns Bash(cmd:*) for simple commands', () => {
      const input = JSON.stringify({ command: 'npm install' });
      expect(buildClaudeToolPermissionEntry('Bash', input)).toBe('Bash(npm:*)');
    });

    it('returns Bash(git subcommand:*) for git commands', () => {
      const input = JSON.stringify({ command: 'git status' });
      expect(buildClaudeToolPermissionEntry('Bash', input)).toBe('Bash(git status:*)');
    });

    it('handles git commands with extra args', () => {
      const input = JSON.stringify({ command: 'git diff HEAD~1' });
      expect(buildClaudeToolPermissionEntry('Bash', input)).toBe('Bash(git diff:*)');
    });

    it('accepts object toolInput directly', () => {
      expect(buildClaudeToolPermissionEntry('Bash', { command: 'ls -la' })).toBe('Bash(ls:*)');
    });

    it('trims leading/trailing whitespace from command', () => {
      const input = JSON.stringify({ command: '  echo hello  ' });
      expect(buildClaudeToolPermissionEntry('Bash', input)).toBe('Bash(echo:*)');
    });
  });

  describe('getClaudePermissionSuggestion', () => {
    it('returns null for non-claude providers', () => {
      const message = {
        toolResult: { isError: true, content: 'permission denied' },
        toolName: 'Bash',
      } as MessageWithToolResult;
      expect(getClaudePermissionSuggestion(message, 'cursor')).toBeNull();
    });

    it('returns null when toolResult.isError is false', () => {
      const message = {
        toolResult: { isError: false, content: 'permission denied' },
        toolName: 'Bash',
      } as MessageWithToolResult;
      expect(getClaudePermissionSuggestion(message, 'claude')).toBeNull();
    });

    it('returns null when toolResult is missing', () => {
      const message = { toolName: 'Read' } as MessageWithToolResult;
      expect(getClaudePermissionSuggestion(message, 'claude')).toBeNull();
    });

    it('returns null when error content is not permission-related', () => {
      const message = {
        toolResult: { isError: true, content: 'File not found' },
        toolName: 'Read',
      } as MessageWithToolResult;
      expect(getClaudePermissionSuggestion(message, 'claude')).toBeNull();
    });

    it('returns null when entry cannot be built (no toolName)', () => {
      const message = {
        toolResult: { isError: true, content: 'permission denied' },
      } as MessageWithToolResult;
      expect(getClaudePermissionSuggestion(message, 'claude')).toBeNull();
    });

    it('returns suggestion for user-cancelled error', () => {
      const message = {
        toolResult: { isError: true, content: 'User cancelled the operation' },
        toolName: 'Read',
      } as MessageWithToolResult;
      const result = getClaudePermissionSuggestion(message, 'claude');
      expect(result).not.toBeNull();
      expect(result?.toolName).toBe('Read');
      expect(result?.entry).toBe('Read');
      expect(result?.isAllowed).toBe(false);
    });

    it('returns suggestion for "permission" error', () => {
      const message = {
        toolResult: { isError: true, content: 'Missing permission for tool' },
        toolName: 'Write',
      } as MessageWithToolResult;
      const result = getClaudePermissionSuggestion(message, 'claude');
      expect(result?.entry).toBe('Write');
    });

    it('returns suggestion for "denied" error', () => {
      const message = {
        toolResult: { isError: true, content: 'Access denied' },
        toolName: 'Bash',
        toolInput: JSON.stringify({ command: 'rm -rf /' }),
      } as MessageWithToolResult;
      const result = getClaudePermissionSuggestion(message, 'claude');
      expect(result?.entry).toBe('Bash(rm:*)');
    });

    it('reports isAllowed=true when tool is in allowedTools', () => {
      localStorage.setItem(
        'claude-settings',
        JSON.stringify({
          allowedTools: ['Read'],
          disallowedTools: [],
          skipPermissions: false,
          projectSortOrder: 'name',
        })
      );
      const message = {
        toolResult: { isError: true, content: 'permission denied' },
        toolName: 'Read',
      } as MessageWithToolResult;
      const result = getClaudePermissionSuggestion(message, 'claude');
      expect(result?.isAllowed).toBe(true);
    });

    it('handles AbortError content', () => {
      const message = {
        toolResult: { isError: true, content: 'AbortError: operation was aborted' },
        toolName: 'Edit',
      } as MessageWithToolResult;
      const result = getClaudePermissionSuggestion(message, 'claude');
      expect(result).not.toBeNull();
      expect(result?.entry).toBe('Edit');
    });
  });
});
