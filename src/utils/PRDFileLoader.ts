import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { PRDFile } from '@/features/taskmaster/types';

const log = createLogger('PRDFileLoader');

/**
 * Load content result interface
 */
export interface LoadContentResult {
  content: string;
  error?: string;
}

/**
 * Utility for loading PRD files from various sources
 * Handles different content sources: direct content, API file reading, etc.
 */
export class PRDFileLoader {
  /**
   * Load PRD content from a file object
   * @param file - File object with content, path, or other metadata
   * @param defaultTemplate - Default template to use if loading fails
   * @returns Promise with content and optional error
   */
  static async loadContent(
    file: PRDFile,
    defaultTemplate: string = ''
  ): Promise<LoadContentResult> {
    try {
      // If content is directly provided (for existing PRDs loaded from API)
      if (file.content) {
        return { content: file.content };
      }

      // Fallback to loading from file path (legacy support)
      if (file.projectName && file.path) {
        const response = await api.readFile(file.projectName, file.path);

        if (!response.ok) {
          throw new Error(`Failed to load file: ${response.status} ${response.statusText}`);
        }

        const data: unknown = await response.json();
        const content =
          typeof data === 'object' &&
          data !== null &&
          'content' in data &&
          typeof data.content === 'string'
            ? data.content
            : defaultTemplate;
        return { content };
      }

      // No valid source found, return default template
      return { content: defaultTemplate };
    } catch (error) {
      log.error('error loading PRD file', { err: error });

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const errorContent = `# Error Loading PRD

Error: ${errorMessage}

File: ${file?.name || 'New PRD'}
Path: ${file?.path || 'Not saved yet'}

${defaultTemplate}`;

      return {
        content: errorContent,
        error: errorMessage,
      };
    }
  }

  /**
   * Extract filename from file object or generate default
   * @param file - File object
   * @param generateDefault - Function to generate default filename
   * @returns Processed filename
   */
  static extractFileName(file: PRDFile | null | undefined, generateDefault: () => string): string {
    if (file?.name) {
      // Remove extension for editing
      return file.name.replace(/\.(txt|md)$/, '');
    }

    return generateDefault();
  }

  /**
   * Check if a file has valid content source
   * @param file - File object to check
   * @returns True if file has valid content source
   */
  static hasValidContentSource(file: PRDFile | null | undefined): boolean {
    return !!(file?.content || (file?.projectName && file?.path));
  }
}
