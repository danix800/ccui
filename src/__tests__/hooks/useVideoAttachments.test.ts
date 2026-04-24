import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useVideoAttachments } from '@/hooks/useVideoAttachments';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

function makeFile(name: string, type: string, size: number): File {
  const file = new File(['x'.repeat(size)], name, { type });
  return file;
}

describe('useVideoAttachments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('initializes with null attachedVideo', () => {
    const { result } = renderHook(() => useVideoAttachments());
    expect(result.current.attachedVideo).toBeNull();
  });

  it('initializes videoUploading to false', () => {
    const { result } = renderHook(() => useVideoAttachments());
    expect(result.current.videoUploading).toBe(false);
  });

  it('initializes videoError to null', () => {
    const { result } = renderHook(() => useVideoAttachments());
    expect(result.current.videoError).toBeNull();
  });

  it('initializes videoProcessingStatus to null', () => {
    const { result } = renderHook(() => useVideoAttachments());
    expect(result.current.videoProcessingStatus).toBeNull();
  });

  it('handleVideoFile accepts mp4 files', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.mp4', 'video/mp4', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo).not.toBeNull();
    expect(result.current.attachedVideo?.name).toBe('video.mp4');
  });

  it('handleVideoFile accepts webm files', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.webm', 'video/webm', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo).not.toBeNull();
  });

  it('handleVideoFile accepts quicktime files', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.mov', 'video/quicktime', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo).not.toBeNull();
  });

  it('handleVideoFile accepts avi files', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.avi', 'video/x-msvideo', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo).not.toBeNull();
  });

  it('handleVideoFile rejects invalid file types', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('doc.pdf', 'application/pdf', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo).toBeNull();
    expect(result.current.videoError).toContain('Invalid file type');
  });

  it('handleVideoFile rejects files over 100MB', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const size = 101 * 1024 * 1024;
    const file = makeFile('big.mp4', 'video/mp4', size);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo).toBeNull();
    expect(result.current.videoError).toContain('too large');
  });

  it('handleVideoFile clears previous error on valid file', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const badFile = makeFile('doc.txt', 'text/plain', 1024);
    act(() => {
      result.current.handleVideoFile(badFile);
    });
    expect(result.current.videoError).not.toBeNull();
    const goodFile = makeFile('video.mp4', 'video/mp4', 1024);
    act(() => {
      result.current.handleVideoFile(goodFile);
    });
    expect(result.current.videoError).toBeNull();
  });

  it('attached video has an auto-generated id', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.mp4', 'video/mp4', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    expect(result.current.attachedVideo?.id).toMatch(/^vid-/);
  });

  it('handleRemoveVideo clears attachedVideo', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.mp4', 'video/mp4', 1024);
    act(() => {
      result.current.handleVideoFile(file);
    });
    act(() => {
      result.current.handleRemoveVideo();
    });
    expect(result.current.attachedVideo).toBeNull();
  });

  it('handleRemoveVideo clears videoError', () => {
    const { result } = renderHook(() => useVideoAttachments());
    act(() => {
      result.current.setVideoError('some error');
    });
    act(() => {
      result.current.handleRemoveVideo();
    });
    expect(result.current.videoError).toBeNull();
  });

  it('handleRemoveVideo clears videoProcessingStatus', () => {
    const { result } = renderHook(() => useVideoAttachments());
    act(() => {
      result.current.setVideoProcessingStatus('processing');
    });
    act(() => {
      result.current.handleRemoveVideo();
    });
    expect(result.current.videoProcessingStatus).toBeNull();
  });

  it('clearVideo resets all state', () => {
    const { result } = renderHook(() => useVideoAttachments());
    const file = makeFile('video.mp4', 'video/mp4', 1024);
    act(() => {
      result.current.handleVideoFile(file);
      result.current.setVideoUploading(true);
      result.current.setVideoProcessingStatus('processing');
    });
    act(() => {
      result.current.clearVideo();
    });
    expect(result.current.attachedVideo).toBeNull();
    expect(result.current.videoUploading).toBe(false);
    expect(result.current.videoError).toBeNull();
    expect(result.current.videoProcessingStatus).toBeNull();
  });

  it('setVideoUploading updates videoUploading', () => {
    const { result } = renderHook(() => useVideoAttachments());
    act(() => {
      result.current.setVideoUploading(true);
    });
    expect(result.current.videoUploading).toBe(true);
  });

  it('setVideoProcessingStatus updates status', () => {
    const { result } = renderHook(() => useVideoAttachments());
    act(() => {
      result.current.setVideoProcessingStatus('uploading...');
    });
    expect(result.current.videoProcessingStatus).toBe('uploading...');
  });
});
