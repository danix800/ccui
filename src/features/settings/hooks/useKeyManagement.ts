import { useState } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('useKeyManagement');

interface KeyData {
  name: string;
  value?: string;
}

interface CreateKeyResponse {
  success: boolean;
  message?: string;
}

interface UseKeyManagementConfig {
  keyType: 'api-keys' | 'credentials';
  credentialType?: string;
  onRefresh?: () => void;
  confirmDelete?: (message: string) => boolean;
}

interface UseKeyManagementReturn {
  createKey: (keyData: KeyData) => Promise<CreateKeyResponse>;
  deleteKey: (keyId: string, confirmMessage: string) => Promise<void>;
  toggleKey: (keyId: string, isActive: boolean) => Promise<void>;
  creating: boolean;
}

/**
 * Custom hook for managing keys/tokens with CRUD operations
 * @param config - Configuration for the hook
 * @param config.keyType - Type of key ('api-keys' or 'credentials')
 * @param config.credentialType - For credentials, the specific type (e.g., 'github_token')
 * @param config.onRefresh - Callback to refresh data after operations
 * @param config.confirmDelete - Function to show delete confirmation
 */
export function useKeyManagement({
  keyType,
  credentialType,
  onRefresh,
  confirmDelete,
}: UseKeyManagementConfig): UseKeyManagementReturn {
  const [creating, setCreating] = useState<boolean>(false);

  const createKey = async (keyData: KeyData): Promise<CreateKeyResponse> => {
    if (creating) {
      throw new Error('Already creating a key');
    }

    setCreating(true);
    try {
      const endpoint =
        keyType === 'api-keys' ? '/api/settings/api-keys' : '/api/settings/credentials';

      const body =
        keyType === 'api-keys'
          ? { keyName: keyData.name }
          : {
              credentialName: keyData.name,
              credentialType: credentialType,
              credentialValue: keyData.value,
            };

      const res = await authenticatedFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      const data: CreateKeyResponse = await res.json();
      if (data.success) {
        onRefresh?.();
        return data;
      }
      throw new Error(data.message || 'Failed to create key');
    } catch (error) {
      log.error('failed to create key', { keyType, err: error });
      throw error;
    } finally {
      setCreating(false);
    }
  };

  const deleteKey = async (keyId: string, confirmMessage: string): Promise<void> => {
    if (confirmDelete && !confirmDelete(confirmMessage)) return;

    try {
      const endpoint =
        keyType === 'api-keys'
          ? `/api/settings/api-keys/${keyId}`
          : `/api/settings/credentials/${keyId}`;

      await authenticatedFetch(endpoint, {
        method: 'DELETE',
      });

      onRefresh?.();
    } catch (error) {
      log.error('failed to delete key', { keyType, err: error });
      throw error;
    }
  };

  const toggleKey = async (keyId: string, isActive: boolean): Promise<void> => {
    try {
      const endpoint =
        keyType === 'api-keys'
          ? `/api/settings/api-keys/${keyId}/toggle`
          : `/api/settings/credentials/${keyId}/toggle`;

      await authenticatedFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !isActive }),
      });

      onRefresh?.();
    } catch (error) {
      log.error('failed to toggle key', { keyType, err: error });
      throw error;
    }
  };

  return {
    createKey,
    deleteKey,
    toggleKey,
    creating,
  };
}
