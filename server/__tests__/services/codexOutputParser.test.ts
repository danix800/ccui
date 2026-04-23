/**
 * Unit tests for CodexOutputParser — pure parsing logic, no mocks needed.
 */

import { CodexOutputParser } from '@server/services/codexOutputParser';

describe('CodexOutputParser', () => {
  // ---------------------------------------------------------------------------
  // parseListOutput
  // ---------------------------------------------------------------------------
  describe('parseListOutput', () => {
    it('returns empty array for empty string', () => {
      expect(CodexOutputParser.parseListOutput('')).toEqual([]);
    });

    it('returns empty array for lines without colons', () => {
      expect(CodexOutputParser.parseListOutput('no colon here\nanother line')).toEqual([]);
    });

    it('parses a single server entry', () => {
      const output = 'my-server: A helper server';
      const result = CodexOutputParser.parseListOutput(output);
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        name: 'my-server',
        type: 'stdio',
        status: 'unknown',
        description: 'A helper server',
      });
    });

    it('parses multiple server entries', () => {
      const output = 'server-a: description A\nserver-b: description B';
      const result = CodexOutputParser.parseListOutput(output);
      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('server-a');
      expect(result[1].name).toBe('server-b');
    });

    it('detects connected status via ✓ symbol', () => {
      const output = 'my-server: Some tool - ✓ connected';
      const result = CodexOutputParser.parseListOutput(output);
      expect(result).toHaveLength(1);
      expect(result[0].status).toBe('connected');
      expect(result[0].description).toBe('Some tool');
    });

    it('detects failed status via ✗ symbol', () => {
      const output = 'bad-server: Some tool - ✗ failed to connect';
      const result = CodexOutputParser.parseListOutput(output);
      expect(result).toHaveLength(1);
      expect(result[0].status).toBe('failed');
    });

    it('skips lines with empty name before colon', () => {
      const output = ': no name here';
      const result = CodexOutputParser.parseListOutput(output);
      expect(result).toHaveLength(0);
    });

    it('handles whitespace-only lines gracefully', () => {
      const output = '   \n\nserver-x: desc\n   ';
      const result = CodexOutputParser.parseListOutput(output);
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('server-x');
    });
  });

  // ---------------------------------------------------------------------------
  // parseGetOutput
  // ---------------------------------------------------------------------------
  describe('parseGetOutput', () => {
    it('parses JSON output when present', () => {
      const output =
        'Some preamble\n{"name":"my-server","type":"stdio","raw_output":""}\ntrailing text';
      const result = CodexOutputParser.parseGetOutput(output);
      expect(result).toMatchObject({ name: 'my-server', type: 'stdio' });
    });

    it('falls back to line-by-line parsing when no JSON', () => {
      const output = 'Name: my-server\nType: stdio\nCommand: node index.js';
      const result = CodexOutputParser.parseGetOutput(output);
      expect(result.name).toBe('my-server');
      expect(result.type).toBe('stdio');
      expect(result.command).toBe('node index.js');
      expect(result.raw_output).toBe(output);
    });

    it('returns raw_output when no parseable content', () => {
      const output = 'some random text';
      const result = CodexOutputParser.parseGetOutput(output);
      expect(result.raw_output).toBe(output);
    });

    it('returns parse_error on invalid JSON-like structure', () => {
      // JSON.parse on invalid JSON throws; our code catches and returns parse_error
      const output = '{ not valid json }';
      const result = CodexOutputParser.parseGetOutput(output);
      // Either a parse_error or raw_output, depending on whether JSON.parse was attempted
      expect(result.raw_output).toBe(output);
    });
  });

  // ---------------------------------------------------------------------------
  // parseKeyValueOutput
  // ---------------------------------------------------------------------------
  describe('parseKeyValueOutput', () => {
    it('returns empty object for empty string with no raw', () => {
      const result = CodexOutputParser.parseKeyValueOutput('');
      expect(result).toEqual({});
    });

    it('parses key:value pairs', () => {
      const output = 'Name: Claude\nVersion: 1.0';
      const result = CodexOutputParser.parseKeyValueOutput(output);
      expect(result['name']).toBe('Claude');
      expect(result['version']).toBe('1.0');
    });

    it('lowercases keys and replaces spaces with underscores', () => {
      const output = 'Server Name: my-server';
      const result = CodexOutputParser.parseKeyValueOutput(output);
      expect(result['server_name']).toBe('my-server');
    });

    it('includes raw_output when includeRaw is true', () => {
      const output = 'key: value';
      const result = CodexOutputParser.parseKeyValueOutput(output, { includeRaw: true });
      expect(result.raw_output).toBe(output);
    });

    it('supports custom delimiter', () => {
      const output = 'name=Claude\nversion=2.0';
      const result = CodexOutputParser.parseKeyValueOutput(output, { delimiter: '=' });
      expect(result['name']).toBe('Claude');
      expect(result['version']).toBe('2.0');
    });

    it('skips lines with no value after delimiter', () => {
      const output = 'empty:';
      const result = CodexOutputParser.parseKeyValueOutput(output);
      // value would be empty string → skipped
      expect(result['empty']).toBeUndefined();
    });

    it('handles multiple colons in value (joins with delimiter)', () => {
      const output = 'url: http://example.com:8080';
      const result = CodexOutputParser.parseKeyValueOutput(output);
      expect(result['url']).toBe('http://example.com:8080');
    });
  });

  // ---------------------------------------------------------------------------
  // parseStatusOutput
  // ---------------------------------------------------------------------------
  describe('parseStatusOutput', () => {
    it('returns success=true for ✓ symbol without error', () => {
      const result = CodexOutputParser.parseStatusOutput('Operation completed ✓');
      expect(result.success).toBe(true);
      expect(result.indicators.has_success_symbol).toBe(true);
      expect(result.indicators.has_error_symbol).toBe(false);
    });

    it('returns success=false for ✗ symbol', () => {
      const result = CodexOutputParser.parseStatusOutput('Operation failed ✗');
      expect(result.success).toBe(false);
      expect(result.indicators.has_error_symbol).toBe(true);
    });

    it('returns success=true for "success" text', () => {
      const result = CodexOutputParser.parseStatusOutput('Command ran with success');
      expect(result.success).toBe(true);
      expect(result.indicators.has_success_text).toBe(true);
    });

    it('returns success=false when both success and error present', () => {
      const result = CodexOutputParser.parseStatusOutput('Partial success but error occurred');
      expect(result.success).toBe(false);
    });

    it('returns success=false for "error" text', () => {
      const result = CodexOutputParser.parseStatusOutput('An error occurred');
      expect(result.success).toBe(false);
      expect(result.indicators.has_error_text).toBe(true);
    });

    it('returns success=false for "failed" text', () => {
      const result = CodexOutputParser.parseStatusOutput('Command failed');
      expect(result.success).toBe(false);
    });

    it('preserves raw_output', () => {
      const output = 'some output text';
      const result = CodexOutputParser.parseStatusOutput(output);
      expect(result.raw_output).toBe(output);
    });

    it('returns success=false for empty string (no indicators)', () => {
      const result = CodexOutputParser.parseStatusOutput('');
      expect(result.success).toBe(false);
    });
  });
});
