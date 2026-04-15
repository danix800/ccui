import React, { useState, useEffect } from 'react';

interface ImageAttachmentProps {
  error?: string | null;
  file: File;
  fileId: string;
  onRemove: (fileId: string) => void;
  uploading?: boolean;
}

/**
 * ImageAttachment - Component for displaying image attachments with preview and upload progress
 *
 * @param {File} file - The image file object
 * @param {string} fileId - Unique identifier for the file
 * @param {function} onRemove - Callback when image is removed, receives fileId
 * @param {boolean} uploading - Whether the image is currently uploading
 * @param {string} error - Error message if upload failed
 */
const ImageAttachment: React.FC<ImageAttachmentProps> = ({
  file,
  fileId,
  onRemove,
  uploading,
  error,
}) => {
  const [preview, setPreview] = useState<string | null>(null);
  const [showFullPreview, setShowFullPreview] = useState<boolean>(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Handle keyboard events for accessibility
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setShowFullPreview(false);
    }
  };

  useEffect(() => {
    if (showFullPreview) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [showFullPreview]);

  return (
    <>
      <div className="relative group">
        <img
          src={preview || undefined}
          alt={file.name}
          className="w-20 h-20 object-cover rounded cursor-pointer hover:opacity-80 transition-opacity"
          onClick={() => setShowFullPreview(true)}
          title="Click to preview"
        />
        {uploading && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded">
            <div className="text-white text-xs">Uploading...</div>
          </div>
        )}
        {error && (
          <div className="absolute inset-0 bg-red-500/50 flex items-center justify-center rounded">
            <svg
              className="w-6 h-6 text-white"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </div>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove(fileId);
          }}
          className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity z-10"
          title="Remove image"
        >
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>

      {/* Full-screen image preview modal */}
      {showFullPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setShowFullPreview(false)}
        >
          <div className="relative max-w-full max-h-full">
            <img
              src={preview || undefined}
              alt={file.name}
              className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent p-4 rounded-b-lg">
              <p className="text-white text-sm truncate">{file.name}</p>
              <p className="text-gray-300 text-xs">{(file.size / 1024).toFixed(1)} KB</p>
            </div>
            <button
              onClick={() => setShowFullPreview(false)}
              className="absolute top-4 right-4 bg-black/50 hover:bg-black/70 text-white rounded-full p-2 transition-colors"
              title="Close preview (Esc)"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default ImageAttachment;
