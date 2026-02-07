import { useState } from 'react';
import { authenticatedFetch } from '../../../utils/api';

/**
 * Custom hook for managing keys/tokens with CRUD operations
 * @param {Object} config - Configuration for the hook
 * @param {string} config.keyType - Type of key ('api-keys' or 'credentials')
 * @param {string} config.credentialType - For credentials, the specific type (e.g., 'github_token')
 * @param {Function} config.onRefresh - Callback to refresh data after operations
 * @param {Function} config.confirmDelete - Function to show delete confirmation
 */
export function useKeyManagement({ keyType, credentialType, onRefresh, confirmDelete }) {
  const [creating, setCreating] = useState(false);

  const createKey = async (keyData) => {
    if (creating) return;

    setCreating(true);
    try {
      const endpoint = keyType === 'api-keys' ? '/api/settings/api-keys' : '/api/settings/credentials';

      const body = keyType === 'api-keys'
        ? { keyName: keyData.name }
        : {
            credentialName: keyData.name,
            credentialType: credentialType,
            credentialValue: keyData.value
          };

      const res = await authenticatedFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(body)
      });

      const data = await res.json();
      if (data.success) {
        onRefresh?.();
        return data;
      }
      throw new Error(data.message || 'Failed to create key');
    } catch (error) {
      console.error(`Error creating ${keyType}:`, error);
      throw error;
    } finally {
      setCreating(false);
    }
  };

  const deleteKey = async (keyId, confirmMessage) => {
    if (confirmDelete && !confirmDelete(confirmMessage)) return;

    try {
      const endpoint = keyType === 'api-keys'
        ? `/api/settings/api-keys/${keyId}`
        : `/api/settings/credentials/${keyId}`;

      await authenticatedFetch(endpoint, {
        method: 'DELETE'
      });

      onRefresh?.();
    } catch (error) {
      console.error(`Error deleting ${keyType}:`, error);
      throw error;
    }
  };

  const toggleKey = async (keyId, isActive) => {
    try {
      const endpoint = keyType === 'api-keys'
        ? `/api/settings/api-keys/${keyId}/toggle`
        : `/api/settings/credentials/${keyId}/toggle`;

      await authenticatedFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !isActive })
      });

      onRefresh?.();
    } catch (error) {
      console.error(`Error toggling ${keyType}:`, error);
      throw error;
    }
  };

  return {
    createKey,
    deleteKey,
    toggleKey,
    creating
  };
}