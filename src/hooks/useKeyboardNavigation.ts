import { useEffect, useRef } from 'react';

import type { RefObject } from 'react';

/**
 * Custom hook for handling keyboard navigation and selected item scrolling
 *
 * @param selectedIndex - Currently selected command index
 * @param menuRef - Ref to the menu container element
 * @returns - Ref to be attached to the currently selected item
 */
const useKeyboardNavigation = (
  selectedIndex: number,
  menuRef: RefObject<HTMLElement>
): RefObject<HTMLElement> => {
  const selectedItemRef = useRef<HTMLElement>(null);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedItemRef.current && menuRef.current) {
      const menuRect = menuRef.current.getBoundingClientRect();
      const itemRect = selectedItemRef.current.getBoundingClientRect();

      if (itemRect.bottom > menuRect.bottom) {
        selectedItemRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (itemRect.top < menuRect.top) {
        selectedItemRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, [selectedIndex, menuRef]);

  return selectedItemRef;
};

export default useKeyboardNavigation;
