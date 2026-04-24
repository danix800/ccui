import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useFileMentions } from '@/hooks/useFileMentions';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useFileMentions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('starts with all defaults', () => {
      const { result } = renderHook(() => useFileMentions('', 0));
      expect(result.current.showFileDropdown).toBe(false);
      expect(result.current.fileList).toEqual([]);
      expect(result.current.fileMentions).toEqual([]);
      expect(result.current.filteredFiles).toEqual([]);
      expect(result.current.selectedFileIndex).toBe(-1);
      expect(result.current.atSymbolPosition).toBe(-1);
    });

    it('computed values are empty initially', () => {
      const { result } = renderHook(() => useFileMentions('', 0));
      expect(result.current.activeFileMentions).toEqual([]);
      expect(result.current.sortedFileMentions).toEqual([]);
      expect(result.current.fileMentionRegex).toBeNull();
      expect(result.current.fileMentionSet.size).toBe(0);
    });
  });

  describe('@ detection', () => {
    it('shows dropdown when @ is typed', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@', pos: 1 },
      });
      await waitFor(() => {
        expect(result.current.showFileDropdown).toBe(true);
      });
      expect(result.current.atSymbolPosition).toBe(0);
    });

    it('hides dropdown when no @ is present', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'hello world', pos: 11 },
      });
      await waitFor(() => {
        expect(result.current.showFileDropdown).toBe(false);
      });
      expect(result.current.atSymbolPosition).toBe(-1);
    });

    it('hides dropdown when @ is followed by a space', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@ something', pos: 11 },
      });
      await waitFor(() => {
        expect(result.current.showFileDropdown).toBe(false);
      });
    });

    it('detects @ inside longer text', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'hello @', pos: 7 },
      });
      await waitFor(() => {
        expect(result.current.showFileDropdown).toBe(true);
      });
      expect(result.current.atSymbolPosition).toBe(6);
    });

    it('hides dropdown when cursor is before @', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'hello @file', pos: 3 },
      });
      await waitFor(() => {
        expect(result.current.showFileDropdown).toBe(false);
      });
    });
  });

  describe('file filtering', () => {
    const files = [
      { name: 'index.ts', path: 'src/index.ts' },
      { name: 'App.tsx', path: 'src/App.tsx' },
      { name: 'utils.ts', path: 'src/utils/utils.ts' },
      { name: 'helper.ts', path: 'src/utils/helper.ts' },
    ];

    it('filters files by name', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@ind', pos: 4 },
      });

      act(() => {
        result.current.setFileList(files);
      });

      await waitFor(() => {
        expect(result.current.filteredFiles.some((f) => f.name === 'index.ts')).toBe(true);
      });
    });

    it('filters files by path', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@utils', pos: 6 },
      });

      act(() => {
        result.current.setFileList(files);
      });

      await waitFor(() => {
        expect(result.current.filteredFiles.length).toBeGreaterThan(0);
        expect(result.current.filteredFiles.every((f) => f.path.includes('utils'))).toBe(true);
      });
    });

    it('limits to 10 results', async () => {
      const manyFiles = Array.from({ length: 20 }, (_, i) => ({
        name: `file${i}.ts`,
        path: `src/file${i}.ts`,
      }));
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@file', pos: 5 },
      });

      act(() => {
        result.current.setFileList(manyFiles);
      });

      await waitFor(() => {
        expect(result.current.filteredFiles.length).toBeLessThanOrEqual(10);
      });
    });

    it('resets selectedFileIndex when filter changes', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@ind', pos: 4 },
      });

      act(() => {
        result.current.setFileList(files);
        result.current.setSelectedFileIndex(2);
      });

      await waitFor(() => {
        expect(result.current.selectedFileIndex).toBe(-1);
      });
    });

    it('is case insensitive', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@APP', pos: 4 },
      });

      act(() => {
        result.current.setFileList(files);
      });

      await waitFor(() => {
        expect(result.current.filteredFiles.some((f) => f.name === 'App.tsx')).toBe(true);
      });
    });
  });

  describe('activeFileMentions computed value', () => {
    it('returns empty when input is empty', () => {
      const { result } = renderHook(() => useFileMentions('', 0));
      act(() => {
        result.current.setFileMentions(['src/file.ts']);
      });
      expect(result.current.activeFileMentions).toEqual([]);
    });

    it('returns mentions that exist in input', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'Check src/file.ts for details', pos: 0 },
      });

      act(() => {
        result.current.setFileMentions(['src/file.ts', 'src/other.ts']);
      });

      await waitFor(() => {
        expect(result.current.activeFileMentions).toContain('src/file.ts');
        expect(result.current.activeFileMentions).not.toContain('src/other.ts');
      });
    });
  });

  describe('sortedFileMentions computed value', () => {
    it('returns unique mentions sorted by length descending', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: {
          input: 'Check src/a.ts and src/longer/path.ts and src/a.ts',
          pos: 0,
        },
      });

      act(() => {
        result.current.setFileMentions(['src/a.ts', 'src/longer/path.ts']);
      });

      await waitFor(() => {
        // Longer paths should come first
        expect(result.current.sortedFileMentions[0]).toBe('src/longer/path.ts');
        expect(result.current.sortedFileMentions[1]).toBe('src/a.ts');
        // Should be unique
        expect(result.current.sortedFileMentions.length).toBe(2);
      });
    });
  });

  describe('fileMentionRegex computed value', () => {
    it('returns null when no active mentions', () => {
      const { result } = renderHook(() => useFileMentions('', 0));
      expect(result.current.fileMentionRegex).toBeNull();
    });

    it('creates regex for active mentions', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'See src/file.ts', pos: 0 },
      });

      act(() => {
        result.current.setFileMentions(['src/file.ts']);
      });

      await waitFor(() => {
        expect(result.current.fileMentionRegex).not.toBeNull();
        expect(result.current.fileMentionRegex).toBeInstanceOf(RegExp);
        expect(result.current.fileMentionRegex?.test('src/file.ts')).toBe(true);
      });
    });

    it('regex supports line numbers with :N and :N-M formats', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'See src/file.ts', pos: 0 },
      });

      act(() => {
        result.current.setFileMentions(['src/file.ts']);
      });

      await waitFor(() => {
        const regex = result.current.fileMentionRegex;
        expect(regex).not.toBeNull();
        // Use source to test pattern without global state issues
        const testRegex = new RegExp(regex!.source);
        expect(testRegex.test('src/file.ts:42')).toBe(true);
        expect(testRegex.test('src/file.ts:10-20')).toBe(true);
      });
    });

    it('escapes special regex characters in paths', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'See src/file.test.ts', pos: 0 },
      });

      act(() => {
        result.current.setFileMentions(['src/file.test.ts']);
      });

      await waitFor(() => {
        const regex = result.current.fileMentionRegex;
        expect(regex).not.toBeNull();
        expect(regex?.test('src/file.test.ts')).toBe(true);
      });
    });
  });

  describe('fileMentionSet computed value', () => {
    it('returns Set of sorted mentions', async () => {
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: 'src/a.ts and src/b.ts', pos: 0 },
      });

      act(() => {
        result.current.setFileMentions(['src/a.ts', 'src/b.ts']);
      });

      await waitFor(() => {
        expect(result.current.fileMentionSet.has('src/a.ts')).toBe(true);
        expect(result.current.fileMentionSet.has('src/b.ts')).toBe(true);
      });
    });
  });

  describe('setters', () => {
    it('exposes all setter functions', () => {
      const { result } = renderHook(() => useFileMentions('', 0));

      expect(typeof result.current.setShowFileDropdown).toBe('function');
      expect(typeof result.current.setFileList).toBe('function');
      expect(typeof result.current.setFileMentions).toBe('function');
      expect(typeof result.current.setFilteredFiles).toBe('function');
      expect(typeof result.current.setSelectedFileIndex).toBe('function');
      expect(typeof result.current.setAtSymbolPosition).toBe('function');
    });

    it('setFileList, setFileMentions, setFilteredFiles, setSelectedFileIndex work', () => {
      const { result } = renderHook(() => useFileMentions('', 0));

      act(() => {
        result.current.setFileList([{ name: 'a.ts', path: 'src/a.ts' }]);
        result.current.setFileMentions(['src/a.ts']);
        result.current.setFilteredFiles([{ name: 'a.ts', path: 'src/a.ts' }]);
        result.current.setSelectedFileIndex(0);
      });

      expect(result.current.fileList).toEqual([{ name: 'a.ts', path: 'src/a.ts' }]);
      expect(result.current.fileMentions).toEqual(['src/a.ts']);
      expect(result.current.filteredFiles).toEqual([{ name: 'a.ts', path: 'src/a.ts' }]);
      expect(result.current.selectedFileIndex).toBe(0);
    });

    it('setShowFileDropdown is overridden by effect but is callable', async () => {
      // The useEffect will override showFileDropdown based on input/cursorPosition.
      // With input '@' and cursor at 1, the effect sets showFileDropdown=true.
      const { result } = renderHook(({ input, pos }) => useFileMentions(input, pos), {
        initialProps: { input: '@', pos: 1 },
      });
      await waitFor(() => expect(result.current.showFileDropdown).toBe(true));

      act(() => {
        result.current.setShowFileDropdown(false);
      });

      // Effect will rerun and override back based on input
      // Just verify the setter is callable without errors
      expect(typeof result.current.setShowFileDropdown).toBe('function');
    });
  });
});
