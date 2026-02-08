import { useState, useEffect, useRef } from 'react';


interface UseToolAutoExpansionReturn {
  messageRef: any;
  isExpanded: any;
}

/**
 * Hook to handle auto-expansion of tool messages
 * @param {boolean} autoExpandTools - Whether to auto-expand tools
 * @param {boolean} isToolUse - Whether this message is a tool use
 * @returns {Object} Expansion state and ref
 */
export function useToolAutoExpansion(autoExpandTools, isToolUse): UseToolAutoExpansionReturn {
  const messageRef = useRef<any>(null);
  const [isExpanded, setIsExpanded] = useState<any>(false);

  useEffect(() => {
    if (!autoExpandTools || !messageRef.current || !isToolUse) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !isExpanded) {
            setIsExpanded(true);
            // Find all details elements and open them
            const details = messageRef.current.querySelectorAll('details');
            details.forEach(detail => {
              detail.open = true;
            });
          }
        });
      },
      { threshold: 0.1 }
    );

    observer.observe(messageRef.current);

    return () => {
      if (messageRef.current) {
        observer.unobserve(messageRef.current);
      }
    };
  }, [autoExpandTools, isExpanded, isToolUse]);

  return {
    messageRef,
    isExpanded
  };
}