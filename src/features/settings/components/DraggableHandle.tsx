import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDragHandle } from '../../../hooks/useDraggable';
import type { User } from '../../../types/domain';

interface DraggableHandleProps {
  isMobile?: boolean;
  isOpen?: boolean;
  onToggle?: () => void;
}

const DraggableHandle: React.FC<DraggableHandleProps> = ({ isOpen, onToggle, isMobile }) => {
  const { t } = useTranslation('settings');
  const { handleRef, isDragging, hasMoved, setHasMoved, getPositionStyle, handleDragStart } =
    useDragHandle(isMobile ?? false);

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    // Don't toggle if user was dragging
    if (hasMoved) {
      e.preventDefault();
      setHasMoved(false);
      return;
    }

    onToggle?.();
  };

  return (
    <button
      ref={handleRef as unknown as React.RefObject<HTMLButtonElement>}
      onClick={handleToggle}
      onMouseDown={(e) => {
        // Start drag on mousedown
        handleDragStart(e);
      }}
      onTouchStart={(e) => {
        // Start drag on touchstart
        handleDragStart(e);
      }}
      className={`fixed ${
        isOpen ? 'right-64' : 'right-0'
      } z-50 ${isDragging ? '' : 'transition-all duration-150 ease-out'} bg-white dark:bg-gray-800 border ${
        isDragging ? 'border-blue-500 dark:border-blue-400' : 'border-gray-200 dark:border-gray-700'
      } rounded-l-md p-2 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-lg ${
        isDragging ? 'cursor-grabbing' : 'cursor-pointer'
      } touch-none`}
      style={{
        ...getPositionStyle(),
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        WebkitUserSelect: 'none',
      }}
      aria-label={
        isDragging
          ? t('quickSettings.dragHandle.dragging')
          : isOpen
            ? t('quickSettings.dragHandle.closePanel')
            : t('quickSettings.dragHandle.openPanel')
      }
      title={
        isDragging
          ? t('quickSettings.dragHandle.draggingStatus')
          : t('quickSettings.dragHandle.toggleAndMove')
      }
    >
      {isDragging ? (
        <GripVertical className="h-5 w-5 text-blue-500 dark:text-blue-400" />
      ) : isOpen ? (
        <ChevronRight className="h-5 w-5 text-gray-600 dark:text-gray-400" />
      ) : (
        <ChevronLeft className="h-5 w-5 text-gray-600 dark:text-gray-400" />
      )}
    </button>
  );
};

export default DraggableHandle;
