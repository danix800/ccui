import { Maximize2, RotateCcw, X } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';

import type { MermaidPreviewHandle } from '@/features/chat/components/MermaidPreview';

const MermaidPreview = React.lazy(() => import('@/features/chat/components/MermaidPreview'));

function svgToBlob(svgEl: SVGSVGElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    // Ensure explicit dimensions for the canvas
    const bbox = svgEl.getBoundingClientRect();
    clone.setAttribute('width', String(bbox.width));
    clone.setAttribute('height', String(bbox.height));

    const svgData = new XMLSerializer().serializeToString(clone);
    const dataUrl = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgData)))}`;
    const img = new Image();

    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = 2; // retina
      canvas.width = img.naturalWidth * scale;
      canvas.height = img.naturalHeight * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('toBlob failed'));
      }, 'image/png');
    };
    img.onerror = () => reject(new Error('SVG image load failed'));
    img.src = dataUrl;
  });
}

const FULLSCREEN_PADDING = 64;
const FULLSCREEN_MAX_ZOOM = 5;
const FULLSCREEN_RELATIVE_MIN_ZOOM = 0.1;
const FULLSCREEN_RELATIVE_MAX_ZOOM = 5;

const MIN_HEIGHT = 100;
const MAX_AUTO_HEIGHT = 800;
const ZOOM_STEP = 0.1;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;

const MermaidFullscreenOverlay: React.FC<{ svgHtml: string; onClose: () => void }> = ({
  svgHtml,
  onClose,
}) => {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = React.useState(1);
  const [panX, setPanX] = React.useState(0);
  const [panY, setPanY] = React.useState(0);
  const [ready, setReady] = React.useState(false);
  const initialZoom = React.useRef(1);
  const panning = React.useRef(false);
  const panStartX = React.useRef(0);
  const panStartY = React.useRef(0);
  const panStartPanX = React.useRef(0);
  const panStartPanY = React.useRef(0);

  // ESC key handler (for fallback non-native-fullscreen mode)
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  // Handle native fullscreen exit (browser ESC or other means)
  React.useEffect(() => {
    const handler = () => {
      if (!document.fullscreenElement) onClose();
    };
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, [onClose]);

  // Exit native fullscreen on unmount
  React.useEffect(() => {
    return () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Auto-fit: measure SVG and compute initial zoom to fit viewport
  React.useEffect(() => {
    requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      const content = contentRef.current;
      if (!viewport || !content) return;
      const svg = content.querySelector('svg');
      if (!svg) {
        setReady(true);
        return;
      }
      const vw = viewport.clientWidth;
      const vh = viewport.clientHeight;
      const { width: sw, height: sh } = svg.getBoundingClientRect();
      if (sw > 0 && sh > 0) {
        const fitZoom = Math.min(
          FULLSCREEN_MAX_ZOOM,
          (vw - FULLSCREEN_PADDING) / sw,
          (vh - FULLSCREEN_PADDING) / sh
        );
        initialZoom.current = fitZoom;
      }
      setReady(true);
    });
  }, []);

  // Ctrl/Cmd+wheel zoom (relative to auto-fit)
  React.useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) =>
          Math.min(
            FULLSCREEN_RELATIVE_MAX_ZOOM,
            Math.max(FULLSCREEN_RELATIVE_MIN_ZOOM, z - e.deltaY * 0.005)
          )
        );
      }
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, []);

  const onPanDown = React.useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      panning.current = true;
      panStartX.current = e.clientX;
      panStartY.current = e.clientY;
      panStartPanX.current = panX;
      panStartPanY.current = panY;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    [panX, panY]
  );

  const onPanMove = React.useCallback((e: React.PointerEvent) => {
    if (!panning.current) return;
    setPanX(panStartPanX.current + e.clientX - panStartX.current);
    setPanY(panStartPanY.current + e.clientY - panStartY.current);
  }, []);

  const onPanUp = React.useCallback(() => {
    panning.current = false;
  }, []);

  const zoomIn = React.useCallback(
    () => setZoom((z) => Math.min(FULLSCREEN_RELATIVE_MAX_ZOOM, z + ZOOM_STEP)),
    []
  );
  const zoomOut = React.useCallback(
    () => setZoom((z) => Math.max(FULLSCREEN_RELATIVE_MIN_ZOOM, z - ZOOM_STEP)),
    []
  );
  const resetView = React.useCallback(() => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
  }, []);

  const actualScale = initialZoom.current * zoom;
  const zoomPercent = Math.round(zoom * 100);

  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-[9999] bg-gray-950 flex flex-col select-none">
      {/* Top-right buttons */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            resetView();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="p-2 rounded-full bg-gray-800/80 text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
          title="Reset layout"
        >
          <RotateCcw size={16} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="p-2 rounded-full bg-gray-800/80 text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
          title="Exit fullscreen (ESC)"
        >
          <X size={18} />
        </button>
      </div>

      {/* Diagram viewport */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-hidden flex items-center justify-center"
        style={{ cursor: panning.current ? 'grabbing' : 'grab' }}
        onPointerDown={onPanDown}
        onPointerMove={onPanMove}
        onPointerUp={onPanUp}
      >
        <div
          ref={contentRef}
          style={{
            transform: `translate(${panX}px, ${panY}px) scale(${actualScale})`,
            transformOrigin: 'center center',
            opacity: ready ? 1 : 0,
            transition: 'opacity 0.15s ease-in',
          }}
          className="inline-block [&>svg]:max-w-none"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      </div>

      {/* Zoom controls */}
      <div className="flex items-center justify-center gap-1 py-3 bg-gray-900/60 text-xs text-gray-400">
        <button
          type="button"
          onClick={zoomOut}
          onPointerDown={(e) => e.stopPropagation()}
          className="px-2 py-1 rounded hover:bg-gray-800 hover:text-gray-200 transition-colors"
          title="Zoom out"
        >
          −
        </button>
        <button
          type="button"
          onClick={resetView}
          onPointerDown={(e) => e.stopPropagation()}
          className="px-2 py-1 rounded hover:bg-gray-800 hover:text-gray-200 transition-colors tabular-nums min-w-[3rem] text-center"
          title="Reset view"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          onClick={zoomIn}
          onPointerDown={(e) => e.stopPropagation()}
          className="px-2 py-1 rounded hover:bg-gray-800 hover:text-gray-200 transition-colors"
          title="Zoom in"
        >
          +
        </button>
      </div>
    </div>,
    document.body
  );
};

const ResizablePreview: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [height, setHeight] = React.useState<number | null>(null);
  const [zoom, setZoom] = React.useState(1);
  const [baseZoom, setBaseZoom] = React.useState(1);
  const [panX, setPanX] = React.useState(0);
  const [panY, setPanY] = React.useState(0);

  // Resize handle refs
  const resizing = React.useRef(false);
  const resizeStartY = React.useRef(0);
  const resizeStartH = React.useRef(0);
  const userResized = React.useRef(false);

  // Pan refs
  const panning = React.useRef(false);
  const panStartX = React.useRef(0);
  const panStartY = React.useRef(0);
  const panStartPanX = React.useRef(0);
  const panStartPanY = React.useRef(0);

  // Content ref for auto-height measurement
  const contentRef = React.useRef<HTMLDivElement>(null);

  // Auto-fit height to content size
  React.useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      if (userResized.current) return;
      const h = el.scrollHeight;
      if (h > 0) {
        const containerH = Math.min(MAX_AUTO_HEIGHT, Math.max(MIN_HEIGHT, h));
        setHeight(containerH);
        // Auto-fit: if content overflows container, scale down to fit
        setBaseZoom(h > containerH ? containerH / h : 1);
      }
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Resize handlers
  const onResizeDown = React.useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      resizing.current = true;
      resizeStartY.current = e.clientY;
      resizeStartH.current = height ?? MIN_HEIGHT;
      userResized.current = true;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [height]
  );

  const onResizeMove = React.useCallback((e: React.PointerEvent) => {
    if (!resizing.current) return;
    const delta = e.clientY - resizeStartY.current;
    setHeight(Math.max(MIN_HEIGHT, resizeStartH.current + delta));
  }, []);

  const onResizeUp = React.useCallback(() => {
    resizing.current = false;
  }, []);

  // Pan handlers (left-click drag on the preview area)
  const onPanDown = React.useCallback(
    (e: React.PointerEvent) => {
      // Only left button
      if (e.button !== 0) return;
      e.preventDefault();
      panning.current = true;
      panStartX.current = e.clientX;
      panStartY.current = e.clientY;
      panStartPanX.current = panX;
      panStartPanY.current = panY;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    [panX, panY]
  );

  const onPanMove = React.useCallback((e: React.PointerEvent) => {
    if (!panning.current) return;
    setPanX(panStartPanX.current + e.clientX - panStartX.current);
    setPanY(panStartPanY.current + e.clientY - panStartY.current);
  }, []);

  const onPanUp = React.useCallback(() => {
    panning.current = false;
  }, []);

  // Zoom via Ctrl/Cmd + wheel (use native listener to allow preventDefault on passive event)
  const viewportRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z - e.deltaY * 0.005)));
      }
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, []);

  const zoomIn = React.useCallback(() => setZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP)), []);
  const zoomOut = React.useCallback(() => setZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP)), []);
  const zoomReset = React.useCallback(() => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
  }, []);
  const layoutReset = React.useCallback(() => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
    userResized.current = false;
    // Re-measure content height and recalculate base zoom
    const el = contentRef.current;
    if (el) {
      const h = el.scrollHeight;
      if (h > 0) {
        const containerH = Math.min(MAX_AUTO_HEIGHT, Math.max(MIN_HEIGHT, h));
        setHeight(containerH);
        setBaseZoom(h > containerH ? containerH / h : 1);
      }
    }
  }, []);

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="relative group/preview">
      <div
        ref={viewportRef}
        className="overflow-hidden flex items-start justify-center"
        style={{ height: height ?? 'auto', cursor: panning.current ? 'grabbing' : 'grab' }}
        onPointerDown={onPanDown}
        onPointerMove={onPanMove}
        onPointerUp={onPanUp}
      >
        <div
          ref={contentRef}
          style={{
            transform: `translate(${panX}px, ${panY}px) scale(${baseZoom * zoom})`,
            transformOrigin: 'top center',
          }}
          className="inline-block min-w-full"
        >
          {children}
        </div>
      </div>
      {/* Reset layout button — visible on hover */}
      <button
        type="button"
        onClick={layoutReset}
        className="absolute top-2 right-2 p-1.5 rounded-md bg-gray-800/60 text-gray-300 opacity-0 group-hover/preview:opacity-100 hover:bg-gray-800/80 hover:text-white transition-all"
        title="Reset layout"
      >
        <RotateCcw size={14} />
      </button>
      {/* Bottom bar: zoom controls + resize handle */}
      <div className="flex items-center justify-between px-2">
        <div className="flex items-center gap-1 text-xs text-gray-400">
          <button
            type="button"
            onClick={zoomOut}
            className="px-1 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={zoomReset}
            className="px-1 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-600 dark:hover:text-gray-300 transition-colors tabular-nums min-w-[3rem] text-center"
            title="Reset zoom"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            onClick={zoomIn}
            className="px-1 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            title="Zoom in"
          >
            +
          </button>
        </div>
        {/* Resize handle */}
        <div
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          className="h-4 w-16 cursor-row-resize flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
        >
          <div className="w-8 h-0.5 rounded-full bg-gray-300 dark:bg-gray-600" />
        </div>
        <div className="min-w-[3rem]" />
      </div>
    </div>
  );
};

interface CodeBlockProps {
  children: React.ReactNode;
  className?: string;
  inline?: boolean;
  node?: unknown;
}

/**
 * CodeBlock - Component for rendering inline code and code blocks with syntax highlighting
 *
 * @param {object} node - The node object from react-markdown
 * @param {boolean} inline - Whether this is inline code
 * @param {string} className - CSS classes including language information
 * @param {ReactNode} children - The code content
 * @param {object} props - Additional props
 */
const CodeBlock: React.FC<CodeBlockProps> = ({
  node,
  inline,
  className,
  children,
  ...props
}: CodeBlockProps) => {
  const { t } = useTranslation('chat');
  const [copied, setCopied] = React.useState(false);
  const [copiedImage, setCopiedImage] = React.useState<'svg' | 'png' | null>(null);
  const [showSource, setShowSource] = React.useState(false);
  const [mermaidError, setMermaidError] = React.useState(false);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const fullscreenSvgHtml = React.useRef('');
  const mermaidRef = React.useRef<MermaidPreviewHandle>(null);
  const raw = Array.isArray(children) ? children.join('') : String(children ?? '');
  const looksMultiline = /[\r\n]/.test(raw);
  const isInlineCodeNode = (value: unknown): value is { type: string } =>
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof (value as { type?: unknown }).type === 'string';
  const inlineDetected = inline || (isInlineCodeNode(node) && node.type === 'inlineCode');
  const shouldInline = inlineDetected || !looksMultiline; // fallback to inline if single-line

  // Inline code rendering
  if (shouldInline) {
    return (
      <code
        className={`font-mono text-[0.9em] px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-900 border border-gray-200 dark:bg-gray-800/60 dark:text-gray-100 dark:border-gray-700 whitespace-pre-wrap break-words ${
          className || ''
        }`}
        {...props}
      >
        {children}
      </code>
    );
  }

  // Extract language from className (format: language-xxx)
  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : 'text';
  const textToCopy = raw;

  const handleCopy = async (): Promise<void> => {
    const doSet = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };
    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(textToCopy)
          .then(doSet)
          .catch(() => {
            // Fallback
            const ta = document.createElement('textarea');
            ta.value = textToCopy;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try {
              document.execCommand('copy');
            } catch {
              // intentionally empty - clipboard fallback silently fails if unavailable
            }
            document.body.removeChild(ta);
            doSet();
          });
      } else {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          // intentionally empty - clipboard fallback silently fails if unavailable
        }
        document.body.removeChild(ta);
        doSet();
      }
    } catch {
      // intentionally empty - outer try-catch for entire copy operation
    }
  };

  const handleCopySvg = async (): Promise<void> => {
    const svg = mermaidRef.current?.getSvgElement();
    if (!svg) return;
    try {
      const svgData = new XMLSerializer().serializeToString(svg);
      await navigator.clipboard.writeText(svgData);
      setCopiedImage('svg');
      setTimeout(() => setCopiedImage(null), 1500);
    } catch {
      // intentionally empty
    }
  };

  const handleCopyPng = async (): Promise<void> => {
    const svg = mermaidRef.current?.getSvgElement();
    if (!svg) return;
    try {
      const blob = await svgToBlob(svg);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedImage('png');
      setTimeout(() => setCopiedImage(null), 1500);
    } catch {
      // intentionally empty
    }
  };

  // Mermaid diagram rendering
  if (language === 'mermaid') {
    const showPreview = !showSource && !mermaidError;

    return (
      <div className="relative group my-2 overflow-hidden">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-3 py-1.5 bg-gray-50 dark:bg-gray-800/50 rounded-t-lg">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-400 font-medium uppercase">mermaid</span>
            {mermaidError && <span className="text-xs text-red-500">Render error</span>}
          </div>
          <div className="flex items-center gap-1">
            {/* Preview / Source toggle */}
            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              className="text-xs px-2 py-1 rounded-md text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
            >
              <span className="flex items-center gap-1">
                <svg
                  className="w-3.5 h-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="16 3 21 3 21 8" />
                  <line x1="4" y1="20" x2="21" y2="3" />
                  <polyline points="21 16 21 21 16 21" />
                  <line x1="15" y1="15" x2="21" y2="21" />
                  <line x1="4" y1="4" x2="9" y2="9" />
                </svg>
                {showSource ? '预览' : '源码'}
              </span>
            </button>
            {/* Copy SVG */}
            <button
              type="button"
              onClick={handleCopySvg}
              className="text-xs px-2 py-1 rounded-md text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              title={copiedImage === 'svg' ? t('codeBlock.copied') : 'Copy SVG'}
            >
              <span className="flex items-center gap-1">
                {copiedImage === 'svg' ? (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-3.5 h-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"></path>
                  </svg>
                )}
                {copiedImage === 'svg' ? t('codeBlock.copied') : 'SVG'}
              </span>
            </button>
            {/* Copy PNG */}
            <button
              type="button"
              onClick={handleCopyPng}
              className="text-xs px-2 py-1 rounded-md text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              title={copiedImage === 'png' ? t('codeBlock.copied') : 'Copy PNG'}
            >
              <span className="flex items-center gap-1">
                {copiedImage === 'png' ? (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-3.5 h-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"></path>
                  </svg>
                )}
                {copiedImage === 'png' ? t('codeBlock.copied') : 'PNG'}
              </span>
            </button>
            {/* Copy source code */}
            <button
              type="button"
              onClick={handleCopy}
              className="text-xs px-2 py-1 rounded-md text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              title={copied ? t('codeBlock.copied') : t('codeBlock.copyCode')}
              aria-label={copied ? t('codeBlock.copied') : t('codeBlock.copyCode')}
            >
              {copied ? (
                <span className="flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                  {t('codeBlock.copied')}
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <svg
                    className="w-3.5 h-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"></path>
                  </svg>
                  代码
                </span>
              )}
            </button>
            {/* Fullscreen button */}
            <button
              type="button"
              onClick={() => {
                const svg = mermaidRef.current?.getSvgElement();
                if (!svg) return;
                fullscreenSvgHtml.current = svg.outerHTML;
                // Request native fullscreen in user gesture context
                document.documentElement.requestFullscreen?.().catch(() => {});
                setIsFullscreen(true);
              }}
              className="text-xs px-2 py-1 rounded-md text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              title="Fullscreen"
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>

        {/* Preview or Source */}
        {showPreview ? (
          <ResizablePreview>
            <React.Suspense
              fallback={<div className="animate-pulse h-32 bg-gray-800/50 rounded" />}
            >
              <MermaidPreview ref={mermaidRef} code={raw} onError={() => setMermaidError(true)} />
            </React.Suspense>
          </ResizablePreview>
        ) : (
          <SyntaxHighlighter
            language="mermaid"
            style={oneDark}
            customStyle={{
              margin: 0,
              borderRadius: 0,
              fontSize: '0.875rem',
              padding: '1rem',
            }}
            codeTagProps={{
              style: {
                fontFamily:
                  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
              },
            }}
          >
            {raw}
          </SyntaxHighlighter>
        )}

        {/* Fullscreen overlay */}
        {isFullscreen && (
          <MermaidFullscreenOverlay
            svgHtml={fullscreenSvgHtml.current}
            onClose={() => setIsFullscreen(false)}
          />
        )}
      </div>
    );
  }

  // Count meaningful lines to decide whether to show line numbers
  const lineCount = raw.split('\n').filter((l) => l.trim().length > 0).length;
  const showLineNumbers = lineCount > 2;

  // Code block with syntax highlighting
  return (
    <div className="relative group my-2" style={{ contain: 'inline-size' }}>
      {/* Language label */}
      {language && language !== 'text' && (
        <div className="absolute top-2 left-3 z-10 text-xs text-gray-400 font-medium uppercase">
          {language}
        </div>
      )}

      {/* Copy button */}
      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-2 right-2 z-10 opacity-50 group-hover:opacity-100 focus:opacity-100 active:opacity-100 transition-opacity text-xs px-2 py-1 rounded-md bg-gray-700/80 hover:bg-gray-700 text-white border border-gray-600"
        title={copied ? t('codeBlock.copied') : t('codeBlock.copyCode')}
        aria-label={copied ? t('codeBlock.copied') : t('codeBlock.copyCode')}
      >
        {copied ? (
          <span className="flex items-center gap-1">
            <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
            {t('codeBlock.copied')}
          </span>
        ) : (
          <span className="flex items-center gap-1">
            <svg
              className="w-3.5 h-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"></path>
            </svg>
            {t('codeBlock.copyCode')}
          </span>
        )}
      </button>

      {/* Syntax highlighted code */}
      <SyntaxHighlighter
        language={language}
        style={oneDark}
        showLineNumbers={showLineNumbers}
        lineNumberStyle={{
          color: '#636d83',
          borderRight: '1px solid #3e4451',
          paddingRight: '0.8em',
          marginRight: '0.8em',
          minWidth: '2em',
          textAlign: 'right',
          userSelect: 'none',
        }}
        customStyle={{
          margin: 0,
          borderRadius: '0.5rem',
          fontSize: '0.875rem',
          padding: language && language !== 'text' ? '2rem 1rem 1rem 1rem' : '1rem',
        }}
        codeTagProps={{
          style: {
            fontFamily:
              'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          },
        }}
      >
        {raw}
      </SyntaxHighlighter>
    </div>
  );
};

export default CodeBlock;
