import React, { useEffect } from 'react';

interface ImagePreviewModalProps {
  image?: unknown;
  onClose?: () => void;
}

/**
 * ImagePreviewModal - Full-screen modal for previewing images
 * Unified style with ImageViewer component
 */
const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({ image, onClose }) => {
  // Handle Escape key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isPreviewImage = (value: unknown): value is { src: string; alt?: string | undefined } =>
    typeof value === 'object' &&
    value !== null &&
    'src' in value &&
    typeof (value as { src?: unknown }).src === 'string';

  if (!isPreviewImage(image)) return null;

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-4xl max-h-[90vh] w-full mx-4 overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white truncate">
            {image.alt || 'Image preview'}
          </h3>
          <button
            onClick={onClose}
            className="h-8 w-8 p-0 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center"
            title="Close (Esc)"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <div className="p-4 flex justify-center items-center bg-gray-50 dark:bg-gray-900 min-h-[400px]">
          <img
            src={image.src}
            alt={image.alt || 'Image preview'}
            className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-md"
          />
        </div>
      </div>
    </div>
  );
};

export default React.memo(ImagePreviewModal);
