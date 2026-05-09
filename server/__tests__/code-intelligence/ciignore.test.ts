/**
 * Unit tests for .ciignore support in the code intelligence watcher.
 *
 * Verifies: default patterns still work, custom patterns are applied,
 * negation patterns work, missing .ciignore is a no-op, file reload works.
 */
import fs from 'node:fs';
import os from 'os';
import path from 'path';

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import {
  createShouldIgnore,
  IGNORED_DIRS,
  IGNORED_FILES,
  IGNORED_PREFIXES,
} from '@server/code-intelligence/watcher';

describe('.ciignore support', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciignore-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('default patterns still work', () => {
    it('should ignore files in IGNORED_DIRS', () => {
      const shouldIgnore = createShouldIgnore(tmpDir);

      for (const dir of IGNORED_DIRS) {
        expect(shouldIgnore(`${dir}/file.ts`)).toBe(true);
      }
    });

    it('should ignore IGNORED_FILES', () => {
      const shouldIgnore = createShouldIgnore(tmpDir);

      for (const file of IGNORED_FILES) {
        expect(shouldIgnore(file)).toBe(true);
      }
    });

    it('should ignore files with IGNORED_PREFIXES', () => {
      const shouldIgnore = createShouldIgnore(tmpDir);

      for (const prefix of IGNORED_PREFIXES) {
        expect(shouldIgnore(`${prefix}.local`)).toBe(true);
      }
    });

    it('should ignore .min. files', () => {
      const shouldIgnore = createShouldIgnore(tmpDir);
      expect(shouldIgnore('jquery.min.js')).toBe(true);
      expect(shouldIgnore('lib/app.min.css')).toBe(true);
    });

    it('should not ignore normal files', () => {
      const shouldIgnore = createShouldIgnore(tmpDir);
      expect(shouldIgnore('src/app.ts')).toBe(false);
      expect(shouldIgnore('lib/utils.js')).toBe(false);
    });
  });

  describe('custom .ciignore patterns', () => {
    it('should apply gitignore-style patterns from .ciignore', () => {
      fs.writeFileSync(path.join(tmpDir, '.ciignore'), 'generated/\n*.auto.ts\n');

      const shouldIgnore = createShouldIgnore(tmpDir);
      expect(shouldIgnore('generated/output.ts')).toBe(true);
      expect(shouldIgnore('src/schema.auto.ts')).toBe(true);
      expect(shouldIgnore('src/schema.ts')).toBe(false);
    });

    it('should support glob patterns', () => {
      fs.writeFileSync(path.join(tmpDir, '.ciignore'), 'docs/**/*.ts\ntmp-*\n');

      const shouldIgnore = createShouldIgnore(tmpDir);
      expect(shouldIgnore('docs/api/generated.ts')).toBe(true);
      expect(shouldIgnore('tmp-file.ts')).toBe(true);
      expect(shouldIgnore('src/main.ts')).toBe(false);
    });

    it('should add to defaults, not replace them', () => {
      fs.writeFileSync(path.join(tmpDir, '.ciignore'), 'custom-ignore/\n');

      const shouldIgnore = createShouldIgnore(tmpDir);
      // Custom pattern works
      expect(shouldIgnore('custom-ignore/file.ts')).toBe(true);
      // Default patterns still work
      expect(shouldIgnore('node_modules/pkg/index.ts')).toBe(true);
      expect(shouldIgnore('.git/hooks/pre-commit')).toBe(true);
    });

    it('should handle comment lines and empty lines', () => {
      fs.writeFileSync(
        path.join(tmpDir, '.ciignore'),
        '# This is a comment\n\nignored-dir/\n\n# Another comment\n'
      );

      const shouldIgnore = createShouldIgnore(tmpDir);
      expect(shouldIgnore('ignored-dir/file.ts')).toBe(true);
      expect(shouldIgnore('src/file.ts')).toBe(false);
    });
  });

  describe('negation patterns', () => {
    it('should support negation (!) to un-ignore paths', () => {
      // Use generated/** (not generated/) because gitignore semantics:
      // a directory pattern (trailing /) ignores the directory itself,
      // making negation of contents impossible. Use glob to match contents.
      fs.writeFileSync(path.join(tmpDir, '.ciignore'), 'generated/**\n!generated/keep.ts\n');

      const shouldIgnore = createShouldIgnore(tmpDir);
      expect(shouldIgnore('generated/output.ts')).toBe(true);
      expect(shouldIgnore('generated/keep.ts')).toBe(false);
    });
  });

  describe('missing .ciignore file is a no-op', () => {
    it('should not throw and only apply defaults when .ciignore is missing', () => {
      // No .ciignore file in tmpDir
      const shouldIgnore = createShouldIgnore(tmpDir);

      // Should not throw
      expect(shouldIgnore('src/app.ts')).toBe(false);
      // Default patterns still apply
      expect(shouldIgnore('node_modules/pkg.ts')).toBe(true);
    });
  });

  describe('file reload', () => {
    it('should apply updated patterns when createShouldIgnore is called again', () => {
      // Initial state: no .ciignore
      const shouldIgnore1 = createShouldIgnore(tmpDir);
      expect(shouldIgnore1('generated/file.ts')).toBe(false);

      // Create .ciignore
      fs.writeFileSync(path.join(tmpDir, '.ciignore'), 'generated/\n');

      // Reload
      const shouldIgnore2 = createShouldIgnore(tmpDir);
      expect(shouldIgnore2('generated/file.ts')).toBe(true);
    });

    it('should handle .ciignore being removed', () => {
      // Create initial .ciignore
      fs.writeFileSync(path.join(tmpDir, '.ciignore'), 'custom-dir/\n');
      const shouldIgnore1 = createShouldIgnore(tmpDir);
      expect(shouldIgnore1('custom-dir/file.ts')).toBe(true);

      // Remove .ciignore
      fs.unlinkSync(path.join(tmpDir, '.ciignore'));

      // Reload — should revert to defaults only
      const shouldIgnore2 = createShouldIgnore(tmpDir);
      expect(shouldIgnore2('custom-dir/file.ts')).toBe(false);
    });
  });
});
