import { useState, useEffect } from 'react';
import { getClaudePermissionSuggestion } from '../utils/messageUtils';

/**
 * Hook to manage permission-related state for messages
 * @param {Object} message - The message object
 * @param {string} provider - The provider (claude, cursor, etc.)
 * @returns {Object} Permission state and handlers
 */
export function useMessagePermissions(message, provider) {
  const permissionSuggestion = getClaudePermissionSuggestion(message, provider);
  const [permissionGrantState, setPermissionGrantState] = useState('idle');

  useEffect(() => {
    setPermissionGrantState('idle');
  }, [permissionSuggestion?.entry, message.toolId]);

  const handlePermissionGrant = (onGrantToolPermission) => {
    return (suggestion) => {
      if (!onGrantToolPermission) return null;
      const result = onGrantToolPermission(suggestion);
      if (result?.success) {
        setPermissionGrantState('granted');
      } else {
        setPermissionGrantState('error');
      }
      return result;
    };
  };

  return {
    permissionSuggestion,
    permissionGrantState,
    handlePermissionGrant
  };
}