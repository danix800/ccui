/**
 * Storage Manager Utility
 *
 * Provides safe localStorage operations with:
 * - Quota monitoring and proactive cleanup
 * - Age-based cleanup (oldest first)
 * - Size estimation before writes
 * - Configurable storage limits
 */

// Storage keys configuration
const STORAGE_CONFIG = {
  // Maximum percentage of localStorage to use (browsers typically allow 5-10MB)
  MAX_USAGE_PERCENT: 0.8,

  // Estimated total localStorage size (5MB for most browsers)
  ESTIMATED_QUOTA: 5 * 1024 * 1024,

  // Keys that should never be auto-cleaned
  PROTECTED_KEYS: ['auth-token', 'theme', 'userLanguage'],

  // Key patterns with their cleanup priority (lower = cleaned first)
  CLEANUP_PRIORITY: {
    'chat_messages_': 1,      // Clean chat messages first
    'draft_input_': 2,        // Then drafts
    'command_history_': 3,    // Then command history
    'claude-settings': 10,    // Settings last
    'cursor-tools-settings': 10,
    'codex-settings': 10,
  },

  // Maximum messages to store per project
  MAX_MESSAGES_PER_PROJECT: 30,

  // Maximum characters per message content
  MAX_MESSAGE_CONTENT_LENGTH: 5000,
};

/**
 * Estimate current localStorage usage
 * @returns {Object} { used: bytes, total: estimated bytes, percentage: 0-100 }
 */
function getStorageUsage() {
  try {
    let used = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const value = localStorage.getItem(key);
      // Each character in JS string is 2 bytes (UTF-16)
      used += (key.length + (value ? value.length : 0)) * 2;
    }

    return {
      used,
      total: STORAGE_CONFIG.ESTIMATED_QUOTA,
      percentage: Math.round((used / STORAGE_CONFIG.ESTIMATED_QUOTA) * 100),
      formatted: {
        used: formatBytes(used),
        total: formatBytes(STORAGE_CONFIG.ESTIMATED_QUOTA),
      }
    };
  } catch (error) {
    console.error('Error calculating storage usage:', error);
    return { used: 0, total: STORAGE_CONFIG.ESTIMATED_QUOTA, percentage: 0 };
  }
}

/**
 * Format bytes to human-readable string
 */
function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

/**
 * Get cleanup priority for a key
 */
