import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import React, { useEffect, useState, useCallback, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

import type { UnifiedImage } from '@/hooks/useImageOperations';

const log = createLogger('ImageViewer');

interface FileItem {
  name: string;
  path: string;
  projectName: string;
  /** Direct image source URL (for base64/data-url images that don't need API fetch) */
  src?: string;
}

interface ImageViewerProps {
  /** All unified images for fallback src resolution */
  allImages?: UnifiedImage[];
  currentIndex?: number;
  file?: FileItem;
  onClose?: () => void;
  onNavigate?: (direction: 'prev' | 'next') => void;
  totalImages?: number;
}

const SWIPE_THRESHOLD = 50;

const ImageViewer: React.FC<ImageViewerProps> = ({
  file,
  onClose,
  onNavigate,
  allImages,
  currentIndex = -1,
  totalImages = 0,
}) => {
  // Resolve src: prefer file.src, then fallback to allImages lookup for data-url paths
  const resolvedSrc = (() => {
    if (file?.src) return file.src;
    if (file?.path?.startsWith('__data_url__:') && allImages) {
      const altName = file.path.replace('__data_url__:', '');
      log.debug('ImageViewer: fallback lookup', {
        altName,
        allImagesLength: allImages.length,
        allImagesAlts: allImages.map((img) => ({
          type: img.type,
          alt: img.alt,
          hasSrc: Boolean(img.src),
        })),
      });
      const match = allImages.find((img) => img.type === 'data-url' && img.alt === altName);
      if (match?.src) {
        log.debug('ImageViewer: fallback resolved', { altName });
        return match.src;
      }
      log.debug('ImageViewer: fallback FAILED', { altName, matchFound: Boolean(match) });
    }
    if (file?.path?.startsWith('__data_url__:') && !allImages) {
      log.debug('ImageViewer: allImages is undefined/null for data-url path');
    }
    return undefined;
  })();
  const hasDirectSrc = Boolean(resolvedSrc);
  const isDataUrlPath = file?.path?.startsWith('__data_url__:') ?? false;
  // Don't construct API URL for data-url paths — they must use file.src directly
  const imagePath =
    hasDirectSrc || isDataUrlPath
      ? ''
      : `/api/projects/${pathToProjectName(file?.projectName ?? '')}/files/content?path=${encodeURIComponent(file?.path ?? '')}`;

  log.debug('ImageViewer render', {
    hasDirectSrc,
    isDataUrlPath,
    filePath: file?.path,
    fileSrc: resolvedSrc ? `${resolvedSrc.slice(0, 80)}...` : undefined,
    projectName: file?.projectName,
    imagePath: imagePath || '(empty)',
  });
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!hasDirectSrc);

  const hasNavigation = totalImages > 1 && onNavigate;

  // Swipe gesture tracking
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (touchStartX.current === null || touchStartY.current === null || !hasNavigation) return;

      const deltaX = e.changedTouches[0].clientX - touchStartX.current;
      const deltaY = e.changedTouches[0].clientY - touchStartY.current;

      // Only trigger if horizontal swipe is dominant
      if (Math.abs(deltaX) > SWIPE_THRESHOLD && Math.abs(deltaX) > Math.abs(deltaY)) {
        if (deltaX > 0) {
          onNavigate?.('prev');
        } else {
          onNavigate?.('next');
        }
      }

      touchStartX.current = null;
      touchStartY.current = null;
    },
    [hasNavigation, onNavigate]
  );

  // Handle keyboard events
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      } else if (hasNavigation) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          onNavigate?.('prev');
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          onNavigate?.('next');
        }
      }
    },
    [onClose, onNavigate, hasNavigation]
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);

  // Handle click on backdrop to close modal
  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose?.();
    }
  };

  useEffect(() => {
    // For direct src images (base64/data-url), use the resolved src directly
    if (resolvedSrc) {
      setImageUrl(resolvedSrc);
      setLoading(false);
      setError(null);
      return;
    }

    // Data-url paths without src cannot be fetched from API — show error
    if (!imagePath) {
      setImageUrl(null);
      setLoading(false);
      setError('Unable to load image');
      return;
    }

    let objectUrl: string | undefined;
    const controller = new AbortController();

    const loadImage = async () => {
      try {
        setLoading(true);
        setError(null);
        setImageUrl(null);

        const response = await authenticatedFetch(imagePath, {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status}`);
        }

        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        log.error('error loading image', { err });
        setError('Unable to load image');
      } finally {
        setLoading(false);
      }
    };

    loadImage();

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [imagePath, resolvedSrc]);

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
      onClick={handleBackdropClick}
    >
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-4xl max-h-[90vh] w-full mx-4 overflow-hidden relative">
        <div className="flex items-center justify-between p-4 border-b">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white truncate">
              {file?.name}
            </h3>
            {hasNavigation && (
              <span className="text-sm text-gray-500 dark:text-gray-400">
                ({currentIndex + 1} / {totalImages})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {hasNavigation && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate?.('prev')}
                  className="h-8 w-8 p-0"
                  title="Previous image (↑/←)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate?.('next')}
                  className="h-8 w-8 p-0"
                  title="Next image (↓/→)"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="h-8 w-8 p-0"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div
          className="p-4 flex justify-center items-center bg-gray-50 dark:bg-gray-900 min-h-[400px] relative"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {loading && (
            <div className="text-center text-gray-500 dark:text-gray-400">
              <p>Loading image…</p>
            </div>
          )}
          {!loading && imageUrl && (
            <img
              src={imageUrl}
              alt={file?.name}
              className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-md"
            />
          )}
          {!loading && !imageUrl && (
            <div className="text-center text-gray-500 dark:text-gray-400">
              <p>{error || 'Unable to load image'}</p>
              <p className="text-sm mt-2 break-all">{file?.path}</p>
              <p className="text-xs mt-1 text-gray-400">
                hasDirectSrc={String(hasDirectSrc)} | resolvedSrc={resolvedSrc ? 'yes' : 'no'} |
                allImages={String(allImages?.length ?? 0)} | fileSrc={file?.src ? 'yes' : 'no'}
              </p>
            </div>
          )}
        </div>

        <div className="p-4 border-t bg-gray-50 dark:bg-gray-800">
          {!hasDirectSrc && (
            <p className="text-sm text-gray-600 dark:text-gray-400 truncate">{file?.path}</p>
          )}
          {hasNavigation && (
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              <span className="hidden md:inline">Use ↑/↓ or ←/→ to navigate</span>
              <span className="md:hidden">Swipe left/right to navigate</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default ImageViewer;
