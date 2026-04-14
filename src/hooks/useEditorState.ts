/**
 * useEditorState.ts - Custom hook for file/image editor state management
 */

import { useState, useRef, useEffect } from 'react';

import { createLogger } from '@/utils/logger';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { ProjectViewModel } from '@shared/models';
import type { MutableRefObject } from 'react';

const log = createLogger('useEditorState');

interface FileObject {
  name: string;
  path: string;
  projectName?: string;
  diffInfo?: DiffInfo | null;
  /** Direct image source URL (for base64/data-url images) */
  src?: string;
}

interface UseEditorStateReturn {
  editingFile: FileObject | null;
  editingImage: FileObject | null;
  allImages: UnifiedImage[];
  editorWidth: number;
  isResizing: boolean;
  editorExpanded: boolean;
  resizeRef: MutableRefObject<HTMLDivElement | null>;
  handleFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: UnifiedImage[] | null,
    selectedProject?: ProjectViewModel | null,
    currentImage?: UnifiedImage | null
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
  const [allImages, setAllImages] = useState<UnifiedImage[]>([]); // Track all images in conversation
  const [editorWidth, setEditorWidth] = useState<number>(600);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [editorExpanded, setEditorExpanded] = useState<boolean>(false);
  const resizeRef = useRef<HTMLDivElement | null>(null);

  const handleFileOpen = (
    filePath: string,
    diffInfo: DiffInfo | null = null,
    imageList: UnifiedImage[] | null = null,
    selectedProject?: ProjectViewModel | null,
    currentImage?: UnifiedImage | null
  ): void => {
    // Check if this is a synthetic data-url path
    const isDataUrl = filePath.startsWith('__data_url__:');

    // Create a file object
    const file: FileObject = {
      name: isDataUrl ? filePath.replace('__data_url__:', '') : filePath.split('/').pop() || '',
      path: filePath,
      projectName: selectedProject?.path,
      diffInfo: diffInfo,
    };

    // For data-url images, set the src directly from currentImage or fallback to imageList lookup
    if (isDataUrl) {
      if (currentImage?.src) {
        // Direct passthrough — most reliable path
        file.src = currentImage.src;
        log.debug('data-url image: src set from currentImage', {
          altName: file.name,
          srcPreview: currentImage.src.slice(0, 60),
        });
      } else if (imageList) {
        // Fallback: search imageList by alt name
        const altName = filePath.replace('__data_url__:', '');
        const match = imageList.find((img) => img.type === 'data-url' && img.alt === altName);
        log.debug('data-url image: fallback lookup', {
          altName,
          imageListLength: imageList.length,
          matchFound: Boolean(match),
          matchHasSrc: Boolean(match?.src),
        });
        if (match?.src) {
          file.src = match.src;
        }
      }
    }

    // Check if the file is an image
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
    const isImage =
      isDataUrl || imageExtensions.some((ext) => filePath.toLowerCase().endsWith(ext));

    if (isImage && !diffInfo) {
      // Open in image viewer (no diff support for images)
      log.debug('opening image viewer', {
        filePath: file.path,
        hasSrc: Boolean(file.src),
        srcPreview: file.src ? `${file.src.slice(0, 80)}...` : undefined,
        projectName: file.projectName,
        imageListLength: imageList?.length,
      });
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

    // Find current index by matching path or src
    const currentIndex = allImages.findIndex((img) => {
      if (editingImage.src && img.type === 'data-url') {
        return img.src === editingImage.src;
      }
      if (img.type === 'file') {
        return img.filePath === editingImage.path;
      }
      return false;
    });
    if (currentIndex === -1) return;

    let newIndex: number;
    if (direction === 'next') {
      newIndex = currentIndex < allImages.length - 1 ? currentIndex + 1 : 0;
    } else {
      newIndex = currentIndex > 0 ? currentIndex - 1 : allImages.length - 1;
    }

    const newImage = allImages[newIndex];
    if (newImage.type === 'file') {
      setEditingImage({
        name: newImage.filePath?.split('/').pop() || '',
        path: newImage.filePath ?? '',
        projectName: selectedProject?.path,
      });
    } else {
      setEditingImage({
        name: newImage.alt,
        path: `__data_url__:${newImage.alt}`,
        src: newImage.src,
      });
    }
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
