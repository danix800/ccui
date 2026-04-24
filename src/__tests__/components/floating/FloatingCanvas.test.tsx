import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock i18n
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

// Mock drag/resize hooks
vi.mock('@/hooks/useDraggable', () => ({
  useDraggable: () => ({
    isDragging: false,
    position: { x: 100, y: 100 },
    setPosition: vi.fn(),
    handlePointerDown: vi.fn(),
    adjustPositionForViewport: vi.fn(),
    ensureWithinViewport: vi.fn((pos) => pos),
  }),
  useResizable: () => ({
    isResizing: false,
    size: { width: 900, height: 600 },
    setSize: vi.fn(),
    resizeDirection: '',
    handleResizePointerDown: vi.fn(),
    handleResizeMove: vi.fn(),
  }),
}));

// Mock windowZIndex
vi.mock('@/utils/windowZIndex', () => ({
  bringToFront: () => 100,
}));

// Mock ExcalidrawEditor - heavy external dependency
vi.mock('@/features/chat/components/ExcalidrawEditor', () => ({
  ExcalidrawEditor: ({
    onApiReady,
  }: {
    onApiReady?: (api: unknown) => void;
  }) => {
    // Simulate API ready callback
    if (onApiReady) {
      onApiReady({ getSceneElements: vi.fn(), getFiles: vi.fn() });
    }
    return <div data-testid="excalidraw-editor">ExcalidrawEditor</div>;
  },
}));

// Mock excalidraw utils
vi.mock('@/features/chat/utils/excalidrawUtils', () => ({
  exportCanvasToPng: vi.fn().mockResolvedValue(new Blob(['png'], { type: 'image/png' })),
  exportCanvasToJson: vi.fn().mockReturnValue('{"elements":[]}'),
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  Check: () => <span data-testid="icon-check" />,
  Maximize2: () => <span data-testid="icon-maximize" />,
  Minimize2: () => <span data-testid="icon-minimize" />,
  Pencil: () => <span data-testid="icon-pencil" />,
  X: () => <span data-testid="icon-x" />,
}));

import FloatingCanvas from '@/components/FloatingCanvas';
import type { CanvasOpenOptions } from '@/hooks/useCanvasState';

const defaultProps = {
  visible: true,
  options: null as CanvasOpenOptions | null,
  exportPng: false,
  exportJson: false,
  onExportPngChange: vi.fn(),
  onExportJsonChange: vi.fn(),
  onClose: vi.fn(),
  onAttach: vi.fn(),
};

describe('FloatingCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders nothing when visible=false', () => {
    const { container } = render(<FloatingCanvas {...defaultProps} visible={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the canvas when visible=true', () => {
    render(<FloatingCanvas {...defaultProps} />);
    expect(screen.getByText('Canvas')).toBeInTheDocument();
  });

  it('renders the ExcalidrawEditor when not minimized', () => {
    render(<FloatingCanvas {...defaultProps} />);
    expect(screen.getByTestId('excalidraw-editor')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingCanvas {...defaultProps} onClose={onClose} />);
    const closeBtn = screen.getAllByTitle('Close')[0];
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides editor when minimized', () => {
    render(<FloatingCanvas {...defaultProps} />);
    const minimizeBtn = screen.getAllByTitle('Minimize')[0];
    fireEvent.click(minimizeBtn);
    expect(screen.queryByTestId('excalidraw-editor')).not.toBeInTheDocument();
  });

  it('renders PNG export checkbox', () => {
    render(<FloatingCanvas {...defaultProps} />);
    expect(screen.getByText('PNG')).toBeInTheDocument();
  });

  it('renders JSON export checkbox', () => {
    render(<FloatingCanvas {...defaultProps} />);
    expect(screen.getByText('JSON')).toBeInTheDocument();
  });

  it('calls onExportPngChange when PNG checkbox changes', () => {
    const onExportPngChange = vi.fn();
    render(<FloatingCanvas {...defaultProps} onExportPngChange={onExportPngChange} />);
    const pngCheckbox = screen.getByLabelText('PNG') as HTMLInputElement;
    fireEvent.click(pngCheckbox);
    expect(onExportPngChange).toHaveBeenCalled();
  });

  it('calls onExportJsonChange when JSON checkbox changes', () => {
    const onExportJsonChange = vi.fn();
    render(<FloatingCanvas {...defaultProps} onExportJsonChange={onExportJsonChange} />);
    const jsonCheckbox = screen.getByLabelText('JSON') as HTMLInputElement;
    fireEvent.click(jsonCheckbox);
    expect(onExportJsonChange).toHaveBeenCalled();
  });

  it('shows "Annotate Image" title when options has editingImageFileId', () => {
    const options: CanvasOpenOptions = { editingImageFileId: 'img-1', imageDataUrl: 'data:...' };
    render(<FloatingCanvas {...defaultProps} options={options} />);
    expect(screen.getByText('Annotate Image')).toBeInTheDocument();
  });

  it('renders Attach to Input button in toolbar', () => {
    render(<FloatingCanvas {...defaultProps} />);
    expect(screen.getByText('Attach to Input')).toBeInTheDocument();
  });
});
