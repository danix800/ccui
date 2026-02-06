import { useEffect, useCallback } from 'react';

/**
 * Custom hook for handling menu positioning and click-outside behavior
 *
 * @param {Object} position - Position object { top, left, bottom } for absolute positioning
 * @param {boolean} isOpen - Whether the menu is open
 * @param {Function} onClose - Callback when menu should close
 * @param {React.RefObject} menuRef - Ref to the menu element
 * @returns {Object} - Menu positioning styles and handlers
 */
const useMenuPositioning = (position, isOpen, onClose, menuRef) => {
  // Calculate responsive positioning
  const getMenuPosition = useCallback(() => {
    const isMobile = window.innerWidth < 640;
    const viewportHeight = window.innerHeight;

    if (isMobile) {
      // On mobile, calculate bottom position dynamically to appear above the input
      // Use the bottom value which is calculated as: window.innerHeight - textarea.top + spacing
      const inputBottom = position.bottom || 90; // Use provided bottom or default

      return {
        position: 'fixed',
        bottom: `${inputBottom}px`, // Position above the input with spacing already included
        left: '16px',
        right: '16px',
        width: 'auto',
        maxWidth: 'calc(100vw - 32px)',
        maxHeight: 'min(50vh, 300px)' // Limit to smaller of 50vh or 300px
      };
    }

    // On desktop, use provided position but ensure it stays on screen
    return {
      position: 'fixed',
      top: `${Math.max(16, Math.min(position.top, viewportHeight - 316))}px`,
      left: `${position.left}px`,
      width: 'min(400px, calc(100vw - 32px))',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: '300px'
    };
  }, [position]);

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target) && isOpen) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [isOpen, onClose, menuRef]);

  return {
    menuPosition: getMenuPosition(),
    getMenuPosition
  };
};

export default useMenuPositioning;