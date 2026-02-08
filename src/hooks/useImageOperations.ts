/**
 * Image operations hooks consolidation
 * Contains: useImageAttachments, useImageTracking
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { useDropzone } from 'react-dropzone';

// ============================================================
// useImageAttachments
// ============================================================

/**
 * Generate a unique ID for each file attachment
 */
function generateFileId() {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Custom hook for managing image attachments in chat input
 * Handles image validation, upload states, errors, and dropzone setup
 */
export function useImageAttachments() {
  const [attachedImages, setAttachedImages] = useState<any>([]);
  const [uploadingImages, setUploadingImages] = useState<any>(new Map());
  const [imageErrors, setImageErrors] = useState<any>(new Map());
  // Counter to ensure unique IDs even if called in same millisecond
  const idCounterRef = useRef<any>(0);

  const handleImageFiles = useCallback((files) => {
    const validFiles = files.filter(file => {
      const isValid = file.type.startsWith('image/') && file.size <= 5 * 1024 * 1024;
      if (!isValid) {
        setImageErrors(prev => new Map(prev).set(file.name,
          !file.type.startsWith('image/') ? 'Not an image file' : 'File too large (max 5MB)'
        ));
      }
      return isValid;
    });

    if (validFiles.length > 0) {
      // Wrap each file with a unique ID
      const filesWithIds = validFiles.map(file => {
        idCounterRef.current += 1;
        return {
          file,
          id: `${generateFileId()}-${idCounterRef.current}`,
          name: file.name
        };
      });
      setAttachedImages(prev => [...prev, ...filesWithIds]);
      // Clear any previous errors for valid files
      setImageErrors(prev => {
        const newErrors = new Map(prev);
        validFiles.forEach(file => newErrors.delete(file.name));
        return newErrors;
      });
    }
  }, []);

  const handleRemoveImage = useCallback((fileId) => {
    setAttachedImages(prev => prev.filter(item => item.id !== fileId));
    setUploadingImages(prev => {
      const newMap = new Map(prev);
      newMap.delete(fileId);
      return newMap;
    });
    setImageErrors(prev => {
      const newMap = new Map(prev);
      newMap.delete(fileId);
      return newMap;
    });
  }, []);

  // Handle clipboard paste for images
  const handlePaste = useCallback((e) => {
    const items = Array.from(e.clipboardData.items);

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          handleImageFiles([file]);
        }
      }
    }

    // Fallback for some browsers/platforms
    if (items.length === 0 && e.clipboardData.files.length > 0) {
      const files = Array.from(e.clipboardData.files);
      const imageFiles = files.filter(f => f.type.startsWith('image/'));
      if (imageFiles.length > 0) {
        handleImageFiles(imageFiles);
      }
    }
  }, [handleImageFiles]);

  // Setup dropzone
  const dropzoneConfig = useDropzone({
    accept: {
      'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']
    },
    maxSize: 5 * 1024 * 1024, // 5MB
    maxFiles: 5,
    onDrop: handleImageFiles,
    noClick: true, // We'll use our own button
    noKeyboard: true
  });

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
    handlePaste,
    clearImages,

    // Dropzone
    ...dropzoneConfig
  };
}

// ============================================================
// useImageTracking
// ============================================================

/**
 * Custom hook to track and manage image paths from Read tool results
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useImageTracking({
  selectedSession,
  onFileOpen
}) {
  // Ref to store image paths as they're rendered
  const imagePathsRef = useRef<any>([]);

  // Clear image paths when session changes
  useEffect(() => {
    imagePathsRef.current = [];
  }, [selectedSession?.id]);

  // Function to register an image path when a Read tool renders
  const registerImagePath = useCallback((filePath) => {
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
    const isImage = imageExtensions.some(ext => filePath.toLowerCase().endsWith(ext));

    if (isImage && !imagePathsRef.current.includes(filePath)) {
      imagePathsRef.current = [...imagePathsRef.current, filePath];
    }
  }, []);

  // Get all registered image paths
  const getImagePaths = useCallback(() => {
    return [...imagePathsRef.current];
  }, []);

  // Wrapped onFileOpen that includes image list for navigation
  const handleFileOpenWithImages = useCallback((filePath, diffInfo = null) => {
    if (!onFileOpen) return;

    const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
    const isImage = imageExtensions.some(ext => filePath.toLowerCase().endsWith(ext));

    if (isImage && !diffInfo) {
      // Register this image path
      registerImagePath(filePath);
      const imageList = getImagePaths();
      onFileOpen(filePath, diffInfo, imageList);
    } else {
      onFileOpen(filePath, diffInfo);
    }
  }, [onFileOpen, getImagePaths, registerImagePath]);

  return {
    registerImagePath,
    getImagePaths,
    handleFileOpenWithImages
  };
}
