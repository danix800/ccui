/**
 * Image handling and processing for SDK queries
 */

import { promises as fs } from 'fs';
import path from 'path';
import { getProjectStoragePath } from './utilities.js';

/**
 * Handles image processing for SDK queries
 * Saves images to persistent storage for history AND returns base64 content blocks for SDK
 * Images are stored in {serverCwd}/.claude-code-ui/projects/{hash}/images/{sessionId}/ for history
 * @param {string} command - Original user prompt
 * @param {Array} images - Array of image objects with base64 data
 * @param {string} cwd - Working directory (project path) for determining storage location
 * @param {string} sessionId - Session ID for organizing images (optional)
 * @returns {Promise<Object>} {modifiedCommand, imagePaths, imageDir, imageContentBlocks}
 */
async function handleImages(command, images, cwd, sessionId = null) {
  const imagePaths = [];
  const imageContentBlocks = []; // Base64 content blocks for SDK
  let imageDir = null;

  if (!images || images.length === 0) {
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  }

  try {
    // Create PERSISTENT directory for images in centralized storage
    // This ensures images survive session restarts and can be loaded from history
    // without polluting the user's project directory
    const projectPath = cwd || process.cwd();
    const timestamp = Date.now().toString();
    const sessionFolder = sessionId || timestamp;
    imageDir = getProjectStoragePath(projectPath, path.join('images', sessionFolder, timestamp));
    await fs.mkdir(imageDir, { recursive: true });

    // Process each image
    for (const [index, image] of images.entries()) {
      // Extract base64 data and mime type
      const matches = image.data.match(/^data:([^;]+);base64,(.+)$/);
      if (!matches) {
        console.error('Invalid image data format');
        continue;
      }

      const [, mimeType, base64Data] = matches;
      const extension = mimeType.split('/')[1] || 'png';
      const filename = `image_${index}.${extension}`;
      const filepath = path.join(imageDir, filename);

      // Write base64 data to file for persistent storage (history display)
      await fs.writeFile(filepath, Buffer.from(base64Data, 'base64'));
      imagePaths.push(filepath);

      // Create base64 content block for SDK (no file path needed)
      imageContentBlocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: mimeType,
          data: base64Data
        }
      });
    }

    // Command stays as-is, images are passed separately via content blocks
    console.log(`Processed ${imagePaths.length} images: stored to ${imageDir}, passing ${imageContentBlocks.length} base64 blocks to SDK`);
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  } catch (error) {
    console.error('Error processing images for SDK:', error);
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  }
}

/**
 * Legacy cleanup function - NO LONGER DELETES FILES
 * Images are now stored persistently in centralized storage
 * This function is kept for backwards compatibility but is now a no-op
 * @param {Array<string>} imagePaths - Array of image file paths (not deleted)
 * @param {string} imageDir - Image directory path (not deleted)
 */
async function cleanupTempFiles(imagePaths, imageDir) {
  // NO-OP: Images are now persistent and should NOT be deleted
  // They are stored in centralized storage for later retrieval from session history
  if (imagePaths && imagePaths.length > 0) {
    console.log(`[Image Storage] Keeping ${imagePaths.length} persistent images in: ${imageDir}`);
  }
}

export {
  handleImages,
  cleanupTempFiles
};