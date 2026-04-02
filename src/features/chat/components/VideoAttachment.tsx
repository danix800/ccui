import React, { useState, useEffect } from 'react';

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

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const isProcessing = uploading || !!processingStatus;

  return (
    <div className="relative group">
      <div className="w-32 h-20 rounded overflow-hidden bg-gray-900 flex items-center justify-center">
        {preview ? (
          <video src={preview} className="w-full h-full object-cover" muted preload="metadata" />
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
  );
};

export default React.memo(VideoAttachment);
