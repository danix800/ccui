import { useState, useEffect, useRef } from 'react';

interface UseToolAutoExpansionReturn {
  messageRef: React.MutableRefObject<HTMLDivElement | null>;
  isExpanded: boolean;
}

/**
 * Hook to handle auto-expansion of tool messages
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @param {boolean} isToolUse - Whether this message is a tool use
 * @returns {Object} Expansion state and ref
 */
export function useToolAutoExpansion(
  autoExpandTools: boolean,
  isToolUse: boolean
): UseToolAutoExpansionReturn {
  const messageRef = useRef<HTMLDivElement | null>(null);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  useEffect(() => {
    if (!autoExpandTools || !isToolUse) return;
    const element = messageRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      (entries: IntersectionObserverEntry[]): void => {
        entries.forEach((entry: IntersectionObserverEntry): void => {
          if (entry.isIntersecting && !isExpanded) {
            setIsExpanded(true);
            // Find all details elements and open them
            const details = element.querySelectorAll('details');
            details.forEach((detail: HTMLDetailsElement) => {
              detail.open = true;
            });
          }
        });
      },
      { threshold: 0.1 }
    );

    observer.observe(element);

    return () => {
      observer.unobserve(element);
    };
  }, [autoExpandTools, isExpanded, isToolUse]);

  return {
    messageRef,
    isExpanded,
  };
}
