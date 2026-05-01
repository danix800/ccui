/**
 * Tests for extractCcuiAction and extractJumpSessionId helpers
 * from ccui-tool-helpers.ts.
 */

import { describe, it, expect } from 'vitest';

import { extractCcuiAction, extractJumpSessionId } from '@/features/chat/utils/ccui-tool-helpers';

// ── Tests ──

describe('extractCcuiAction', () => {
  it('parses facade ccui_action with object input', () => {
    const result = extractCcuiAction('mcp__claude-code-ui__ccui_action', {
      action: 'send_msg',
      params: { app_session_id: 'app-123', message: 'hi' },
    });
    expect(result).toEqual({
      action: 'send_msg',
      params: { app_session_id: 'app-123', message: 'hi' },
    });
  });

  it('parses facade ccui_action with JSON string input', () => {
    const result = extractCcuiAction(
      'mcp__claude-code-ui__ccui_action',
      JSON.stringify({ action: 'new_session', params: { project_path: '/foo' } })
    );
    expect(result).toEqual({
      action: 'new_session',
      params: { project_path: '/foo' },
    });
  });

  it('parses legacy individual tool name', () => {
    const result = extractCcuiAction('mcp__claude-code-ui__send_message', {
      session_id: 'app-456',
      message: 'done',
    });
    expect(result).toEqual({
      action: 'send_message',
      params: { session_id: 'app-456', message: 'done' },
    });
  });

  it('returns null for non-ccui tools', () => {
    expect(extractCcuiAction('Read', {})).toBeNull();
    expect(extractCcuiAction('Bash', { command: 'ls' })).toBeNull();
  });

  it('returns null for invalid inputs', () => {
    expect(extractCcuiAction(null, null)).toBeNull();
    expect(extractCcuiAction('mcp__claude-code-ui__ccui_action', 'not json')).toBeNull();
    expect(extractCcuiAction('mcp__claude-code-ui__ccui_action', { no_action: true })).toBeNull();
  });
});

describe('extractJumpSessionId', () => {
  describe('send_msg via facade (app_session_id param)', () => {
    it('extracts app_session_id from facade send_msg', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { content: '{"result":"Message sent"}' },
        { action: 'send_msg', params: { app_session_id: 'app-abc-123', message: 'hi' } }
      );
      expect(id).toBe('app-abc-123');
    });

    it('falls back to session_id when app_session_id absent', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { content: 'ok' },
        { action: 'send_msg', params: { session_id: 'app-fallback-456' } }
      );
      expect(id).toBe('app-fallback-456');
    });

    it('returns null on error result', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { isError: true },
        { action: 'send_msg', params: { app_session_id: 'app-123' } }
      );
      expect(id).toBeNull();
    });
  });

  describe('send_message via legacy tool name', () => {
    it('extracts session_id from legacy send_message', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__send_message',
        { content: 'sent' },
        { session_id: 'app-legacy-789' }
      );
      expect(id).toBe('app-legacy-789');
    });
  });

  describe('session creation actions', () => {
    it('extracts session ID from JSON result with appSessionId', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { content: JSON.stringify({ appSessionId: 'app-new-111' }) },
        { action: 'new_evaluator', params: {} }
      );
      expect(id).toBe('app-new-111');
    });

    it('extracts session ID from nested result string', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        {
          content: JSON.stringify({
            result:
              'Session created!\n\nSession ID: app-a1b2c3d4-e5f6-0000-0000-aabbccddeeff\nStatus: running',
          }),
        },
        { action: 'new_generator', params: {} }
      );
      expect(id).toBe('app-a1b2c3d4-e5f6-0000-0000-aabbccddeeff');
    });

    it('extracts session ID from plain text', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { content: 'Session ID: app-00112233-4455-6677-8899-aabbccddeeff' },
        { action: 'new_session', params: {} }
      );
      expect(id).toBe('app-00112233-4455-6677-8899-aabbccddeeff');
    });

    it('returns null when result is error', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { isError: true, content: 'failed' },
        { action: 'new_session', params: {} }
      );
      expect(id).toBeNull();
    });
  });

  describe('non-session tools', () => {
    it('returns null for unrelated ccui actions', () => {
      const id = extractJumpSessionId(
        'mcp__claude-code-ui__ccui_action',
        { content: 'ok' },
        { action: 'save_knowledge', params: {} }
      );
      expect(id).toBeNull();
    });

    it('returns null for non-ccui tools', () => {
      expect(extractJumpSessionId('Read', {}, {})).toBeNull();
    });
  });
});
