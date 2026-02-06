import { useState, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';

/**
 * Custom hook for managing image attachments in chat input
 * Handles image validation, upload states, errors, and dropzone setup
 */
export function useImageAttachments() {
  const [attachedImages, setAttachedImages] = useState([]);
  const [uploadingImages, setUploadingImages] = useState(new Map());
  const [imageErrors, setImageErrors] = useState(new Map());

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
      setAttachedImages(prev => [...prev, ...validFiles]);
      // Clear any previous errors for valid files
      setImageErrors(prev => {
        const newErrors = new Map(prev);
        validFiles.forEach(file => newErrors.delete(file.name));
        return newErrors;
      });
    }
  }, []);

  const handleRemoveImage = useCallback((fileName) => {
    setAttachedImages(prev => prev.filter(file => file.name !== fileName));
    setUploadingImages(prev => {
      const newMap = new Map(prev);
      newMap.delete(fileName);
      return newMap;
    });
    setImageErrors(prev => {
      const newMap = new Map(prev);
      newMap.delete(fileName);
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
