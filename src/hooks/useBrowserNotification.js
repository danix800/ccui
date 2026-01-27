import { useEffect, useRef, useState } from 'react';

// Session status constants (matching backend)
const SESSION_STATUS = {
  RUNNING: 'running',
  WAITING_INPUT: 'waiting_input',
  COMPLETED: 'completed',
  FAILED: 'failed',
  IDLE: 'idle'
};

// Notification configuration
const NOTIFICATION_CONFIG = {
  // Which status changes should trigger notifications
  triggers: {
    [SESSION_STATUS.WAITING_INPUT]: {
      title: '需要您的输入',
      body: '会话正在等待您的回复',
      icon: '🟠',
      requiresBackground: false, // Always notify for waiting_input
    },
    [SESSION_STATUS.COMPLETED]: {
      title: '会话已完成',
      body: '任务执行完成',
      icon: '🟢',
      requiresBackground: false, // Changed to always notify for completed
    },
    [SESSION_STATUS.FAILED]: {
      title: '会话失败',
      body: '任务执行失败，需要您的关注',
      icon: '🔴',
      requiresBackground: false, // Always notify for failures
    },
  },
  // Cooldown period to prevent spam (ms)
  cooldownMs: 5000,
};

/**
 * Custom hook to manage browser notifications based on session state changes.
 * Works alongside the document title updates to provide comprehensive notification.
 *
 * @param {Object} options - Options object
 * @param {Object|null} options.selectedSession - Currently selected session
 * @param {Object} options.sessionStatuses - Map of sessionId to status objects
 * @param {boolean} options.enabled - Whether notifications are enabled (user preference)
 */
