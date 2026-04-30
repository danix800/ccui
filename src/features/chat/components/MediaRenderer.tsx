/**
 * MediaRenderer
 *
 * Renders images and videos inline in MCP tool results.
 * Detects generate_image / generate_video results
 * and shows media with appropriate players.
 */

import React, { useState, useRef } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ImageItem {
  url: string;
}

interface VideoItem {
  url: string;
}

interface GenerateImageResult {
  status: string;
  model: string;
  model_description?: string;
  images: ImageItem[];
  prompt: string;
  negative_prompt?: string;
  parameters?: { aspect_ratio?: string; resolution?: string };
  task_id?: string;
  elapsed_seconds?: number;
  poll_count?: number;
}

interface GenerateVideoResult {
  status: string;
  model: string;
  model_description?: string;
  videos: VideoItem[];
  prompt: string;
  parameters?: { aspect_ratio?: string; resolution?: string; duration?: string };
  task_id?: string;
  elapsed_seconds?: number;
  poll_count?: number;
  image_url?: string;
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Small detail badges for generation metadata */
function MediaDetailBadges({
  taskId,
  elapsedSeconds,
  aspectRatio,
  resolution,
  modelDescription,
}: {
  taskId?: string;
  elapsedSeconds?: number;
  aspectRatio?: string;
  resolution?: string;
  modelDescription?: string;
}) {
  const items: string[] = [];
  if (modelDescription) items.push(modelDescription);
  if (resolution) items.push(resolution);
  if (aspectRatio) items.push(aspectRatio);
  if (elapsedSeconds != null) items.push(`${elapsedSeconds}s`);
  if (taskId) items.push(`task:${taskId.slice(0, 8)}`);

  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((label, i) => (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400"
        >
          {label}
        </span>
      ))}
    </div>
  );
}

function ImageGallery({
  images,
  prompt,
  onPreviewImage,
}: {
  images: ImageItem[];
  prompt: string;
  onPreviewImage?: (img: { src: string; alt: string }) => void;
}) {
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
            onClick={() =>
              onPreviewImage?.({
                src: img.url,
                alt: `Generated image ${i + 1}: ${prompt.slice(0, 60)}`,
              })
            }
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
    </div>
  );
}

function VideoPlayer({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  if (error) {
    return (
      <div className="text-sm text-red-500 dark:text-red-400">Failed to load video: {error}</div>
    );
  }

  return (
    <video
      ref={videoRef}
      src={src}
      controls
      className="max-w-full max-h-96 rounded-lg border border-gray-200 dark:border-gray-700"
      onError={() => setError('Video playback error')}
    >
      Your browser does not support video playback.
    </video>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface MediaRendererProps {
  toolName: string;
  content: string;
  onPreviewImage?: (img: { src: string; alt: string }) => void;
}

/**
 * Try to render media content from MCP tool results.
 * Returns null if the content is not a recognized media result.
 */
export function MediaRenderer({
  toolName,
  content,
  onPreviewImage,
}: MediaRendererProps): React.ReactNode {
  // Only handle our media tools — match legacy names, new short names, and facade 'ccui_action'
  let isGenerateImage = toolName === 'generate_image' || toolName === 'gen_img';
  let isGenerateVideo = toolName === 'generate_video' || toolName === 'gen_vid';

  if (!isGenerateImage && !isGenerateVideo && toolName !== 'ccui_action') {
    return null;
  }

  // Try to parse JSON result — MCP tool results may be wrapped as {"result": "<json-string>"}
  let parsed: unknown;
  try {
    const outer = JSON.parse(content);
    // Unwrap {"result": "<json-string>"} if present
    if (
      outer &&
      typeof outer === 'object' &&
      'result' in outer &&
      typeof (outer as Record<string, unknown>).result === 'string'
    ) {
      parsed = JSON.parse((outer as Record<string, unknown>).result as string);
    } else {
      parsed = outer;
    }
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;

  // For facade 'ccui_action' calls, detect media type from content structure
  if (toolName === 'ccui_action') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.images)) {
      isGenerateImage = true;
    } else if (Array.isArray(obj.videos)) {
      isGenerateVideo = true;
    } else {
      return null;
    }
  }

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
        <MediaDetailBadges
          taskId={result.task_id}
          elapsedSeconds={result.elapsed_seconds}
          aspectRatio={result.parameters?.aspect_ratio}
          resolution={result.parameters?.resolution}
          modelDescription={result.model_description}
        />
        <ImageGallery
          images={result.images}
          prompt={result.prompt}
          onPreviewImage={onPreviewImage}
        />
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
        <MediaDetailBadges
          taskId={result.task_id}
          elapsedSeconds={result.elapsed_seconds}
          aspectRatio={result.parameters?.aspect_ratio}
          resolution={result.parameters?.resolution}
          modelDescription={result.model_description}
        />
        <p className="text-xs text-gray-500 dark:text-gray-400 italic truncate">
          &ldquo;{result.prompt}&rdquo;
        </p>
        {result.videos.map((vid, i) => (
          <VideoPlayer key={i} src={vid.url} />
        ))}
      </div>
    );
  }

  return null;
}

export default MediaRenderer;
