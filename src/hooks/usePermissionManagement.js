import { useCallback } from 'react';

/**
 * Hook for managing permission lists (allowed/disallowed tools or commands)
 */
export function usePermissionManagement() {
  const createAddHandler = useCallback((items, setItems, setNewItem) => {
    return (item) => {
      if (item && !items.includes(item)) {
        setItems([...items, item]);
        setNewItem('');
      }
    };
  }, []);

  const createRemoveHandler = useCallback((items, setItems) => {
    return (item) => {
      setItems(items.filter(i => i !== item));
    };
  }, []);

  return {
    createAddHandler,
    createRemoveHandler,
  };
}