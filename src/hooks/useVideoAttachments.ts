import { useState, useCallback } from 'react';

export interface AttachedVideoItem {
  file: File;
  id: string;
  name: string;
}

const VIDEO_MIMES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-msvideo'];
const MAX_VIDEO_SIZE = 100 * 1024 * 1024; // 100MB

function generateId(): string {
  return `vid-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export function useVideoAttachments() {
  const [attachedVideo, setAttachedVideo] = useState<AttachedVideoItem | null>(null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoProcessingStatus, setVideoProcessingStatus] = useState<string | null>(null);

  const handleVideoFile = useCallback((file: File) => {
    if (!VIDEO_MIMES.includes(file.type)) {
      setVideoError('Invalid file type. Only MP4, WebM, MOV, and AVI are allowed.');
      return;
    }
    if (file.size > MAX_VIDEO_SIZE) {
      setVideoError('File too large (max 100MB)');
      return;
    }
    setVideoError(null);
    setAttachedVideo({
      file,
      id: generateId(),
      name: file.name,
    });
  }, []);

  const handleRemoveVideo = useCallback(() => {
    setAttachedVideo(null);
    setVideoError(null);
    setVideoProcessingStatus(null);
  }, []);

  const clearVideo = useCallback(() => {
    setAttachedVideo(null);
    setVideoUploading(false);
    setVideoError(null);
    setVideoProcessingStatus(null);
  }, []);

  return {
    attachedVideo,
    videoUploading,
    videoError,
    videoProcessingStatus,
    handleVideoFile,
    handleRemoveVideo,
    clearVideo,
    setVideoUploading,
    setVideoError,
    setVideoProcessingStatus,
  };
}
