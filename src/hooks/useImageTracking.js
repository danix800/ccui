import { useCallback, useEffect, useRef } from 'react';

/**
 * Custom hook to track and manage image paths from Read tool results
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useImageTracking({
  selectedSession,
  onFileOpen
}) {
  // Ref to store image paths as they're rendered
  const imagePathsRef = useRef([]);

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
