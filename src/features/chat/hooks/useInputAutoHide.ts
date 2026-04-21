import { useCallback, useEffect, useRef, useState } from 'react';

import { createLogger } from '@/utils/logger';
import { safeLocalStorage } from '@/utils/storageManager';

import type { HTMLAttributes, RefObject } from 'react';

const log = createLogger('useInputAutoHide');

const STORAGE_KEY = 'ccui-input-autohide';
const COLLAPSE_DELAY_MS = 400;

function readEnabled(): boolean {
  return safeLocalStorage.getItem(STORAGE_KEY) === 'true';
}

/**
 * Manages macOS Dock-style auto-hide for the chat input area.
 *
 * When enabled, the input area collapses via `max-height: 0` and reveals
 * on hover over a slim trigger zone at the panel bottom.  Focus inside
 * the input locks it open until blur.
 */
export function useInputAutoHide(containerRef: RefObject<HTMLDivElement | null>): {
  isAutoHideEnabled: boolean;
  setAutoHideEnabled: (v: boolean) => void;
  isInputVisible: boolean;
  triggerProps: HTMLAttributes<HTMLDivElement>;
  inputAreaProps: HTMLAttributes<HTMLDivElement>;
} {
  const [isAutoHideEnabled, setAutoHideEnabledState] = useState(readEnabled);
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

  // ---- toggle persistence ----

  const setAutoHideEnabled = useCallback((v: boolean) => {
    safeLocalStorage.setItem(STORAGE_KEY, String(v));
    setAutoHideEnabledState(v);
    log.info(`Auto-hide ${v ? 'enabled' : 'disabled'}`);
    if (!v) {
      // When disabling, ensure visible
      setIsInputVisible(true);
    }
  }, []);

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

  // When auto-hide is first enabled, start hidden
  useEffect(() => {
    if (isAutoHideEnabled) {
      log.debug('Auto-hide active — starting collapsed');
      setIsInputVisible(false);
    }
  }, [isAutoHideEnabled]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => cancelCollapse();
  }, [cancelCollapse]);

  // ---- props for the trigger zone ----

  const triggerProps: HTMLAttributes<HTMLDivElement> = isAutoHideEnabled
    ? {
        onMouseEnter: () => {
          log.debug('Trigger zone mouseenter — showing input');
          show();
        },
      }
    : {};

  // ---- props for the input area wrapper ----

  const inputAreaProps: HTMLAttributes<HTMLDivElement> = isAutoHideEnabled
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
    isAutoHideEnabled,
    setAutoHideEnabled,
    isInputVisible,
    triggerProps,
    inputAreaProps,
  };
}
