/**
 * MediaRenderer
 *
 * Renders images and videos inline in MCP tool results.
 * Detects generate_image / generate_video / understand_video results
 * and shows media with appropriate players.
 */

import React, { useState, useRef } from 'react';

import { authenticatedFetch } from '@/utils/api';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ImageItem {
  url: string;
}

interface VideoItem {
  url: string;
}

interface FrameItem {
  filename: string;
  data: string; // base64 data URL
  size: number;
}

interface GenerateImageResult {
  status: string;
  model: string;
  images: ImageItem[];
  prompt: string;
}

interface GenerateVideoResult {
  status: string;
  model: string;
  videos: VideoItem[];
  prompt: string;
}

interface UnderstandVideoResult {
  video_path: string;
  frames: FrameItem[];
  transcription: string | null;
  transcription_note?: string;
  transcription_error?: string;
  frame_error?: string;
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ImageGallery({ images, prompt }: { images: ImageItem[]; prompt: string }) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500 dark:text-gray-400 italic truncate">
        &ldquo;{prompt}&rdquo;
      </p>
      <div className="flex flex-wrap gap-2">
        {images.map((img, i) => (
          <div
            key={i}
            className="cursor-pointer rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors"
            onClick={() => setSelectedIdx(i)}
          >
            <img
              src={img.url}
              alt={`Generated ${i + 1}`}
              className="max-w-xs max-h-64 object-contain"
              loading="lazy"
            />
          </div>
        ))}
      </div>

      {/* Lightbox */}
      {selectedIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setSelectedIdx(null)}
        >
          <img
            src={images[selectedIdx].url}
            alt={`Generated ${selectedIdx + 1}`}
            className="max-w-full max-h-full object-contain rounded-lg"
          />
        </div>
      )}
    </div>
  );
}

function VideoPlayer({ src, isLocal }: { src: string; isLocal?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  // For local files, proxy through our API
  const videoSrc = isLocal ? `/api/media/video?path=${encodeURIComponent(src)}` : src;

  // For local files, we need to add auth headers via fetch
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isLocal) return;

    let cancelled = false;
    const url = `/api/media/video?path=${encodeURIComponent(src)}`;

    authenticatedFetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        setBlobUrl(URL.createObjectURL(blob));
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      });

    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocal, src]);

  if (error) {
    return (
      <div className="text-sm text-red-500 dark:text-red-400">Failed to load video: {error}</div>
    );
  }

  const actualSrc = isLocal ? blobUrl : videoSrc;
  if (isLocal && !actualSrc) {
    return (
      <div className="text-sm text-gray-500 dark:text-gray-400 animate-pulse">Loading video...</div>
    );
  }

  return (
    <video
      ref={videoRef}
      src={actualSrc ?? undefined}
      controls
      className="max-w-full max-h-96 rounded-lg border border-gray-200 dark:border-gray-700"
      onError={() => setError('Video playback error')}
    >
      Your browser does not support video playback.
    </video>
  );
}

function FrameGallery({ frames }: { frames: FrameItem[] }) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (frames.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
        Extracted Frames ({frames.length})
      </p>
      <div className="flex flex-wrap gap-1.5">
        {frames.map((frame, i) => (
          <div
            key={i}
            className="cursor-pointer rounded overflow-hidden border border-gray-200 dark:border-gray-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors"
            onClick={() => setSelectedIdx(i)}
          >
            <img
              src={frame.data}
              alt={frame.filename}
              className="w-24 h-16 object-cover"
              loading="lazy"
            />
          </div>
        ))}
      </div>

      {/* Lightbox */}
      {selectedIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setSelectedIdx(null)}
        >
          <img
            src={frames[selectedIdx].data}
            alt={frames[selectedIdx].filename}
            className="max-w-full max-h-full object-contain rounded-lg"
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface MediaRendererProps {
  toolName: string;
  content: string;
}

/**
 * Try to render media content from MCP tool results.
 * Returns null if the content is not a recognized media result.
 */
export function MediaRenderer({ toolName, content }: MediaRendererProps): React.ReactNode {
  // Only handle our media tools
  const isGenerateImage = toolName === 'generate_image';
  const isGenerateVideo = toolName === 'generate_video';
  const isUnderstandVideo = toolName === 'understand_video';

  if (!isGenerateImage && !isGenerateVideo && !isUnderstandVideo) {
    return null;
  }

  // Try to parse JSON result
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;

  // --- generate_image ---
  if (isGenerateImage) {
    const result = parsed as GenerateImageResult;
    if (
      result.status !== 'success' ||
      !Array.isArray(result.images) ||
      result.images.length === 0
    ) {
      return null;
    }

    return (
      <div className="mt-3 space-y-2">
        <div className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-300">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          Generated {result.images.length} image{result.images.length > 1 ? 's' : ''} (
          {result.model})
        </div>
        <ImageGallery images={result.images} prompt={result.prompt} />
      </div>
    );
  }

  // --- generate_video ---
  if (isGenerateVideo) {
    const result = parsed as GenerateVideoResult;
    if (
      result.status !== 'success' ||
      !Array.isArray(result.videos) ||
      result.videos.length === 0
    ) {
      return null;
    }

    return (
      <div className="mt-3 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-300">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
            />
          </svg>
          Generated {result.videos.length} video{result.videos.length > 1 ? 's' : ''} (
          {result.model})
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 italic truncate">
          &ldquo;{result.prompt}&rdquo;
        </p>
        {result.videos.map((vid, i) => (
          <VideoPlayer key={i} src={vid.url} />
        ))}
      </div>
    );
  }

  // --- understand_video ---
  if (isUnderstandVideo) {
    const result = parsed as UnderstandVideoResult;

    return (
      <div className="mt-3 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-blue-700 dark:text-blue-300">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          Video Analysis: {result.video_path.split('/').pop()}
        </div>

        {/* Video player for the source file */}
        <VideoPlayer src={result.video_path} isLocal />

        {/* Extracted frames */}
        {result.frames.length > 0 && <FrameGallery frames={result.frames} />}
        {result.frame_error && (
          <p className="text-xs text-red-500 dark:text-red-400">
            Frame extraction error: {result.frame_error}
          </p>
        )}

        {/* Transcription */}
        {result.transcription !== null && result.transcription !== undefined && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-gray-600 dark:text-gray-300">Transcription</p>
            <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-3 text-sm text-gray-800 dark:text-gray-200">
              {result.transcription || <span className="italic text-gray-400">(empty)</span>}
            </div>
          </div>
        )}
        {result.transcription_note && (
          <p className="text-xs text-gray-500 dark:text-gray-400 italic">
            {result.transcription_note}
          </p>
        )}
        {result.transcription_error && (
          <p className="text-xs text-red-500 dark:text-red-400">
            Transcription error: {result.transcription_error}
          </p>
        )}
      </div>
    );
  }

  return null;
}

export default MediaRenderer;
