/**
 * useEditorState.ts - Custom hook for file/image editor state management
 */

import { useState, useRef, useEffect } from 'react';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { ProjectViewModel } from '@shared/models';
import type { MutableRefObject } from 'react';

interface FileObject {
  name: string;
  path: string;
  projectName?: string;
  diffInfo?: DiffInfo | null;
}

interface UseEditorStateReturn {
  editingFile: FileObject | null;
  editingImage: FileObject | null;
  allImages: string[];
  editorWidth: number;
  isResizing: boolean;
  editorExpanded: boolean;
  resizeRef: MutableRefObject<HTMLDivElement | null>;
  handleFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: string[] | null,
    selectedProject?: ProjectViewModel | null
  ) => void;
  handleImageNavigate: (
    direction: 'next' | 'prev',
    selectedProject?: ProjectViewModel | null
  ) => void;
  handleCloseEditor: () => void;
  handleToggleEditorExpand: () => void;
  handleMouseDown: (e: React.MouseEvent, isMobile: boolean) => void;
}

export function useEditorState(): UseEditorStateReturn {
  const [editingFile, setEditingFile] = useState<FileObject | null>(null);
  const [editingImage, setEditingImage] = useState<FileObject | null>(null);
  const [allImages, setAllImages] = useState<string[]>([]); // Track all images in conversation
  const [editorWidth, setEditorWidth] = useState<number>(600);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [editorExpanded, setEditorExpanded] = useState<boolean>(false);
  const resizeRef = useRef<HTMLDivElement | null>(null);

  const handleFileOpen = (
    filePath: string,
    diffInfo: DiffInfo | null = null,
    imageList: string[] | null = null,
    selectedProject?: ProjectViewModel | null
  ): void => {
    // Create a file object
    const file: FileObject = {
      name: filePath.split('/').pop() || '',
      path: filePath,
      projectName: selectedProject?.name,
      diffInfo: diffInfo, // Pass along diff information if available
    };

    // Check if the file is an image
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
    const isImage = imageExtensions.some((ext) => filePath.toLowerCase().endsWith(ext));

    if (isImage && !diffInfo) {
      // Open in image viewer (no diff support for images)
      setEditingImage(file);
      setEditingFile(null);
      // Store the list of all images if provided
      if (imageList && imageList.length > 0) {
        setAllImages(imageList);
      }
    } else {
      // Open in code editor
      setEditingFile(file);
      setEditingImage(null);
    }
  };

  // Navigate to next/previous image
  const handleImageNavigate = (
    direction: 'next' | 'prev',
    selectedProject?: ProjectViewModel | null
  ): void => {
    if (!editingImage || allImages.length === 0) return;

    const currentIndex = allImages.findIndex((img) => img === editingImage.path);
    if (currentIndex === -1) return;

    let newIndex: number;
    if (direction === 'next') {
      newIndex = currentIndex < allImages.length - 1 ? currentIndex + 1 : 0;
    } else {
      newIndex = currentIndex > 0 ? currentIndex - 1 : allImages.length - 1;
    }

    const newPath = allImages[newIndex];
    setEditingImage({
      name: newPath.split('/').pop() || '',
      path: newPath,
      projectName: selectedProject?.name,
    });
  };

  const handleCloseEditor = (): void => {
    setEditingFile(null);
    setEditingImage(null);
    setEditorExpanded(false);
  };

  const handleToggleEditorExpand = (): void => {
    setEditorExpanded(!editorExpanded);
  };

  // Handle resize functionality
  const handleMouseDown = (e: React.MouseEvent, isMobile: boolean): void => {
    if (isMobile) return; // Disable resize on mobile
    setIsResizing(true);
    e.preventDefault();
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent): void => {
      if (!isResizing) return;

      const container = resizeRef.current?.parentElement;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      const newWidth = containerRect.right - e.clientX;

      // Min width: 300px, Max width: 80% of container
      const minWidth = 300;
      const maxWidth = containerRect.width * 0.8;

      if (newWidth >= minWidth && newWidth <= maxWidth) {
        setEditorWidth(newWidth);
      }
    };

    const handleMouseUp = (): void => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizing]);

  return {
    editingFile,
    editingImage,
    allImages,
    editorWidth,
    isResizing,
    editorExpanded,
    resizeRef,
    handleFileOpen,
    handleImageNavigate,
    handleCloseEditor,
    handleToggleEditorExpand,
    handleMouseDown,
  };
}