function useBrowserNotification({ selectedSession, sessionStatuses, enabled = true }) {
  const [permission, setPermission] = useState(Notification?.permission || 'default');
  const previousStatusesRef = useRef({});
  const lastNotificationTimeRef = useRef({});
  const isBackgroundRef = useRef(false);

  // Track document visibility
  useEffect(() => {
    const handleVisibilityChange = () => {
      isBackgroundRef.current = document.hidden;
      console.log('[Notification] Visibility changed:', { isBackground: document.hidden });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    handleVisibilityChange(); // Set initial state

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Request notification permission if needed
  useEffect(() => {
    const requestPermission = async () => {
      if (!enabled || !('Notification' in window)) {
        return;
      }

      if (Notification.permission === 'default') {
        try {
          const result = await Notification.requestPermission();
          setPermission(result);
        } catch (error) {
          console.error('Failed to request notification permission:', error);
        }
      } else {
        setPermission(Notification.permission);
      }
    };

    requestPermission();
  }, [enabled]);

  // Monitor status changes and send notifications
  useEffect(() => {
    console.log('[Notification] Hook triggered', {
      enabled,
      permission,
      sessionStatusesCount: Object.keys(sessionStatuses || {}).length,
      previousStatusesCount: Object.keys(previousStatusesRef.current || {}).length
    });

    if (!enabled || permission !== 'granted' || !sessionStatuses) {
      console.log('[Notification] Early return:', { enabled, permission, hasStatuses: !!sessionStatuses });
      return;
    }

    // Check for status changes
    Object.entries(sessionStatuses).forEach(([sessionId, sessionInfo]) => {
      const currentStatus = sessionInfo?.status;
      const previousStatus = previousStatusesRef.current[sessionId]?.status;

      console.log('[Notification] Checking session:', {
        sessionId: sessionId.slice(0, 8),
        currentStatus,
        previousStatus,
        isIdle: currentStatus === SESSION_STATUS.IDLE
      });

      // Skip if no change
      if (!currentStatus || currentStatus === previousStatus) {
        return;
      }

      // Log all status transitions for debugging
      console.log('[Notification] Status changed:', {
        sessionId: sessionId.slice(0, 8),
        from: previousStatus || 'initial',
        to: currentStatus
      });

      // Skip if transitioning TO idle (but allow transitions FROM idle to other states)
      if (currentStatus === SESSION_STATUS.IDLE) {
        console.log('[Notification] Skipping - transitioning to IDLE');
        return;
      }

      // Check if this status change should trigger a notification
      const notificationConfig = NOTIFICATION_CONFIG.triggers[currentStatus];
      if (!notificationConfig) {
        console.log('[Notification] No config for status:', currentStatus);
        return;
      }

      // Check if we should notify based on background state
      if (notificationConfig.requiresBackground && !isBackgroundRef.current) {
        console.log('[Notification] Skipping - requires background but page is active');
        return;
      }

      // Check cooldown to prevent spam
      const lastNotificationTime = lastNotificationTimeRef.current[sessionId] || 0;
      const now = Date.now();
      if (now - lastNotificationTime < NOTIFICATION_CONFIG.cooldownMs) {
        console.log('[Notification] Skipping - cooldown period', {
          timeSinceLastNotification: now - lastNotificationTime,
          cooldownMs: NOTIFICATION_CONFIG.cooldownMs
        });
        return;
      }

      // Get session name and last user input for the notification
      const isCurrentSession = selectedSession?.id === sessionId ||
                              selectedSession?.sessionId === sessionId;
      const sessionName = isCurrentSession && selectedSession
        ? (selectedSession.__provider === 'cursor'
          ? (selectedSession.name || 'Untitled Session')
          : (selectedSession.summary || 'New Session'))
        : `Session ${sessionId.slice(0, 8)}`;

      // Get last user input if available
      const lastUserInput = sessionInfo?.lastUserInput;
      const truncatedInput = lastUserInput
        ? (lastUserInput.length > 100
          ? lastUserInput.substring(0, 100) + '...'
          : lastUserInput)
        : null;

      // Create notification body with user input context
      let notificationBody = notificationConfig.body;
      if (truncatedInput) {
        notificationBody = `任务: "${truncatedInput}"\n状态: ${notificationConfig.body}`;
      } else {
        notificationBody = `${sessionName}: ${notificationConfig.body}`;
      }

      // Create and show notification
      try {
        console.log('[Notification] Creating notification for session:', {
          sessionId: sessionId.slice(0, 8),
          status: currentStatus,
          sessionName,
          lastUserInput: truncatedInput,
          isBackground: isBackgroundRef.current
        });

        const notification = new Notification(
          `${notificationConfig.icon} ${notificationConfig.title}`,
          {
            body: notificationBody,
            icon: '/icon-192x192.png', // Use app icon if available
            badge: '/icon-192x192.png',
            tag: `session-${sessionId}`, // Prevents duplicate notifications
            requireInteraction: currentStatus === SESSION_STATUS.WAITING_INPUT ||
                               currentStatus === SESSION_STATUS.FAILED,
            silent: false,
          }
        );

        console.log('[Notification] Notification created successfully');

        // Handle notification click - focus the window and navigate to session
        notification.onclick = () => {
          window.focus();
          notification.close();

          // Optionally navigate to the session
          if (window.location.pathname !== `/session/${sessionId}`) {
            // You might want to trigger navigation here
            // This would require passing navigate function or using a context
          }
        };

        // Auto-close after 10 seconds for non-critical notifications
        if (currentStatus !== SESSION_STATUS.WAITING_INPUT &&
            currentStatus !== SESSION_STATUS.FAILED) {
          setTimeout(() => notification.close(), 10000);
        }

        // Update last notification time
        lastNotificationTimeRef.current[sessionId] = now;
      } catch (error) {
        console.error('[Notification] Failed to show notification:', error);
      }
    });

    // Update previous statuses
    previousStatusesRef.current = { ...sessionStatuses };
  }, [sessionStatuses, selectedSession, enabled, permission]);

  return {
    permission,
    isSupported: 'Notification' in window,
    requestPermission: async () => {
      if ('Notification' in window && Notification.permission === 'default') {
        const result = await Notification.requestPermission();
        setPermission(result);
        return result;
      }
      return permission;
    },
  };
}

export default useBrowserNotification;