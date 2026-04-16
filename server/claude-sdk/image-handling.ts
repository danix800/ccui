/**
 * Image handling and processing for SDK queries
 */

import { promises as fs } from 'fs';
import * as path from 'path';

import { getProjectStoragePath } from '@server/claude-sdk/utilities';
import { createLogger } from '@server/utils/logger';

import type { ImageContentBlock } from '@server/claude-sdk/stream-handler';

const log = createLogger(import.meta.url);

// Type definitions
export interface ImageData {
  data: string; // base64 data URL
}

export interface ImageResult {
  modifiedCommand: string;
  imagePaths: string[];
  imageDir: string | null;
  imageContentBlocks: ImageContentBlock[];
}

/**
 * Handles image processing for SDK queries
 * Saves images to persistent storage for history AND returns base64 content blocks for SDK
 * Images are stored in {serverCwd}/.claude-code-ui/projects/{hash}/images/{sessionId}/ for history
 */
async function handleImages(
  command: string,
  images?: ImageData[],
  cwd?: string,
  sessionId?: string | null
): Promise<ImageResult> {
  const imagePaths: string[] = [];
  const imageContentBlocks: ImageContentBlock[] = []; // Base64 content blocks for SDK
  let imageDir: string | null = null;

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
      // Support both { data } and { url } property names for the base64 data URL
      const imageRecord = image as unknown as Record<string, unknown>;
      const dataUrl =
        (typeof imageRecord.data === 'string' ? imageRecord.data : null) ||
        (typeof imageRecord.url === 'string' ? imageRecord.url : null);

      if (!dataUrl) {
        log.error(
          `Image ${index}: no 'data' or 'url' property found, keys: ${Object.keys(imageRecord).join(', ')}`
        );
        continue;
      }

      // Extract base64 data and mime type
      const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!matches) {
        log.error(
          `Image ${index}: invalid data URL format (length=${dataUrl.length}, prefix=${dataUrl.substring(0, 30)})`
        );
        continue;
      }

      const [, mimeType, base64Data] = matches;
      const validMediaTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
      type ImageMediaType = (typeof validMediaTypes)[number];
      const mediaType: ImageMediaType = validMediaTypes.includes(mimeType as ImageMediaType)
        ? (mimeType as ImageMediaType)
        : 'image/png';
      const extension = mediaType.split('/')[1] || 'png';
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
          media_type: mediaType,
          data: base64Data,
        },
      });
    }

    // Command stays as-is, images are passed separately via content blocks
    log.info(
      `Processed ${imagePaths.length} images: stored to ${imageDir}, passing ${imageContentBlocks.length} base64 blocks to SDK`
    );
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  } catch (error: unknown) {
    log.error('Error processing images for SDK:', {
      err: error instanceof Error ? error : new Error(String(error)),
    });
    return { modifiedCommand: command, imagePaths, imageDir, imageContentBlocks };
  }
}

/**
 * Legacy cleanup function - NO LONGER DELETES FILES
 * Images are now stored persistently in centralized storage
 * This function is kept for backwards compatibility but is now a no-op
 */
async function cleanupTempFiles(imagePaths?: string[], imageDir?: string | null): Promise<void> {
  // NO-OP: Images are now persistent and should NOT be deleted
  // They are stored in centralized storage for later retrieval from session history
  if (imagePaths && imagePaths.length > 0) {
    log.info(`Keeping ${imagePaths.length} persistent images in: ${imageDir}`);
  }
}

export { handleImages, cleanupTempFiles };
