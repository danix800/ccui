import { useCallback, useEffect, useRef, useState } from 'react';

import { createLogger } from '@/utils/logger';

import type { HTMLAttributes, RefObject } from 'react';

const log = createLogger('useInputAutoHide');

const COLLAPSE_DELAY_MS = 400;

/**
 * Manages macOS Dock-style auto-hide for the chat input area.
 *
 * When enabled, the input area collapses via `max-height: 0` and reveals
 * on hover over a slim trigger zone at the panel bottom.  Focus inside
 * the input locks it open until blur.
 */
export function useInputAutoHide(
  containerRef: RefObject<HTMLDivElement | null>,
  isAutoHideEnabled: boolean,
  forceVisible = false
): {
  isInputVisible: boolean;
  triggerProps: HTMLAttributes<HTMLDivElement>;
  inputAreaProps: HTMLAttributes<HTMLDivElement>;
} {
  const [isInputVisible, setIsInputVisible] = useState(true);

  // Track whether an element inside the input area has focus
  const isFocusedRef = useRef(false);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- helpers ----

  const cancelCollapse = useCallback(() => {
    if (collapseTimerRef.current) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const scheduleCollapse = useCallback(() => {
    cancelCollapse();
    collapseTimerRef.current = setTimeout(() => {
      if (!isFocusedRef.current) {
        log.debug('Collapsing input area (mouse left + not focused)');
        setIsInputVisible(false);
      }
    }, COLLAPSE_DELAY_MS);
  }, [cancelCollapse]);

  const show = useCallback(() => {
    cancelCollapse();
    setIsInputVisible(true);
  }, [cancelCollapse]);

  // ---- focus tracking on the container ----

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !isAutoHideEnabled) return;

    const onFocusIn = () => {
      isFocusedRef.current = true;
      cancelCollapse();
      log.debug('Input area focus-in — locked visible');
    };

    const onFocusOut = (e: FocusEvent) => {
      // Only treat as blur if focus moves outside the container
      if (!container.contains(e.relatedTarget as Node)) {
        isFocusedRef.current = false;
        log.debug('Input area focus-out — scheduling collapse');
        scheduleCollapse();
      }
    };

    container.addEventListener('focusin', onFocusIn);
    container.addEventListener('focusout', onFocusOut);

    return () => {
      container.removeEventListener('focusin', onFocusIn);
      container.removeEventListener('focusout', onFocusOut);
    };
  }, [containerRef, isAutoHideEnabled, cancelCollapse, scheduleCollapse]);

  // When auto-hide is enabled, start hidden; when disabled, ensure visible
  useEffect(() => {
    if (isAutoHideEnabled && !forceVisible) {
      log.debug('Auto-hide active — starting collapsed');
      setIsInputVisible(false);
    } else {
      setIsInputVisible(true);
    }
  }, [isAutoHideEnabled, forceVisible]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => cancelCollapse();
  }, [cancelCollapse]);

  // ---- props for the trigger zone ----

  const effectiveAutoHide = isAutoHideEnabled && !forceVisible;

  const triggerProps: HTMLAttributes<HTMLDivElement> = effectiveAutoHide
    ? {
        onMouseEnter: () => {
          log.debug('Trigger zone mouseenter — showing input');
          show();
        },
      }
    : {};

  // ---- props for the input area wrapper ----

  const inputAreaProps: HTMLAttributes<HTMLDivElement> = effectiveAutoHide
    ? {
        onMouseLeave: () => {
          if (!isFocusedRef.current) {
            scheduleCollapse();
          }
        },
        onMouseEnter: () => {
          cancelCollapse();
        },
        style: {
          maxHeight: isInputVisible ? 500 : 0,
          overflow: 'hidden',
          padding: isInputVisible ? undefined : 0,
          transition: 'max-height 300ms ease, padding 300ms ease',
        },
      }
    : {};

  return {
    isInputVisible,
    triggerProps,
    inputAreaProps,
  };
}
