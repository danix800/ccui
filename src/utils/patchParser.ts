/**
 * Patch parsing utilities
 * Handles parsing of diff patches for file modifications
 */

/**
 * Patch parse result
 */
export interface PatchParseResult {
  oldContent: string;
  newContent: string;
}

/**
 * Parse a patch string to extract old and new content
 * @param patch - The patch string in unified diff format
 * @returns Object with oldContent and newContent
 */
export function parsePatch(patch: string): PatchParseResult {
  const patchLines = patch.split('\n');
  const oldLines: string[] = [];
  const newLines: string[] = [];
  let inPatch = false;

  for (const line of patchLines) {
    if (line.startsWith('@@')) {
      inPatch = true;
    } else if (inPatch) {
      if (line.startsWith('-')) {
        oldLines.push(line.substring(1));
      } else if (line.startsWith('+')) {
        newLines.push(line.substring(1));
      } else if (line.startsWith(' ')) {
        // Context line - add to both
        oldLines.push(line.substring(1));
        newLines.push(line.substring(1));
      }
    }
  }

  return {
    oldContent: oldLines.join('\n') || patch,
    newContent: newLines.join('\n') || patch
  };
}

/**
 * Validate if a string is a valid patch format
 * @param patch - The patch string to validate
 * @returns True if valid patch format
 */
export function isValidPatch(patch: any): boolean {
  if (!patch || typeof patch !== 'string') {
    return false;
  }

  // Check for unified diff markers
  const lines = patch.split('\n');
  return lines.some(line =>
    line.startsWith('@@') ||
    line.startsWith('---') ||
    line.startsWith('+++')
  );
}

/**
 * Extract file path from patch header
 * @param patch - The patch string
 * @returns Extracted file path or null if not found
 */
export function extractFilePathFromPatch(patch: any): string | null {
  if (!patch || typeof patch !== 'string') {
    return null;
  }

  const lines = patch.split('\n');
  for (const line of lines) {
    if (line.startsWith('---')) {
      // Extract path from "--- a/path/to/file" or "--- path/to/file"
      const match = line.match(/^---\s+(?:a\/)?(.+?)(?:\s+|$)/);
      if (match && match[1] !== '/dev/null') {
        return match[1];
      }
    } else if (line.startsWith('+++')) {
      // Extract path from "+++ b/path/to/file" or "+++ path/to/file"
      const match = line.match(/^\+\+\+\s+(?:b\/)?(.+?)(?:\s+|$)/);
      if (match && match[1] !== '/dev/null') {
        return match[1];
      }
    }
  }

  return null;
}