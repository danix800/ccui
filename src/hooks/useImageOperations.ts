/**
 * Image operations hooks consolidation
 * Contains: useImageAttachments, useImageTracking
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { useDropzone } from 'react-dropzone';

import { createLogger } from '@/utils/logger';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { SessionListItem } from '@shared/models';

const log = createLogger('useImageOperations');

// ============================================================
// useImageAttachments
// ============================================================

/**
 * Represents an attached image with its metadata
 * This is the canonical type for image attachments throughout the app
 */
export interface AttachedImageItem {
  /** The actual File object */
  file: File;
  /** Unique identifier for this attachment */
  id: string;
  /** Original filename */
  name: string;
}

/**
 * Generate a unique ID for each file attachment
 */
function generateFileId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Custom hook for managing image attachments in chat input
 * Handles image validation, upload states, errors, and dropzone setup.
 * Optionally routes video files to a separate handler when present.
 */
export function useImageAttachments(options?: {
  /** Called when a video file is selected via the unified attachment picker */
  onVideoFile?: (file: File) => void;
}) {
  const [attachedImages, setAttachedImages] = useState<AttachedImageItem[]>([]);
  const [uploadingImages, setUploadingImages] = useState<Map<string, boolean>>(new Map());
  const [imageErrors, setImageErrors] = useState<Map<string, string>>(new Map());
  // Counter to ensure unique IDs even if called in same millisecond
  const idCounterRef = useRef<number>(0);

  const handleImageFiles = useCallback((files: File[]) => {
    const validFiles = files.filter((file) => {
      const isValid = file.type.startsWith('image/') && file.size <= 5 * 1024 * 1024;
      if (!isValid) {
        setImageErrors((prev) =>
          new Map(prev).set(
            file.name,
            !file.type.startsWith('image/') ? 'Not an image file' : 'File too large (max 5MB)'
          )
        );
      }
      return isValid;
    });

    if (validFiles.length > 0) {
      // Wrap each file with a unique ID
      const filesWithIds = validFiles.map((file) => {
        idCounterRef.current += 1;
        return {
          file,
          id: `${generateFileId()}-${idCounterRef.current}`,
          name: file.name,
        };
      });
      setAttachedImages((prev) => [...prev, ...filesWithIds]);
      // Clear any previous errors for valid files
      setImageErrors((prev) => {
        const newErrors = new Map(prev);
        validFiles.forEach((file) => newErrors.delete(file.name));
        return newErrors;
      });
    }
  }, []);

  const handleRemoveImage = useCallback((fileId: string) => {
    setAttachedImages((prev) => prev.filter((item) => item.id !== fileId));
    setUploadingImages((prev) => {
      const newMap = new Map(prev);
      newMap.delete(fileId);
      return newMap;
    });
    setImageErrors((prev) => {
      const newMap = new Map(prev);
      newMap.delete(fileId);
      return newMap;
    });
  }, []);

  // Handle clipboard paste for images
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (!e.clipboardData) return;
      const items = Array.from(e.clipboardData.items) as DataTransferItem[];

      const imageFiles: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            imageFiles.push(file);
          }
        }
      }

      // Fallback for some browsers/platforms
      if (imageFiles.length === 0 && e.clipboardData.files.length > 0) {
        const files = Array.from(e.clipboardData.files) as File[];
        for (const f of files) {
          if (f.type.startsWith('image/')) {
            imageFiles.push(f);
          }
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault();
        handleImageFiles(imageFiles);
      }
    },
    [handleImageFiles]
  );

  // Handle files dropped/selected — route video to video handler, images to image handler
  const handleDroppedFiles = useCallback(
    (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      const videoFiles = files.filter((f) => f.type.startsWith('video/'));

      if (videoFiles.length > 0 && options?.onVideoFile) {
        options.onVideoFile(videoFiles[0]); // only one video at a time
      }
      if (imageFiles.length > 0) {
        handleImageFiles(imageFiles);
      }
    },
    [handleImageFiles, options]
  );

  // Setup dropzone — accepts both images and videos via unified picker
  const dropzoneConfig = useDropzone({
    accept: options?.onVideoFile
      ? {
          'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'],
          'video/*': ['.mp4', '.webm', '.mov', '.avi'],
        }
      : {
          'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'],
        },
    maxSize: 100 * 1024 * 1024, // 100MB (video max; images validated separately in handleImageFiles)
    onDrop: handleDroppedFiles,
    noClick: true, // We'll use our own button
    noKeyboard: true,
  });

  const handleReplaceImage = useCallback((fileId: string, newFile: File) => {
    setAttachedImages((prev) =>
      prev.map((item) =>
        item.id === fileId ? { ...item, file: newFile, name: newFile.name } : item
      )
    );
  }, []);

  const clearImages = useCallback(() => {
    setAttachedImages([]);
    setUploadingImages(new Map());
    setImageErrors(new Map());
  }, []);

  return {
    // State
    attachedImages,
    uploadingImages,
    imageErrors,

    // Handlers
    handleImageFiles,
    handleRemoveImage,
    handleReplaceImage,
    handlePaste,
    clearImages,

    // Dropzone
    ...dropzoneConfig,
  };
}

