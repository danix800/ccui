/**
 * Storage Manager Utility
 *
 * Provides safe localStorage operations with:
 * - Quota monitoring and proactive cleanup
 * - Age-based cleanup (oldest first)
 * - Size estimation before writes
 * - Configurable storage limits
 */

// Types
export interface StorageUsage {
  used: number;
  total: number;
  percentage: number;
  formatted: {
    used: string;
    total: string;
  };
}

export interface StorageEntry {
  key: string;
  size: number;
  priority: number;
  timestamp: number;
}

export interface SetItemOptions {
  skipTimestamp?: boolean;
}

export interface StorageConfig {
  MAX_USAGE_PERCENT: number;
  ESTIMATED_QUOTA: number;
  PROTECTED_KEYS: string[];
  CLEANUP_PRIORITY: Record<string, number>;
}

// Storage keys configuration
const STORAGE_CONFIG: StorageConfig = {
  // Maximum percentage of localStorage to use (browsers typically allow 5-10MB)
  MAX_USAGE_PERCENT: 0.8,

  // Estimated total localStorage size (5MB for most browsers)
  ESTIMATED_QUOTA: 5 * 1024 * 1024,

  // Keys that should never be auto-cleaned
  PROTECTED_KEYS: ['auth-token', 'theme', 'userLanguage'],

  // Key patterns with their cleanup priority (lower = cleaned first)
  // Note: chat_messages_ removed - messages are now stored in filesystem only
  CLEANUP_PRIORITY: {
    draft_input_: 1, // Drafts first
    command_history_: 2, // Then command history
    'claude-settings': 10, // Settings last
    'cursor-tools-settings': 10,
    'codex-settings': 10,
  },
};

/**
 * Estimate current localStorage usage
 * @returns Storage usage information
 */
function getStorageUsage(): StorageUsage {
  try {
    let used = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) {
        const value = localStorage.getItem(key);
        // Each character in JS string is 2 bytes (UTF-16)
        used += (key.length + (value ? value.length : 0)) * 2;
      }
    }

    return {
      used,
      total: STORAGE_CONFIG.ESTIMATED_QUOTA,
      percentage: Math.round((used / STORAGE_CONFIG.ESTIMATED_QUOTA) * 100),
      formatted: {
        used: formatBytes(used),
        total: formatBytes(STORAGE_CONFIG.ESTIMATED_QUOTA),
      },
    };
  } catch (error) {
    console.error('Error calculating storage usage:', error);
    return {
      used: 0,
      total: STORAGE_CONFIG.ESTIMATED_QUOTA,
      percentage: 0,
      formatted: { used: '0 B', total: formatBytes(STORAGE_CONFIG.ESTIMATED_QUOTA) },
    };
  }
}

/**
 * Format bytes to human-readable string
 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

/**
 * Get cleanup priority for a key
 */
function getCleanupPriority(key: string): number {
  if (STORAGE_CONFIG.PROTECTED_KEYS.includes(key)) {
    return Infinity; // Never clean protected keys
  }

  for (const [pattern, priority] of Object.entries(STORAGE_CONFIG.CLEANUP_PRIORITY)) {
    if (key.startsWith(pattern) || key === pattern) {
      return priority;
    }
  }

  return 5; // Default priority for unknown keys
}

/**
 * Get all storage entries with metadata
 */
function getStorageEntries(): StorageEntry[] {
  const entries: StorageEntry[] = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;

    const value = localStorage.getItem(key);
    const size = (key.length + (value ? value.length : 0)) * 2;
    const priority = getCleanupPriority(key);

    // Try to extract timestamp from stored data
    let timestamp = Date.now(); // Default to now (newest)
    if (value) {
      try {
        const parsed = JSON.parse(value);
        // Check for common timestamp patterns
        if (parsed?._storageTimestamp) {
          timestamp = parsed._storageTimestamp;
        } else if (Array.isArray(parsed) && parsed.length > 0) {
          // For arrays (like chat messages), use oldest item's timestamp
          const firstItem = parsed[0];
          if (firstItem?.timestamp) {
            timestamp = new Date(firstItem.timestamp).getTime();
          }
        }
      } catch {
        // Not JSON, use default timestamp
      }
    }

    entries.push({ key, size, priority, timestamp });
  }

  return entries;
}

/**
 * Perform cleanup to free space
 * @param targetFreeBytes - How many bytes to free
 * @returns Bytes actually freed
 */
function performCleanup(targetFreeBytes: number = 500000): number {
  const entries = getStorageEntries();

  // Sort by priority (low first), then by timestamp (oldest first)
  entries.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.timestamp - b.timestamp;
  });

  let freedBytes = 0;
  const removedKeys: string[] = [];

  for (const entry of entries) {
    if (freedBytes >= targetFreeBytes) break;
    if (entry.priority === Infinity) continue; // Skip protected

    try {
      localStorage.removeItem(entry.key);
      freedBytes += entry.size;
      removedKeys.push(entry.key);
      console.log(`[StorageManager] Removed: ${entry.key} (${formatBytes(entry.size)})`);
    } catch (error) {
      console.error(`[StorageManager] Failed to remove ${entry.key}:`, error);
    }
  }

  if (removedKeys.length > 0) {
    console.log(
      `[StorageManager] Cleanup complete: freed ${formatBytes(freedBytes)} from ${removedKeys.length} items`
    );
  }

  return freedBytes;
}

