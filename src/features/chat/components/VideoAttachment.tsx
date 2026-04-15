import { Play, X } from 'lucide-react';
import React, { useState, useEffect, useCallback } from 'react';

interface VideoAttachmentProps {
  file: File;
  fileId: string;
  onRemove: (fileId: string) => void;
  uploading?: boolean;
  processingStatus?: string | null;
  error?: string | null;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const VideoAttachment: React.FC<VideoAttachmentProps> = ({
  file,
  fileId,
  onRemove,
  uploading,
  processingStatus,
  error,
}) => {
  const [preview, setPreview] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Close modal on Escape
  useEffect(() => {
    if (!modalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen]);

  const isProcessing = uploading || !!processingStatus;

  const handlePlayClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isProcessing || error) return;
      setModalOpen(true);
    },
    [isProcessing, error]
  );

  return (
    <>
      <div className="relative group">
        <div className="w-32 h-20 rounded overflow-hidden bg-gray-900 flex items-center justify-center">
          {preview ? (
            <>
              <video
                src={preview}
                className="w-full h-full object-cover"
                muted
                preload="metadata"
              />
              {/* Play button overlay */}
              {!isProcessing && !error && (
                <button
                  type="button"
                  onClick={handlePlayClick}
                  className="absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/40 transition-colors cursor-pointer"
                >
                  <Play className="w-6 h-6 text-white fill-white drop-shadow-lg" />
                </button>
              )}
            </>
          ) : (
            <svg
              className="w-8 h-8 text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
          )}
          {isProcessing && (
            <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center rounded">
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mb-1" />
              <div className="text-white text-[10px] px-1 text-center truncate max-w-full">
                {processingStatus || 'Uploading...'}
              </div>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 bg-red-500/60 flex items-center justify-center rounded">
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
        </div>
        <div className="mt-1 text-[10px] text-gray-500 dark:text-gray-400 truncate max-w-[128px]">
          {file.name} ({formatFileSize(file.size)})
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove(fileId);
          }}
          className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity z-10"
          title="Remove video"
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

      {/* Video preview modal */}
      {modalOpen && preview && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-4xl max-h-[90vh] w-full mx-4 overflow-hidden relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white truncate">
                {file.name}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 p-0 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center flex-shrink-0"
                title="Close (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 flex justify-center items-center bg-gray-50 dark:bg-gray-900">
              <video
                src={preview}
                controls
                autoPlay
                className="max-w-full max-h-[70vh] rounded-lg shadow-md"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default React.memo(VideoAttachment);
