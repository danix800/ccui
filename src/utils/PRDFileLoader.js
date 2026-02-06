import { api } from '../utils/api';

/**
 * Utility for loading PRD files from various sources
 * Handles different content sources: direct content, API file reading, etc.
 */
export class PRDFileLoader {
  /**
   * Load PRD content from a file object
   * @param {Object} file - File object with content, path, or other metadata
   * @param {string} defaultTemplate - Default template to use if loading fails
   * @returns {Promise<{content: string, error?: string}>}
   */
  static async loadContent(file, defaultTemplate = '') {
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

        const data = await response.json();
        return { content: data.content || defaultTemplate };
      }

      // No valid source found, return default template
      return { content: defaultTemplate };
    } catch (error) {
      console.error('Error loading PRD file:', error);

      const errorContent = `# Error Loading PRD

Error: ${error.message}

File: ${file?.name || 'New PRD'}
Path: ${file?.path || 'Not saved yet'}

${defaultTemplate}`;

      return {
        content: errorContent,
        error: error.message
      };
    }
  }

  /**
   * Extract filename from file object or generate default
   * @param {Object} file - File object
   * @param {Function} generateDefault - Function to generate default filename
   * @returns {string} Processed filename
   */
  static extractFileName(file, generateDefault) {
    if (file?.name) {
      // Remove extension for editing
      return file.name.replace(/\.(txt|md)$/, '');
    }

    return generateDefault();
  }

  /**
   * Check if a file has valid content source
   * @param {Object} file - File object to check
   * @returns {boolean} True if file has valid content source
   */
  static hasValidContentSource(file) {
    return !!(file?.content || (file?.projectName && file?.path));
  }
}