// ============================================================
// UnifiedImage type
// ============================================================

/**
 * Represents an image that can be displayed in the unified ImageViewer.
 * Supports both file-path-based images (loaded via API) and data-url images (inline base64).
 */
export interface UnifiedImage {
  type: 'file' | 'data-url';
  /** File path for 'file' type images (used to load via API) */
  filePath?: string;
  /** Direct image source URL for 'data-url' type images (e.g. base64 data URL) */
  src?: string;
  /** Display name / alt text */
  alt: string;
}

/** Unique key for deduplication */
function unifiedImageKey(image: UnifiedImage): string {
  return image.type === 'file' ? `file:${image.filePath}` : `data-url:${image.src}`;
}

// ============================================================
// useImageTracking
// ============================================================

/**
 * Custom hook to track and manage images from Read tool results and user messages.
 * Supports both file-path images and data-url (base64) images in a unified sequence.
 */
export function useImageTracking({
  selectedSession,
  onFileOpen,
}: {
  selectedSession: SessionListItem | null;
  onFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: UnifiedImage[],
    currentImage?: UnifiedImage | null
  ) => void;
}) {
  // Ref to store unified images as they're rendered
  const imagesRef = useRef<UnifiedImage[]>([]);
  const imageKeysRef = useRef<Set<string>>(new Set());

  // Clear images when session changes
  useEffect(() => {
    imagesRef.current = [];
    imageKeysRef.current = new Set();
  }, [selectedSession?.id]);

  // Register a unified image
  const registerImage = useCallback((image: UnifiedImage): void => {
    const key = unifiedImageKey(image);
    if (!imageKeysRef.current.has(key)) {
      imageKeysRef.current.add(key);
      imagesRef.current = [...imagesRef.current, image];
    }
  }, []);

  // Register an image by file path (backward-compatible wrapper)
  const registerImagePath = useCallback(
    (filePath: string): void => {
      const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
      const isImage = imageExtensions.some((ext) => filePath.toLowerCase().endsWith(ext));
      if (isImage) {
        registerImage({
          type: 'file',
          filePath,
          alt: filePath.split('/').pop() || filePath,
        });
      }
    },
    [registerImage]
  );

  // Get all registered images
  const getImages = useCallback((): UnifiedImage[] => {
    return [...imagesRef.current];
  }, []);

  // Wrapped onFileOpen that includes image list for navigation
  const handleFileOpenWithImages = useCallback(
    (filePath: string, diffInfo: DiffInfo | null = null): void => {
      if (!onFileOpen) return;

      const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
      const isImage = imageExtensions.some((ext) => filePath.toLowerCase().endsWith(ext));

      if (isImage && !diffInfo) {
        registerImagePath(filePath);
        const imageList = getImages();
        onFileOpen(filePath, diffInfo, imageList);
      } else {
        onFileOpen(filePath, diffInfo);
      }
    },
    [onFileOpen, getImages, registerImagePath]
  );

  // Open a unified image (for data-url images from user messages)
  const handleUnifiedImageOpen = useCallback(
    (image: UnifiedImage): void => {
      if (!onFileOpen) return;
      registerImage(image);
      const imageList = getImages();
      // Use a synthetic path for data-url images; for file images, use the actual path
      const filePath = image.type === 'file' ? (image.filePath ?? '') : `__data_url__:${image.alt}`;
      log.debug('handleUnifiedImageOpen', {
        imageType: image.type,
        imageAlt: image.alt,
        hasSrc: Boolean(image.src),
        filePath,
        imageListLength: imageList.length,
      });
      onFileOpen(filePath, null, imageList, image);
    },
    [onFileOpen, getImages, registerImage]
  );

  return {
    registerImage,
    registerImagePath,
    getImages,
    handleFileOpenWithImages,
    handleUnifiedImageOpen,
  };
}
