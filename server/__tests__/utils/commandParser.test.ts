/**
 * Unit tests for commandParser.ts
 * Tests pure functions directly; processFileIncludes uses tmp files.
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import {
  parseCommand,
  replaceArguments,
  isPathSafe,
  validateCommand,
  isBashCommandAllowed,
  sanitizeOutput,
  processFileIncludes,
} from '@server/utils/commandParser';

describe('parseCommand', () => {
  it('parses content with frontmatter', () => {
    const content = '---\ntitle: My Command\nversion: 1\n---\nCommand body here';
    const result = parseCommand(content);
    expect(result.data).toEqual({ title: 'My Command', version: 1 });
    expect(result.content).toContain('Command body here');
    expect(result.raw).toBe(content);
  });

  it('returns empty data object when no frontmatter', () => {
    const content = 'Just some content without frontmatter';
    const result = parseCommand(content);
    expect(result.data).toEqual({});
    expect(result.content).toBe('Just some content without frontmatter');
    expect(result.raw).toBe(content);
  });

  it('handles empty content', () => {
    const result = parseCommand('');
    expect(result.data).toEqual({});
    expect(result.raw).toBe('');
  });

  it('preserves raw content exactly', () => {
    const content = '---\nkey: value\n---\nbody';
    const result = parseCommand(content);
    expect(result.raw).toBe(content);
  });

  it('parses frontmatter with multiple types', () => {
    const content = '---\nname: test\ncount: 42\nenabled: true\n---\nbody';
    const result = parseCommand(content);
    expect(result.data).toMatchObject({ name: 'test', count: 42, enabled: true });
  });
});

describe('replaceArguments', () => {
  it('replaces $ARGUMENTS with all args joined by space', () => {
    expect(replaceArguments('Hello $ARGUMENTS', ['world', 'foo'])).toBe('Hello world foo');
  });

  it('replaces $1 with first arg', () => {
    expect(replaceArguments('First: $1', ['alpha'])).toBe('First: alpha');
  });

  it('replaces multiple positional args $1 through $9', () => {
    const args = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    const template = '$1 $2 $3 $4 $5 $6 $7 $8 $9';
    expect(replaceArguments(template, args)).toBe('a b c d e f g h i');
  });

  it('replaces missing positional args with empty string', () => {
    expect(replaceArguments('$1 and $2', ['only'])).toBe('only and ');
  });

  it('accepts a string as args (wraps in array)', () => {
    expect(replaceArguments('$ARGUMENTS', 'single')).toBe('single');
  });

  it('accepts an empty string as args', () => {
    expect(replaceArguments('$ARGUMENTS', '')).toBe('');
  });

  it('handles empty args array', () => {
    expect(replaceArguments('$ARGUMENTS $1', [])).toBe(' ');
  });

  it('returns empty string for empty content', () => {
    expect(replaceArguments('', ['arg'])).toBe('');
  });

  it('replaces all occurrences of $ARGUMENTS', () => {
    expect(replaceArguments('$ARGUMENTS + $ARGUMENTS', ['x'])).toBe('x + x');
  });
});

describe('isPathSafe', () => {
  it('returns true for simple filename', () => {
    expect(isPathSafe('file.txt', '/base')).toBe(true);
  });

  it('returns true for subdirectory path', () => {
    expect(isPathSafe('sub/dir/file.txt', '/base')).toBe(true);
  });

  it('returns false for directory traversal with ../', () => {
    expect(isPathSafe('../outside.txt', '/base')).toBe(false);
  });

  it('returns false for deeper directory traversal', () => {
    expect(isPathSafe('../../etc/passwd', '/base')).toBe(false);
  });

  it('returns false for the base path itself (.)', () => {
    expect(isPathSafe('.', '/base')).toBe(false);
  });

  it('returns false for absolute path', () => {
    expect(isPathSafe('/etc/passwd', '/base')).toBe(false);
  });
});

describe('validateCommand', () => {
  it('allows "echo" command', () => {
    const result = validateCommand('echo hello');
    expect(result.allowed).toBe(true);
    expect(result.command).toBe('echo');
    expect(result.args).toEqual(['hello']);
  });

  it('allows "git" command', () => {
    const result = validateCommand('git status');
    expect(result.allowed).toBe(true);
    expect(result.command).toBe('git');
    expect(result.args).toEqual(['status']);
  });

  it('allows "npm" command', () => {
    const result = validateCommand('npm install');
    expect(result.allowed).toBe(true);
    expect(result.command).toBe('npm');
  });

  it('allows "ls" command', () => {
    const result = validateCommand('ls -la');
    expect(result.allowed).toBe(true);
  });

  it('allows "cat" command', () => {
    const result = validateCommand('cat file.txt');
    expect(result.allowed).toBe(true);
  });

  it('rejects empty command', () => {
    const result = validateCommand('');
    expect(result.allowed).toBe(false);
    expect(result.error).toBe('Empty command');
    expect(result.command).toBe('');
    expect(result.args).toEqual([]);
  });

  it('rejects whitespace-only command', () => {
    const result = validateCommand('   ');
    expect(result.allowed).toBe(false);
    expect(result.error).toBe('Empty command');
  });

  it('rejects commands not in allowlist', () => {
    const result = validateCommand('rm -rf /');
    expect(result.allowed).toBe(false);
    expect(result.error).toContain('not in the allowlist');
  });

  it('rejects curl (not in allowlist)', () => {
    const result = validateCommand('curl http://example.com');
    expect(result.allowed).toBe(false);
  });

  it('rejects && operator', () => {
    const result = validateCommand('echo hello && rm -rf /');
    expect(result.allowed).toBe(false);
    expect(result.error).toContain('Shell operators');
  });

  it('rejects | pipe operator', () => {
    const result = validateCommand('echo hello | cat');
    expect(result.allowed).toBe(false);
    expect(result.error).toContain('Shell operators');
  });

  it('rejects ; semicolon operator', () => {
    const result = validateCommand('echo hello; rm -rf');
    expect(result.allowed).toBe(false);
    expect(result.error).toContain('Shell operators');
  });

  it('rejects args with backtick', () => {
    const result = validateCommand('echo `whoami`');
    expect(result.allowed).toBe(false);
  });

  it('rejects args with $( substitution)', () => {
    const result = validateCommand('echo $(whoami)');
    expect(result.allowed).toBe(false);
  });

  it('allows git with safe subcommand flags', () => {
    const result = validateCommand('git rev-parse HEAD');
    expect(result.allowed).toBe(true);
    expect(result.args).toEqual(['rev-parse', 'HEAD']);
  });

  it('returns command name from full path', () => {
    // Command with path prefix — should extract basename
    const result = validateCommand('/usr/bin/echo hello');
    expect(result.allowed).toBe(true);
    expect(result.command).toBe('echo');
  });
});

describe('isBashCommandAllowed', () => {
  it('returns true for allowed commands', () => {
    expect(isBashCommandAllowed('echo hello')).toBe(true);
    expect(isBashCommandAllowed('git log')).toBe(true);
    expect(isBashCommandAllowed('npm run build')).toBe(true);
  });

  it('returns false for disallowed commands', () => {
    expect(isBashCommandAllowed('rm -rf /')).toBe(false);
    expect(isBashCommandAllowed('curl http://evil.com')).toBe(false);
    expect(isBashCommandAllowed('bash -c "evil"')).toBe(false);
  });

  it('returns false for shell operators', () => {
    expect(isBashCommandAllowed('echo x && echo y')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(isBashCommandAllowed('')).toBe(false);
  });
});

describe('sanitizeOutput', () => {
  it('returns empty string for empty input', () => {
    expect(sanitizeOutput('')).toBe('');
  });

  it('preserves printable ASCII text', () => {
    expect(sanitizeOutput('Hello, World!')).toBe('Hello, World!');
  });

  it('preserves tab character', () => {
    expect(sanitizeOutput('col1\tcol2')).toBe('col1\tcol2');
  });

  it('preserves newline character', () => {
    expect(sanitizeOutput('line1\nline2')).toBe('line1\nline2');
  });

  it('preserves carriage return', () => {
    expect(sanitizeOutput('line1\rline2')).toBe('line1\rline2');
  });

  it('removes NUL control character', () => {
    expect(sanitizeOutput('Hello\x00World')).toBe('HelloWorld');
  });

  it('removes other control characters (0x01-0x08)', () => {
    expect(sanitizeOutput('A\x01B\x02C\x07D')).toBe('ABCD');
  });

  it('removes DEL character (0x7F)', () => {
    expect(sanitizeOutput('Hello\x7fWorld')).toBe('HelloWorld');
  });

  it('handles undefined/falsy by returning empty string', () => {
    // The function guards: if (!output) return ''
    expect(sanitizeOutput('')).toBe('');
  });

  it('preserves Unicode characters (>= 0x20 and not DEL)', () => {
    expect(sanitizeOutput('Hello 世界')).toBe('Hello 世界');
  });
});

describe('processFileIncludes', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ccui-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('returns content unchanged when no @includes', async () => {
    const content = 'No includes here.';
    const result = await processFileIncludes(content, tmpDir);
    expect(result).toBe(content);
  });

  it('returns empty string for empty content', async () => {
    const result = await processFileIncludes('', tmpDir);
    expect(result).toBe('');
  });

  it('replaces @filename with file contents', async () => {
    await fs.writeFile(path.join(tmpDir, 'sub.txt'), 'included content');
    const content = 'Before @sub.txt After';
    const result = await processFileIncludes(content, tmpDir);
    expect(result).toContain('included content');
  });

  it('throws for non-existent file', async () => {
    const content = '@nonexistent.txt';
    await expect(processFileIncludes(content, tmpDir)).rejects.toThrow('File not found');
  });

  it('throws for directory traversal', async () => {
    const content = '@../etc/passwd';
    await expect(processFileIncludes(content, tmpDir)).rejects.toThrow('Invalid file path');
  });

  it('throws when max include depth exceeded', async () => {
    // Simulate depth exceeded by calling with depth=3 (MAX_INCLUDE_DEPTH)
    await fs.writeFile(path.join(tmpDir, 'loop.txt'), '@loop.txt');
    // Direct call at max depth still processes the file reference but won't recurse deeper
    await expect(processFileIncludes('@loop.txt', tmpDir, 3)).rejects.toThrow(
      'Maximum include depth'
    );
  });
});
