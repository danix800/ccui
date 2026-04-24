import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useEditorState } from '@/hooks/useEditorState';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useEditorState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('returns null editingFile initially', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.editingFile).toBeNull();
    });

    it('returns null editingImage initially', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.editingImage).toBeNull();
    });

    it('returns empty allImages array initially', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.allImages).toEqual([]);
    });

    it('returns default editorWidth of 600', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.editorWidth).toBe(600);
    });

    it('returns isResizing=false initially', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.isResizing).toBe(false);
    });

    it('returns editorExpanded=false initially', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.editorExpanded).toBe(false);
    });

    it('returns a resizeRef object', () => {
      const { result } = renderHook(() => useEditorState());
      expect(result.current.resizeRef).toBeDefined();
      expect(result.current.resizeRef).toHaveProperty('current');
    });
  });

  describe('handleFileOpen', () => {
    it('opens a code file in editor when no image extension', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/src/App.tsx');
      });

      expect(result.current.editingFile).not.toBeNull();
      expect(result.current.editingFile?.path).toBe('/project/src/App.tsx');
      expect(result.current.editingFile?.name).toBe('App.tsx');
      expect(result.current.editingImage).toBeNull();
    });

    it('opens image file in image viewer', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/assets/logo.png');
      });

      expect(result.current.editingImage).not.toBeNull();
      expect(result.current.editingImage?.path).toBe('/project/assets/logo.png');
      expect(result.current.editingFile).toBeNull();
    });

    it('opens jpg file as image', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/photo.jpg');
      });

      expect(result.current.editingImage).not.toBeNull();
    });

    it('opens webp file as image', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/photo.webp');
      });

      expect(result.current.editingImage).not.toBeNull();
    });

    it('opens svg file as image', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/icon.svg');
      });

      expect(result.current.editingImage).not.toBeNull();
    });

    it('opens png with diffInfo in code editor (not image viewer)', () => {
      const { result } = renderHook(() => useEditorState());
      const diffInfo = { oldContent: 'a', newContent: 'b' } as {
        oldContent: string;
        newContent: string;
      };

      act(() => {
        result.current.handleFileOpen('/project/image.png', diffInfo as unknown as null);
      });

      // When diffInfo is provided, image files open in code editor
      expect(result.current.editingFile).not.toBeNull();
      expect(result.current.editingImage).toBeNull();
    });

    it('stores imageList in allImages when opening image', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'file' as const, filePath: '/project/assets/logo.png', alt: 'logo.png' },
        { type: 'file' as const, filePath: '/project/assets/bg.jpg', alt: 'bg.jpg' },
      ];

      act(() => {
        result.current.handleFileOpen('/project/assets/logo.png', null, imageList);
      });

      expect(result.current.allImages).toEqual(imageList);
    });

    it('sets projectName from selectedProject when provided', () => {
      const { result } = renderHook(() => useEditorState());
      const project = { path: '/project', name: 'my-project' } as { path: string; name: string };

      act(() => {
        result.current.handleFileOpen(
          '/project/src/App.tsx',
          null,
          null,
          project as unknown as null
        );
      });

      expect(result.current.editingFile?.projectName).toBe('/project');
    });

    it('handles data-url path (__data_url__:alt-name)', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('__data_url__:screenshot.png');
      });

      expect(result.current.editingImage).not.toBeNull();
      expect(result.current.editingImage?.name).toBe('screenshot.png');
    });

    it('sets src from currentImage for data-url path', () => {
      const { result } = renderHook(() => useEditorState());
      const currentImage = {
        type: 'data-url' as const,
        alt: 'screenshot',
        src: 'data:image/png;base64,abc',
      };

      act(() => {
        result.current.handleFileOpen(
          '__data_url__:screenshot',
          null,
          null,
          null,
          currentImage as unknown as null
        );
      });

      expect(result.current.editingImage?.src).toBe('data:image/png;base64,abc');
    });

    it('falls back to imageList for data-url src when no currentImage', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'data-url' as const, alt: 'screenshot', src: 'data:image/png;base64,xyz' },
      ];

      act(() => {
        result.current.handleFileOpen('__data_url__:screenshot', null, imageList);
      });

      expect(result.current.editingImage?.src).toBe('data:image/png;base64,xyz');
    });

    it('closes previous image when opening code file', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/logo.png');
      });
      expect(result.current.editingImage).not.toBeNull();

      act(() => {
        result.current.handleFileOpen('/project/src/App.tsx');
      });
      expect(result.current.editingImage).toBeNull();
      expect(result.current.editingFile).not.toBeNull();
    });

    it('closes previous file when opening image', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/src/App.tsx');
      });
      expect(result.current.editingFile).not.toBeNull();

      act(() => {
        result.current.handleFileOpen('/project/logo.png');
      });
      expect(result.current.editingFile).toBeNull();
      expect(result.current.editingImage).not.toBeNull();
    });

    it('extracts filename from path', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/deep/nested/dir/file.ts');
      });

      expect(result.current.editingFile?.name).toBe('file.ts');
    });

    it('handles uppercase image extensions case-insensitively', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/PHOTO.PNG');
      });

      expect(result.current.editingImage).not.toBeNull();
    });
  });

  describe('handleCloseEditor', () => {
    it('clears editingFile', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/src/App.tsx');
      });

      act(() => {
        result.current.handleCloseEditor();
      });

      expect(result.current.editingFile).toBeNull();
    });

    it('clears editingImage', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/logo.png');
      });

      act(() => {
        result.current.handleCloseEditor();
      });

      expect(result.current.editingImage).toBeNull();
    });

    it('collapses editor when closed', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleToggleEditorExpand();
      });
      expect(result.current.editorExpanded).toBe(true);

      act(() => {
        result.current.handleCloseEditor();
      });

      expect(result.current.editorExpanded).toBe(false);
    });
  });

  describe('handleToggleEditorExpand', () => {
    it('toggles editorExpanded from false to true', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleToggleEditorExpand();
      });

      expect(result.current.editorExpanded).toBe(true);
    });

    it('toggles editorExpanded from true to false', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleToggleEditorExpand();
      });
      expect(result.current.editorExpanded).toBe(true);

      act(() => {
        result.current.handleToggleEditorExpand();
      });

      expect(result.current.editorExpanded).toBe(false);
    });
  });

  describe('handleMouseDown', () => {
    it('does nothing on mobile (isMobile=true)', () => {
      const { result } = renderHook(() => useEditorState());

      const mockEvent = {
        preventDefault: vi.fn(),
      } as unknown as React.MouseEvent;

      act(() => {
        result.current.handleMouseDown(mockEvent, true);
      });

      expect(result.current.isResizing).toBe(false);
      expect(mockEvent.preventDefault).not.toHaveBeenCalled();
    });

    it('starts resizing and calls preventDefault on desktop', () => {
      const { result } = renderHook(() => useEditorState());

      const mockEvent = {
        preventDefault: vi.fn(),
      } as unknown as React.MouseEvent;

      act(() => {
        result.current.handleMouseDown(mockEvent, false);
      });

      expect(result.current.isResizing).toBe(true);
      expect(mockEvent.preventDefault).toHaveBeenCalled();
    });
  });

  describe('handleImageNavigate', () => {
    it('does nothing when no editingImage', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleImageNavigate('next');
      });

      expect(result.current.editingImage).toBeNull();
    });

    it('does nothing when allImages is empty', () => {
      const { result } = renderHook(() => useEditorState());

      act(() => {
        result.current.handleFileOpen('/project/logo.png');
      });

      act(() => {
        result.current.handleImageNavigate('next');
      });

      // allImages is empty, so navigation should not change state
      expect(result.current.editingImage).not.toBeNull();
    });

    it('navigates to next file image', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'file' as const, filePath: '/project/a.png', alt: 'a.png' },
        { type: 'file' as const, filePath: '/project/b.png', alt: 'b.png' },
      ];

      act(() => {
        result.current.handleFileOpen('/project/a.png', null, imageList);
      });

      act(() => {
        result.current.handleImageNavigate('next');
      });

      expect(result.current.editingImage?.path).toBe('/project/b.png');
    });

    it('wraps to first image when navigating next from last', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'file' as const, filePath: '/project/a.png', alt: 'a.png' },
        { type: 'file' as const, filePath: '/project/b.png', alt: 'b.png' },
      ];

      act(() => {
        result.current.handleFileOpen('/project/b.png', null, imageList);
      });

      act(() => {
        result.current.handleImageNavigate('next');
      });

      expect(result.current.editingImage?.path).toBe('/project/a.png');
    });

    it('navigates to previous file image', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'file' as const, filePath: '/project/a.png', alt: 'a.png' },
        { type: 'file' as const, filePath: '/project/b.png', alt: 'b.png' },
      ];

      act(() => {
        result.current.handleFileOpen('/project/b.png', null, imageList);
      });

      act(() => {
        result.current.handleImageNavigate('prev');
      });

      expect(result.current.editingImage?.path).toBe('/project/a.png');
    });

    it('wraps to last image when navigating prev from first', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'file' as const, filePath: '/project/a.png', alt: 'a.png' },
        { type: 'file' as const, filePath: '/project/b.png', alt: 'b.png' },
      ];

      act(() => {
        result.current.handleFileOpen('/project/a.png', null, imageList);
      });

      act(() => {
        result.current.handleImageNavigate('prev');
      });

      expect(result.current.editingImage?.path).toBe('/project/b.png');
    });

    it('navigates data-url images by src match', () => {
      const { result } = renderHook(() => useEditorState());
      const imageList = [
        { type: 'data-url' as const, alt: 'img1', src: 'data:image/png;base64,aaa' },
        { type: 'data-url' as const, alt: 'img2', src: 'data:image/png;base64,bbb' },
      ];

      // Open first data-url image
      act(() => {
        result.current.handleFileOpen(
          '__data_url__:img1',
          null,
          imageList,
          null,
          imageList[0] as unknown as null
        );
      });

      act(() => {
        result.current.handleImageNavigate('next');
      });

      expect(result.current.editingImage?.src).toBe('data:image/png;base64,bbb');
    });
  });

  describe('resize mouse events', () => {
    it('sets isResizing=false on mouseup after starting resize', () => {
      const { result } = renderHook(() => useEditorState());

      const mockEvent = { preventDefault: vi.fn() } as unknown as React.MouseEvent;

      act(() => {
        result.current.handleMouseDown(mockEvent, false);
      });
      expect(result.current.isResizing).toBe(true);

      act(() => {
        document.dispatchEvent(new MouseEvent('mouseup'));
      });

      expect(result.current.isResizing).toBe(false);
    });

    it('removes event listeners on unmount when not resizing', () => {
      const addSpy = vi.spyOn(document, 'addEventListener');
      const removeSpy = vi.spyOn(document, 'removeEventListener');

      const { unmount } = renderHook(() => useEditorState());
      unmount();

      // removeEventListener should be called for cleanup
      expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('mouseup', expect.any(Function));

      addSpy.mockRestore();
      removeSpy.mockRestore();
    });
  });
});