function getCleanupPriority(key) {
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
 * @returns {Array<{key: string, size: number, priority: number, timestamp: number}>}
 */
function getStorageEntries() {
  const entries = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    const value = localStorage.getItem(key);
    const size = (key.length + (value ? value.length : 0)) * 2;
    const priority = getCleanupPriority(key);

    // Try to extract timestamp from stored data
    let timestamp = Date.now(); // Default to now (newest)
    if (value) {
      try {
        const parsed = JSON.parse(value);
        // Check for common timestamp patterns
        if (parsed._storageTimestamp) {
          timestamp = parsed._storageTimestamp;
        } else if (Array.isArray(parsed) && parsed.length > 0) {
          // For arrays (like chat messages), use oldest item's timestamp
          const firstItem = parsed[0];
          if (firstItem && firstItem.timestamp) {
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
 * @param {number} targetFreeBytes - How many bytes to free
 * @returns {number} - Bytes actually freed
 */
function performCleanup(targetFreeBytes = 500000) {
  const entries = getStorageEntries();

  // Sort by priority (low first), then by timestamp (oldest first)
  entries.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.timestamp - b.timestamp;
  });

  let freedBytes = 0;
  const removedKeys = [];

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
    console.log(`[StorageManager] Cleanup complete: freed ${formatBytes(freedBytes)} from ${removedKeys.length} items`);
  }

  return freedBytes;
}

/**
 * Truncate messages to fit storage limits
 * @param {Array} messages - Array of message objects
 * @returns {Array} - Truncated messages
 */
function truncateMessages(messages) {
  if (!Array.isArray(messages)) return messages;

  // Limit number of messages
  let truncated = messages.slice(-STORAGE_CONFIG.MAX_MESSAGES_PER_PROJECT);

  // Truncate individual message content if too large
  truncated = truncated.map(msg => {
    if (!msg) return msg;

    const newMsg = { ...msg };

    // Truncate content field
    if (typeof newMsg.content === 'string' && newMsg.content.length > STORAGE_CONFIG.MAX_MESSAGE_CONTENT_LENGTH) {
      newMsg.content = newMsg.content.substring(0, STORAGE_CONFIG.MAX_MESSAGE_CONTENT_LENGTH) + '\n\n[Content truncated for storage]';
      newMsg._truncated = true;
    }

    // Truncate message.content if present
    if (newMsg.message && typeof newMsg.message.content === 'string' && newMsg.message.content.length > STORAGE_CONFIG.MAX_MESSAGE_CONTENT_LENGTH) {
      newMsg.message = {
        ...newMsg.message,
        content: newMsg.message.content.substring(0, STORAGE_CONFIG.MAX_MESSAGE_CONTENT_LENGTH) + '\n\n[Content truncated for storage]'
      };
      newMsg._truncated = true;
    }

    return newMsg;
  });

  return truncated;
}

/**
 * Safe localStorage wrapper with quota management
 */
export const storageManager = {
  /**
   * Get an item from localStorage
   */
  getItem(key) {
    try {
      const value = localStorage.getItem(key);
      if (!value) return null;

      try {
        const parsed = JSON.parse(value);
        // Remove storage metadata before returning
        if (parsed && typeof parsed === 'object' && parsed._storageTimestamp) {
          const { _storageTimestamp, ...data } = parsed;
          return parsed._isWrapped ? data.value : parsed;
        }
        return parsed;
      } catch {
        return value; // Return as string if not JSON
      }
    } catch (error) {
      console.error(`[StorageManager] Error getting ${key}:`, error);
      return null;
    }
  },

  /**
   * Get raw string value from localStorage
   */
  getRaw(key) {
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
  setItem(key, value, options = {}) {
    try {
      // Skip storage timestamp for certain keys
      const skipTimestamp = STORAGE_CONFIG.PROTECTED_KEYS.includes(key) || options.skipTimestamp;

      let serialized;
      if (typeof value === 'string') {
        serialized = value;
      } else {
        // Add storage timestamp for cleanup tracking
        const toStore = skipTimestamp ? value : {
          ...value,
          _storageTimestamp: Date.now()
        };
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
      if (currentUsage.used + netNewSize > STORAGE_CONFIG.ESTIMATED_QUOTA * STORAGE_CONFIG.MAX_USAGE_PERCENT) {
        console.log(`[StorageManager] Storage at ${currentUsage.percentage}%, cleaning up before write`);
        performCleanup(netNewSize + 500000); // Free requested space plus buffer
      }

      // Try to write
      localStorage.setItem(key, serialized);
      return true;

    } catch (error) {
      if (error.name === 'QuotaExceededError') {
        console.warn(`[StorageManager] Quota exceeded for ${key}, attempting cleanup`);

        // Aggressive cleanup
        performCleanup(1000000); // Free 1MB

        // Retry with smaller data if it's messages
        if (key.startsWith('chat_messages_') && typeof value !== 'string') {
          try {
            const minimal = truncateMessages(value);
            const minimalSerialized = JSON.stringify({
              ...minimal,
              _storageTimestamp: Date.now()
            });
            localStorage.setItem(key, minimalSerialized);
            console.log(`[StorageManager] Saved truncated data for ${key}`);
            return true;
          } catch (retryError) {
            console.error(`[StorageManager] Failed to save even truncated data for ${key}`);
            return false;
          }
        }

        // Final retry
        try {
          const serialized = typeof value === 'string' ? value : JSON.stringify(value);
          localStorage.setItem(key, serialized);
          return true;
        } catch (finalError) {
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
  setRaw(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (error) {
      if (error.name === 'QuotaExceededError') {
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
  removeItem(key) {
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
   * Truncate messages for storage
   */
  truncateMessages,

  /**
   * Get configuration
   */
  getConfig() {
    return { ...STORAGE_CONFIG };
  }
};

// Legacy compatibility - export as safeLocalStorage for gradual migration
export const safeLocalStorage = {
  setItem: (key, value) => storageManager.setRaw(key, value),
  getItem: (key) => storageManager.getRaw(key),
  removeItem: (key) => storageManager.removeItem(key),
};

export default storageManager;
