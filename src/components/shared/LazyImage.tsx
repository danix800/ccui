import React from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

import type { PreviewImageArg } from '@/features/chat/components/UserMessage';

const log = createLogger('LazyImage');

interface LazyImageProps {
  alt?: string;
  className?: string;
  imagePath: string;
  onPreviewImage?: (img?: PreviewImageArg) => void;
  projectName?: string;
}

/**
 * LazyImage - Component for loading images from project files with lazy loading support
 *
 * @param {string} imagePath - Path to the image file in the project
 * @param {string} projectName - Name of the project containing the image
 * @param {string} alt - Alt text for the image
 * @param {string} className - Additional CSS classes
 * @param {function} onPreviewImage - Callback when image is clicked for preview
 */
const LazyImage: React.FC<LazyImageProps> = ({
  imagePath,
  projectName,
  alt = 'Image',
  className = '',
  onPreviewImage,
}) => {
  const [imageUrl, setImageUrl] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const objectUrlRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    let isMounted = true;
    const loadImage = async () => {
      if (!imagePath || !projectName) return;

      try {
        setLoading(true);
        setError(null);

        // Use the files/content API to fetch the image
        const response = await authenticatedFetch(
          `/api/projects/${pathToProjectName(projectName)}/files/content?path=${encodeURIComponent(imagePath)}`
        );

        if (!response.ok) {
          throw new Error('Failed to load image');
        }

        const blob = await response.blob();
        if (isMounted) {
          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
          }
          const url = URL.createObjectURL(blob);
          objectUrlRef.current = url;
          setImageUrl(url);
          setLoading(false);
        }
      } catch (err: unknown) {
        log.error('failed to load image', { imagePath, err });
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load image');
          setLoading(false);
        }
      }
    };

    if (imagePath && projectName) {
      loadImage();
    }

    return () => {
      isMounted = false;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [imagePath, projectName]);

  if (loading) {
    return (
      <div
        className={`bg-gray-200 dark:bg-gray-700 rounded-lg animate-pulse flex items-center justify-center ${className}`}
        style={{ minHeight: '100px', minWidth: '100px' }}
      >
        <svg
          className="w-6 h-6 text-gray-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={`bg-gray-100 dark:bg-gray-800 rounded-lg p-2 text-xs text-gray-500 dark:text-gray-400 ${className}`}
      >
        <div className="flex items-center gap-1">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
          <span>Image unavailable</span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={imageUrl || undefined}
      alt={alt}
      className={`rounded-lg max-w-full h-auto cursor-pointer hover:opacity-90 transition-opacity ${className}`}
      onClick={() => onPreviewImage?.({ src: imageUrl ?? '', alt })}
    />
  );
};

export default LazyImage;
