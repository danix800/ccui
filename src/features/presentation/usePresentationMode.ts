// src/features/presentation/usePresentationMode.ts
import { useCallback, useEffect, useState } from 'react';

import type { FilterLevel, FontSize, PresentationState } from '@/features/presentation/types';

const FONT_SIZES: FontSize[] = ['normal', 'large', 'xlarge'];
const FILTER_LEVELS: FilterLevel[] = ['all', 'smart', 'conversation'];

export function usePresentationMode() {
  const [isActive, setIsActive] = useState(false);
  const [state, setState] = useState<PresentationState>({
    filterLevel: 'smart',
    fontSize: 'normal',
  });
  const [toolbarVisible, setToolbarVisible] = useState(true);

  // Auto-hide toolbar after 3s of inactivity
  useEffect(() => {
    if (!isActive) return;

    let timer: ReturnType<typeof setTimeout>;

    const showToolbar = () => {
      setToolbarVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setToolbarVisible(false), 3000);
    };

    // Show initially, then start hiding
    showToolbar();

    window.addEventListener('mousemove', showToolbar);
    window.addEventListener('keydown', showToolbar);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', showToolbar);
      window.removeEventListener('keydown', showToolbar);
    };
  }, [isActive]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isActive) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'F5') {
        e.preventDefault();
        setIsActive(false);
        return;
      }
      if (e.key === '+' || e.key === '=') {
        setState((s) => {
          const idx = FONT_SIZES.indexOf(s.fontSize);
          const next = FONT_SIZES[Math.min(idx + 1, FONT_SIZES.length - 1)];
          return { ...s, fontSize: next };
        });
        return;
      }
      if (e.key === '-') {
        setState((s) => {
          const idx = FONT_SIZES.indexOf(s.fontSize);
          const next = FONT_SIZES[Math.max(idx - 1, 0)];
          return { ...s, fontSize: next };
        });
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        // Don't capture if user is typing in an input
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        setState((s) => {
          const idx = FILTER_LEVELS.indexOf(s.filterLevel);
          const next = FILTER_LEVELS[(idx + 1) % FILTER_LEVELS.length];
          return { ...s, filterLevel: next };
        });
        return;
      }
    };

    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isActive]);

  // F5 to enter presentation mode (global, when not active)
  useEffect(() => {
    if (isActive) return;

    const handleF5 = (e: KeyboardEvent) => {
      if (e.key === 'F5') {
        e.preventDefault();
        setIsActive(true);
      }
    };

    window.addEventListener('keydown', handleF5);
    return () => window.removeEventListener('keydown', handleF5);
  }, [isActive]);

  // Lock body scroll when active
  useEffect(() => {
    if (isActive) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isActive]);

  const enter = useCallback(() => setIsActive(true), []);
  const exit = useCallback(() => setIsActive(false), []);

  const setFilterLevel = useCallback((level: FilterLevel) => {
    setState((s) => ({ ...s, filterLevel: level }));
  }, []);

  const setFontSize = useCallback((size: FontSize) => {
    setState((s) => ({ ...s, fontSize: size }));
  }, []);

  return {
    isActive,
    enter,
    exit,
    filterLevel: state.filterLevel,
    fontSize: state.fontSize,
    toolbarVisible,
    setFilterLevel,
    setFontSize,
  };
}