/**
 * Safe localStorage wrapper with quota management
 */
export const storageManager = {
  /**
   * Get an item from localStorage
   */
  getItem<T = unknown>(key: string): T | null {
    try {
      const value = localStorage.getItem(key);
      if (!value) return null;

      try {
        const parsed: unknown = JSON.parse(value);
        // Remove storage metadata before returning
        if (parsed && typeof parsed === 'object' && '_storageTimestamp' in parsed) {
          const record = parsed as Record<string, unknown>;
          const { _storageTimestamp: _ignored, ...data } = record;
          return record._isWrapped ? ((data as Record<string, unknown>).value as T) : (record as T);
        }
        return parsed as T;
      } catch {
        return value as T; // Return as string if not JSON
      }
    } catch (error) {
      console.error(`[StorageManager] Error getting ${key}:`, error);
      return null;
    }
  },

  /**
   * Get raw string value from localStorage
   */
  getRaw(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      console.error(`[StorageManager] Error getting raw ${key}:`, error);
      return null;
    }
  },

  /**
   * Set an item in localStorage with quota management
   */
  setItem(key: string, value: unknown, options: SetItemOptions = {}): boolean {
    try {
      // Skip storage timestamp for certain keys
      const skipTimestamp = STORAGE_CONFIG.PROTECTED_KEYS.includes(key) || options.skipTimestamp;

      let serialized: string;
      if (typeof value === 'string') {
        serialized = value;
      } else {
        // Add storage timestamp for cleanup tracking
        const recordValue =
          typeof value === 'object' && value !== null
            ? (value as Record<string, unknown>)
            : { value };
        const toStore = skipTimestamp
          ? recordValue
          : { ...recordValue, _storageTimestamp: Date.now() };
        serialized = JSON.stringify(toStore);
      }

      // Check if this write would exceed quota
      const currentUsage = getStorageUsage();
      const newSize = (key.length + serialized.length) * 2;
      const existingSize = (() => {
        const existing = localStorage.getItem(key);
        return existing ? (key.length + existing.length) * 2 : 0;
      })();
      const netNewSize = newSize - existingSize;

      // If adding this would exceed 80% usage, clean up first
      if (
        currentUsage.used + netNewSize >
        STORAGE_CONFIG.ESTIMATED_QUOTA * STORAGE_CONFIG.MAX_USAGE_PERCENT
      ) {
        console.log(
          `[StorageManager] Storage at ${currentUsage.percentage}%, cleaning up before write`
        );
        performCleanup(netNewSize + 500000); // Free requested space plus buffer
      }

      // Try to write
      localStorage.setItem(key, serialized);
      return true;
    } catch (error) {
      const isRecord = (value: unknown): value is Record<string, unknown> =>
        typeof value === 'object' && value !== null;
      const name = isRecord(error) && typeof error.name === 'string' ? error.name : null;

      if (name === 'QuotaExceededError') {
        console.warn(`[StorageManager] Quota exceeded for ${key}, attempting cleanup`);

        // Aggressive cleanup
        performCleanup(1000000); // Free 1MB

        // Final retry
        try {
          const serialized = typeof value === 'string' ? value : JSON.stringify(value);
          localStorage.setItem(key, serialized);
          return true;
        } catch (_finalError) {
          console.error(`[StorageManager] Final save attempt failed for ${key}`);
          return false;
        }
      }

      console.error(`[StorageManager] Error setting ${key}:`, error);
      return false;
    }
  },

  /**
   * Set raw string value (no JSON processing)
   */
  setRaw(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (error) {
      const isRecord = (value: unknown): value is Record<string, unknown> =>
        typeof value === 'object' && value !== null;
      const name = isRecord(error) && typeof error.name === 'string' ? error.name : null;
      if (name === 'QuotaExceededError') {
        performCleanup(500000);
        try {
          localStorage.setItem(key, value);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  },

  /**
   * Remove an item from localStorage
   */
  removeItem(key: string): boolean {
    try {
      localStorage.removeItem(key);
      return true;
    } catch (error) {
      console.error(`[StorageManager] Error removing ${key}:`, error);
      return false;
    }
  },

  /**
   * Get storage usage information
   */
  getUsage: getStorageUsage,

  /**
   * Manually trigger cleanup
   */
  cleanup: performCleanup,

  /**
   * Get configuration
   */
  getConfig(): StorageConfig {
    return { ...STORAGE_CONFIG };
  },
};

// Legacy compatibility - export as safeLocalStorage for gradual migration
export const safeLocalStorage = {
  setItem: (key: string, value: string): boolean => storageManager.setRaw(key, value),
  getItem: (key: string): string | null => storageManager.getRaw(key),
  removeItem: (key: string): boolean => storageManager.removeItem(key),
};

export default storageManager;
