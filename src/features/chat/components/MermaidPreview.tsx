import mermaid from 'mermaid';
import React, { useEffect, useRef, useState, useId, useCallback, useImperativeHandle } from 'react';

interface MermaidPreviewProps {
  code: string;
  onError?: () => void;
}

export interface MermaidPreviewHandle {
  getSvgElement: () => SVGSVGElement | null;
}

function isDarkMode(): boolean {
  return document.documentElement.classList.contains('dark');
}

const MermaidPreview = React.forwardRef<MermaidPreviewHandle, MermaidPreviewProps>(
  ({ code, onError }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [error, setError] = useState<string | null>(null);
    const [dark, setDark] = useState(isDarkMode);
    const instanceId = useId().replace(/:/g, '_');

    useImperativeHandle(ref, () => ({
      getSvgElement: () => containerRef.current?.querySelector('svg') ?? null,
    }));

    useEffect(() => {
      const observer = new MutationObserver(() => {
        setDark(isDarkMode());
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
      return () => observer.disconnect();
    }, []);

    const render = useCallback(async () => {
      if (!containerRef.current) return;
      setError(null);

      mermaid.initialize({
        startOnLoad: false,
        theme: dark ? 'dark' : 'default',
        securityLevel: 'loose',
      });

      try {
        const id = `mermaid_${instanceId}_${Date.now()}`;
        const { svg } = await mermaid.render(id, code);
        if (containerRef.current) {
          containerRef.current.innerHTML = svg;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        onError?.();
      }
    }, [code, dark, instanceId, onError]);

    useEffect(() => {
      render();
    }, [render]);

    if (error) {
      return null;
    }

    return <div ref={containerRef} className="flex justify-center p-4 [&>svg]:max-w-full" />;
  }
);

MermaidPreview.displayName = 'MermaidPreview';

export default MermaidPreview;
